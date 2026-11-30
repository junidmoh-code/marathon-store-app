// ─── POLICY RESOLUTION PRIMITIVES ─────────────────────────────────────────────
//
// A LEAF MODULE. It requires nothing, and that is the whole reason it exists:
// the refill engine needs group and per-size resolution, and so does every
// module that reasons about the engine (category-policy.cjs, policy-groups.cjs,
// the callable, the census). Putting these functions in any of those would make
// the engine require a module that requires the engine.
//
// So this file holds the primitives, refill-engine.cjs consumes them, and
// policy-groups.cjs re-exports them. There is exactly ONE implementation of
// "which policy speaks for this category at this location", and it is here.
//
// ── THE ORDER ────────────────────────────────────────────────────────────────
//
//   explicit /stock_targets row        (resolveTarget, one branch above)
//     > that category's OWN policy     (config.categoryPolicy[key])
//       > its ARMED group's policy     (config.policyGroups[gk].policy)
//         > footwear rule > kill switch > subcategory > size run
//
// A CATEGORY WITH ITS OWN ENTRY NEVER CONSULTS A GROUP. Not per-location — at
// all. See the long note in policy-groups.cjs for why the per-location merge
// was rejected: it would silently arm a category at a shop its own policy had
// deliberately left out.
//
// A DISARMED GROUP IS NOT IN THE ORDER. armedGroupForCategory returns before it
// ever reads the policy, so a group seeded `armed: false` cannot produce an
// intent by any path. That is the property the footwear group is seeded on, and
// it is mutation-proved.
//
// Everything here is FAIL-SAFE in the engine's standing direction: a garbled,
// half-written or unreadable entry arms NOTHING.

const isPlainObject = (v) => !!v && typeof v === "object" && !Array.isArray(v);
const positiveTarget = (v) => typeof v === "number" && Number.isFinite(v) && v > 0;

// ── THE SHAPE OF ONE LOCATION ENTRY ──────────────────────────────────────────
//   "uniform"   { target, minQty, reorderPoint?, carriedOnly? }
//   "per-size"  { sizes: { "<encodedSize>": { target, minQty, reorderPoint? } },
//                 carriedOnly? }
//   "invalid"   anything else, INCLUDING both at once
//
// carriedOnly (2026-08-25, Hub 1 sneaker policy): `carriedOnly: true` scopes
// the entry to products the location ALREADY HOLDS A STOCK CELL FOR
// (storeCarries — cell presence, not units). The default (absent/false) keeps
// the map's standing promise: the category itself is the arming act, carriage
// or not. The flag exists because a per-size sneaker policy at a hub without
// it would arm every product in the category (~1,245 at Hub 1) against a
// source that could never fill it. The gate itself lives in the engine's
// categoryPolicyEntry — the one choke point every consumer resolves through —
// because this leaf module never sees stock. Here it is only carried through.
// A PRESENT key gates unless it is literally `false`: a garbled value ("yes",
// 1) means somebody tried to scope the entry, and honouring the scope arms
// FEWER products — the engine's standing conservative side. Only absence or
// an explicit false means "unscoped". (The write path additionally refuses
// non-boolean values outright; this rule is for a hand-edited live node.)
function locationEntryMode(locEntry) {
  if (!isPlainObject(locEntry)) return "invalid";
  const hasSizes = isPlainObject(locEntry.sizes);
  const hasTarget = locEntry.target !== undefined;
  if (hasSizes && hasTarget) return "invalid";
  if (hasSizes) return "per-size";
  if (hasTarget) return "uniform";
  return "invalid";
}

// The carriage-scope flag of one location entry — see the shape note above.
// A NEW PRODUCT IS NEVER REQUESTED AUTOMATICALLY, ANYWHERE (Junid, 30 Nov
// 2026): it reaches a location only when it is Solved there, and from then on
// the engine keeps it topped up. So EVERY leg is carried-only — the stored
// flag (absent, false or true) no longer widens anything. A category's numbers
// say HOW MANY a location keeps of the products it already holds a cell for
// (a real movement left one, or a Solve seeded one), never WHERE a product
// goes. Before this, an unscoped leg (bags at Hub 2, target 4) asked Central
// for every new bag the hour it was received, with no Solve.
// Answered for any plain-object leg; the shape validator still refuses a
// non-boolean stored value.
function carriedOnlyOf(locEntry) {
  return isPlainObject(locEntry);
}

// The armed group that speaks for a category, or null.
// Returns { groupKey, group, overlaps } — `overlaps` names the other armed
// groups that also claim it, a state the write path refuses but a live node
// edited by hand could still hold. The winner is the lexicographically first
// key, so the engine and every preview agree without coordinating.
function armedGroupForCategory(config, categoryKey) {
  if (typeof categoryKey !== "string" || !categoryKey) return null;
  // OWN POLICY WINS — and "own policy" means THE KEY IS PRESENT, not "the key
  // holds something this file can read".
  //
  // Testing isPlainObject here let a GARBLED own entry fall through to the
  // group: categoryPolicy: { sneakers: "garbage" } resolved the group's
  // numbers, identical to having no entry at all. That is the unsafe direction
  // twice over — garbage produced MORE intents than a correct entry would, and
  // it did so at a category somebody had deliberately given its own policy.
  //
  // A present-but-unreadable entry now arms NOTHING and consults no group,
  // which is this file's standing direction for every malformed input.
  // (Adversarial review, PR #401.)
  //
  // null and undefined are ABSENT, not present: RTDB deletes a key written
  // null, so a live node can never hold one, and treating it as present would
  // make deleting a category's policy fail to release it back to its group.
  const own = config?.categoryPolicy?.[categoryKey];
  if (own !== undefined && own !== null) return null;
  const groups = config?.policyGroups;
  if (!isPlainObject(groups)) return null;
  const claiming = Object.keys(groups).sort().filter((gk) => {
    const g = groups[gk];
    if (!isPlainObject(g)) return false;
    if (g.armed !== true) return false;                  // DISARMED = NOT IN THE ORDER
    if (!isPlainObject(g.policy)) return false;          // no numbers = nothing to resolve
    return Array.isArray(g.memberCategoryKeys) && g.memberCategoryKeys.includes(categoryKey);
  });
  if (!claiming.length) return null;
  return { groupKey: claiming[0], group: groups[claiming[0]], overlaps: claiming.slice(1) };
}

// The whole policy object a category resolves through, and where it came from.
// { entry, source: "category" | "group", groupKey } — or null.
function effectivePolicyFor(config, categoryKey) {
  const own = config?.categoryPolicy?.[categoryKey];
  if (isPlainObject(own)) return { entry: own, source: "category", groupKey: null };
  const g = armedGroupForCategory(config, categoryKey);
  if (!g) return null;
  return { entry: g.group.policy, source: "group", groupKey: g.groupKey };
}

// What governs ONE location, resolved and shape-normalised for the engine.
//
//   { perSize, mode, target, minQty, reorderPoint, sizes, source, groupKey }
//
// `sizes` is the raw per-size map when mode is "per-size", else null. target /
// minQty / reorderPoint are the location-wide numbers when mode is "uniform",
// else null. A location the policy does not name, or names with an unusable
// entry, resolves NULL — the conservative side, every time.
function locationPolicyFor(config, categoryKey, dest) {
  const eff = effectivePolicyFor(config, categoryKey);
  if (!eff) return null;
  const cat = eff.entry;
  if (!isPlainObject(cat)) return null;
  const loc = cat[dest];
  const mode = locationEntryMode(loc);
  if (mode === "invalid") return null;
  const perSize = cat.perSize === true;
  if (mode === "per-size") {
    // A per-size map outside per-size mode describes cells the engine will
    // never ask this entry about. Refuse it rather than half-honour it.
    if (!perSize) return null;
    // At least one usable row, or the entry arms nothing.
    const usable = Object.keys(loc.sizes).some((k) => positiveTarget(loc.sizes[k]?.target));
    if (!usable) return null;
    return { perSize: true, mode, target: null, minQty: null, reorderPoint: null,
      sizes: loc.sizes, carriedOnly: carriedOnlyOf(loc), source: eff.source, groupKey: eff.groupKey };
  }
  if (!positiveTarget(loc.target)) return null;
  return { perSize, mode, target: loc.target, minQty: loc.minQty, reorderPoint: loc.reorderPoint,
    sizes: null, carriedOnly: carriedOnlyOf(loc), source: eff.source, groupKey: eff.groupKey };
}

// ═══ ONE FOOTWEAR POLICY (2026-09-24) ════════════════════════════════════════
// Every footwear category at Hub 1 and Hub 2 is governed by ONE policy: the
// `footwear-all` group. Junid's trigger was Timberland Premium 6-Inch Wheat
// reading "Not carried" on sizes 12 and 13 at Hub 1: the 3 Sep extension of the
// run to 12/13 had been typed into three separate places — the (disarmed, so
// inert) group, the Sneakers Hub 2 leg, and nowhere else — while Sneakers Hub 1
// and Slides each kept their own older copy. Three copies drift; one cannot.
//
// WHY THE GROUP AND NOT THE "FOOTWEAR RULE". The footwear rule
// (footwearRunByLocation, refill-engine.cjs resolveTarget) is behind its own
// kill switch (footwearTargets, absent = OFF — and it is absent live), keys on
// the legacy `category === "Footwear"` field rather than the categoryKey, holds
// one number per size with a derived minQty and ONE ask-at per location, and is
// written by hand in the console: no card, no history, no revert. The group is
// the level that already speaks per size with all three numbers, resolves by
// categoryKey, carries the carriedOnly seating gate, and is edited through
// setCategoryPolicy with a history entry and one-tap revert.
//
// THE PRECEDENCE IS UNCHANGED: explicit row > own category entry > armed group.
// A footwear category that grows an own entry again would shadow the group —
// so the write path refuses one (category-policy-write.cjs), and anything that
// gets past it (a console edit, a revert) is reported by footwearPolicyDrift
// below: on the Engine Policy card and in the scan's Health output, every 15
// minutes, with no one having to look.
const FOOTWEAR_GROUP_KEY = "footwear-all";
// The eight footwear categories. Soccer Boots and Designer Shoes are IN
// (Junid's 28 Aug reversal, confirmed 24 Sep). The cross-app contract in
// src/utils/footwearLine.js is pinned to this list by test.
const FOOTWEAR_CATEGORY_KEYS = Object.freeze([
  "boots", "designer-shoes", "kids-shoes", "loafers", "running-shoes", "slides", "sneakers", "soccer-boots",
]);
// THE ONE FOOTWEAR CATEGORY THAT MAY HAVE NUMBERS OF ITS OWN (Junid, 22 Nov
// 2026). Kids shoes are sized 24–35; the footwear policy is sized 3–13, and
// its size-by-size map cannot take the kids run as well (the members would
// carry more sizes than a size-by-size policy may cover). So a kids shoe had
// no number anywhere at Hub 1 or Hub 2, and no screen could give it one: the
// category could not have its own, and the policy could not be widened. Junid
// asked for Kids Shoes to be armable from the Engine Policy card with its own
// size run. It stays a MEMBER of the footwear policy (so that policy is still
// complete) and, once Junid saves numbers for it, follows its own entry —
// "own beats group", as for any category. Every other footwear category is
// refused an own entry exactly as before, and reported as drift if it has one.
const FOOTWEAR_OWN_NUMBERS_KEYS = Object.freeze(["kids-shoes"]);
// The two locations the footwear policy speaks for. Central is the source and
// carries no target; no shop is armed through it.
const FOOTWEAR_POLICY_HUBS = Object.freeze(["hub1", "hub2"]);

// ── WHO FOLLOWS A FOOTWEAR HUB (sections, 2026-10-02) ────────────────────────
// The network registry gives some locations a template — Hub 3 and the
// Concrete Stockroom are "like" Hub 2 — and a location with no numbers of its
// own resolves through its template's (lib/policy-template.cjs). Such a hub is
// governed by the SAME one policy, so it is not a third location the policy
// has wandered to. Read straight off the registry object so this stays a leaf
// module; no registry handed in = nobody follows = the check as it always was.
function footwearFollowers(network) {
  const locs = isPlainObject(network?.locations) ? network.locations : {};
  return Object.keys(locs).sort().filter((id) => !FOOTWEAR_POLICY_HUBS.includes(id)
    && FOOTWEAR_POLICY_HUBS.includes(locs[id]?.policyLike));
}

// Canonical form of one location leg, for "are Hub 1 and Hub 2 the same".
// Key order in RTDB is not stable across reads, so compare a sorted form.
function legSignature(leg) {
  if (!isPlainObject(leg)) return "invalid";
  const out = { carriedOnly: carriedOnlyOf(leg), mode: locationEntryMode(leg) };
  if (out.mode === "per-size") {
    out.sizes = Object.keys(leg.sizes).sort().map((k) => {
      const r = leg.sizes[k] || {};
      return [k, r.target ?? null, r.minQty ?? null, typeof r.reorderPoint === "number" ? r.reorderPoint : null];
    });
  } else if (out.mode === "uniform") {
    out.uniform = [leg.target ?? null, leg.minQty ?? null, typeof leg.reorderPoint === "number" ? leg.reorderPoint : null];
  }
  return JSON.stringify(out);
}

// ── footwearPolicyDrift — IS FOOTWEAR STILL ONE POLICY? ──────────────────────
// Structural checks only. It does NOT compare the numbers against Junid's
// standing run: the numbers are his to change on the card, and a change he
// makes there is policy, not drift. Drift is any state in which the eight
// categories could resolve DIFFERENT numbers, or the one policy is not the one
// in force:
//
//   group_missing      no footwear-all group at all
//   group_disarmed     the group exists but armed !== true (not in the order)
//   hub_not_armed      the group's Hub 1 or Hub 2 leg is absent or unusable
//   hub_legs_differ    Hub 1 and Hub 2 legs are not identical
//   extra_location     the group arms somewhere other than Hub 1 / Hub 2 — or
//                      a hub the registry says FOLLOWS one of them (Hub 3, the
//                      Concrete Stockroom): a follower's leg, its template's or
//                      its own, is the same policy reaching it, not drift
//   member_missing     a footwear category is not in the group
//   other_group        another ARMED group also claims a footwear category
//   own_entry          a footwear category carries its own categoryPolicy
//                      entry — it shadows the group completely (own beats
//                      group), which is exactly how the drift happened
//   footwear_rule_on   the old footwear rule is switched on at a hub, where it
//                      would arm sizes the run deliberately leaves unarmed
//
// Returns an array, empty when footwear is one policy. Every item is
// { kind, key?, loc?, detail } — plain strings, safe to store and render.
function footwearPolicyDrift(config, network) {
  const issues = [];
  const followers = footwearFollowers(network);
  const groups = isPlainObject(config?.policyGroups) ? config.policyGroups : {};
  const g = groups[FOOTWEAR_GROUP_KEY];
  if (!isPlainObject(g)) {
    issues.push({ kind: "group_missing", detail: `no ${FOOTWEAR_GROUP_KEY} group — footwear has no single policy` });
  } else {
    if (g.armed !== true) issues.push({ kind: "group_disarmed", detail: "the footwear policy is not armed, so none of its numbers are in force" });
    const pol = isPlainObject(g.policy) ? g.policy : {};
    // "Usable" is asked of the SAME resolver the engine runs, against a config
    // holding nothing but this group (armed) and one member — so a leg the
    // engine would ignore (wrong shape, no positive row, a size map outside
    // perSize) is reported here rather than approved by a looser copy.
    const probe = { policyGroups: { [FOOTWEAR_GROUP_KEY]: { ...g, armed: true, memberCategoryKeys: ["_probe"] } } };
    for (const loc of FOOTWEAR_POLICY_HUBS) {
      if (!locationPolicyFor(probe, "_probe", loc)) {
        issues.push({ kind: "hub_not_armed", loc, detail: `the footwear policy has no usable ${loc} numbers` });
      }
    }
    if (legSignature(pol[FOOTWEAR_POLICY_HUBS[0]]) !== legSignature(pol[FOOTWEAR_POLICY_HUBS[1]])) {
      issues.push({ kind: "hub_legs_differ", detail: "Hub 1 and Hub 2 do not have the same footwear numbers" });
    }
    for (const loc of Object.keys(pol)) {
      if (loc === "perSize" || FOOTWEAR_POLICY_HUBS.includes(loc) || followers.includes(loc)) continue;
      if (locationEntryMode(pol[loc]) === "invalid") continue;
      issues.push({ kind: "extra_location", loc, detail: `the footwear policy also arms ${loc}` });
    }
    const members = Array.isArray(g.memberCategoryKeys) ? g.memberCategoryKeys : [];
    for (const key of FOOTWEAR_CATEGORY_KEYS) {
      if (!members.includes(key)) issues.push({ kind: "member_missing", key, detail: `${key} is not in the footwear policy` });
    }
  }
  for (const key of FOOTWEAR_CATEGORY_KEYS) {
    const own = config?.categoryPolicy?.[key];
    if (own !== undefined && own !== null && !FOOTWEAR_OWN_NUMBERS_KEYS.includes(key)) {
      issues.push({ kind: "own_entry", key, detail: `${key} has its own numbers, which override the footwear policy` });
    }
    for (const gk of Object.keys(groups).sort()) {
      if (gk === FOOTWEAR_GROUP_KEY) continue;
      const o = groups[gk];
      if (isPlainObject(o) && o.armed === true && Array.isArray(o.memberCategoryKeys) && o.memberCategoryKeys.includes(key)) {
        issues.push({ kind: "other_group", key, detail: `${key} is also claimed by the armed "${gk}" group` });
      }
    }
  }
  const fw = config?.footwearTargets;
  for (const loc of [...FOOTWEAR_POLICY_HUBS, ...followers]) {
    // `true` (every location) is reported once per footwear hub, as it always
    // was; a follower is named only when the map switches it on by name.
    if ((fw === true && FOOTWEAR_POLICY_HUBS.includes(loc)) || (isPlainObject(fw) && fw[loc] === true)) {
      issues.push({ kind: "footwear_rule_on", loc, detail: `the old footwear rule is switched on at ${loc}` });
    }
  }
  return issues;
}

module.exports = {
  locationEntryMode, carriedOnlyOf, armedGroupForCategory, effectivePolicyFor, locationPolicyFor,
  FOOTWEAR_GROUP_KEY, FOOTWEAR_CATEGORY_KEYS, FOOTWEAR_OWN_NUMBERS_KEYS, FOOTWEAR_POLICY_HUBS, footwearPolicyDrift, footwearFollowers,
};
