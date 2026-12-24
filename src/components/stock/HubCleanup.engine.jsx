// ─── ENGINE of HubCleanup.jsx ───
// Moved out of HubCleanup.jsx word for word by scripts/diag/newapp/lift.mjs (S145-REDESIGN).
// Made by the lifter: do not edit. The old screen and the new app both run THIS code. The text
// between "@lift" and "@end" is the original; src/engine/lift.test.js proves nothing changed.
// useHubCleanupEngine: hub clean-up: the hub's frozen stock, register, count and leftovers, every write
// useLinkPanelEngine: linking a label nothing owns
// useChoosePanelEngine: choosing between the products a code is on
// useRegisterPanelEngine: registering one display: style number, size, shop, quantity
// useCountPanelEngine: counting one size of one product
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { setUpdateBusy } from "../../update/updateChecker";
import { searchProducts } from "../../utils/productSearch";
import { labelFor } from "./locations";
import { installBarcodeListener, subscribeBarcode } from "./barcodeListener";
import { canAdjustHubCount } from "../../config/hubSneakerCount";
import { formatStyleCodeForDisplay, normaliseStyleCode } from "../../utils/styleCode";
import { perSizeAutoCandidate } from "../../utils/perSizeStyleCode";
import { buildLinkSuggestions, codeSuggestions, TIER_SCORES } from "../../utils/linkSuggestions";
import { isMergedAway } from "../../utils/mergedProducts";
import { listLocations, TRANSIT_ID } from "../../utils/networkRegistry";
import { currentNetwork } from "../../utils/networkStore";
import { cleanupHubs, isCleanupHub, cleanupHubLabel, resolveCleanupScan, openDuplicateFor, buildLeftovers, buildFinishedLines, buildUnregisteredElsewhere, buildDeactivatedRows, locationsHolding, registrationProgress, realSizes, registerPanelFor, styleStepSatisfied, styleCodeOwners, collisionQuestion, countPanelFor, resolveStyleNumber, registerSearchPool, labelTokenSet, mergeTokenCandidates } from "./hubCleanupCore";
import { loadRegister, loadUnresolved, registerDisplayUnit, addExtraDisplayUnit, recordUnresolvedScan, lookupBarcode, loadAllStock, loadDuplicateCandidates, fetchProductFollowingMerge, lookupStyleClaim, matchLabelAlias, addLabelAlias, lookupCodeAlias, resolveAnyCodes, recordLabelCodes, unresolvedScanKey, fetchColourwayAnswers, recordColourwayAnswer, deactivateProduct, reactivateProduct } from "./hubCleanupStore";
import { buildTwinIndex, suggestTwin } from "./duplicateGroups.js";
import { allRegisteredSiblings, claimOwnerIds } from "../../utils/styleCodeSiblings";
import { extractDominantColours, orderByColourAffinity, selectByColourAffinity, matchColourwayAnswers } from "../../utils/dominantColours";
import { loadHubStock, openOrResumeSession, loadCounted, publishSessionTotal, confirmCell, adjustCell, flagCell, useLocationRegistryOnce, rememberHub, rememberedHub } from "./hubCountStore";
import { isCountableCellKey, isOneSizeCountable, countsAllCategories, ALL_CATEGORY_COUNT_HUBS, cellKey, sizeLabelOf, recordIsCurrent } from "./hubCountCore";
import { loadOffShelfSources, offShelfForCell, expectedOnShelf } from "./offShelf";
import { loadDisplaySlots } from "./displaySlots";
import { stockSizeKey } from "../../utils/sizeKey";
import { productIsFootwear } from "../../utils/footwearLine";
import { useLabelIdentity, invalidateIdentity, noteRegistered } from "../../utils/labelIdentityStore";

/*@lift core1*/

const qtyOf = (cell) => (cell && typeof cell.qty === "number" ? cell.qty : 0);

// The SHOP codes a product carries — the printed sticker and the SKU, not the
// manufacturer's label number. A leftover has no label identity by definition,
// but it may well have one of these, and it is the only string on the card an
// operator can carry to the merge search.
function shopCodesOf(product) {
  const out = [];
  for (const v of [product && product.barcode, product && product.sku, product && product.printedBarcode]) {
    const s = v == null ? "" : String(v).trim();
    if (s && !out.includes(s)) out.push(s);
  }
  return out;
}/*@end core1*/
/*@lift core2*/

// ─── The module ──────────────────────────────────────────────────────────────

// The card's hubs: every registry hub (cleanupHubs — Hub 3 included since
// 7 Nov 2026), plus every all-category count hub, which today adds nothing
// new (#858 added Hub 3 here before cleanupHubs offered it). Hub 3 opens on
// the Count tab.
const countCardHubs = () => [...new Set([...cleanupHubs(), ...ALL_CATEGORY_COUNT_HUBS])];
const isCountCardHub = (h) => isCleanupHub(h) || countsAllCategories(h);/*@end core2*/

export {
  qtyOf, shopCodesOf, countCardHubs, isCountCardHub,
};

const today_useHubCleanupEngine = { get installBarcodeListener() { return installBarcodeListener; }, get subscribeBarcode() { return subscribeBarcode; } };
export function useHubCleanupEngine({ products = [], actorRole, viewer, onExit }, { installBarcodeListener = today_useHubCleanupEngine.installBarcodeListener, subscribeBarcode = today_useHubCleanupEngine.subscribeBarcode } = {}) {/*@lift useHubCleanupEngine*/
  const registry = useLocationRegistryOnce();
  const [hub, setHubRaw] = useState(() => {
    const h = rememberedHub();
    return isCountCardHub(h) ? h : "";
  });
  const [tab, setTab] = useState(() => (countsAllCategories(rememberedHub()) ? "count" : "register"));
  const setHub = useCallback((id) => { rememberHub(id); setHubRaw(id); if (countsAllCategories(id)) setTab("count"); }, []);

  const [busy, setBusy] = useState(false);
  const [toast, setToast] = useState(null);
  const toastTimer = useRef(null);
  const flash = useCallback((kind, text, ms = 4000) => {
    if (toastTimer.current) clearTimeout(toastTimer.current);
    setToast({ kind, text });
    toastTimer.current = setTimeout(() => setToast(null), ms);
  }, []);

  // ── Frozen one-shot data for the chosen hub ────────────────────────────────
  const [hubStock, setHubStock] = useState(null);       // /stock/{hub}, raw encoded keys
  const [registered, setRegistered] = useState({});
  const [unresolved, setUnresolved] = useState({});
  const [duplicates, setDuplicates] = useState({});
  const [session, setSession] = useState(null);
  const [counted, setCounted] = useState({});
  const [allStock, setAllStock] = useState(null);       // lazy — Leftovers / Merge only
  // Off-shelf sources (offShelf.js): display slots, legacy register rows, ready
  // orders, the layby blind-spot count. Loaded when the count session opens and
  // frozen like the stock snapshot; the SLOT half is re-read per cell inside
  // CountPanel so a display changing size mid-count is read at its CURRENT size.
  // A FAILED load blocks counting (never a silent booked-totals fallback) and
  // the panel offers this retry.
  const [offSources, setOffSources] = useState(null);
  const [offError, setOffError] = useState("");
  const loadOffShelf = useCallback((forHub) => {
    setOffError("");
    loadOffShelfSources(forHub, new Map((products || []).map((p) => [p?.id, p])))
      .then((src) => setOffSources(src))
      .catch((err) => setOffError(String(err?.message || err)));
    // products identity churns with the live catalogue; the map is rebuilt per call.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [products]);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState("");

  useEffect(() => {
    if (!hub) return;
    let cancelled = false;
    // A hub switch is a fresh world: the count session, its records, the
    // all-location snapshot and any open panel all belong to the OLD hub and
    // must not leak — a stale sessionId here would file the new hub's counts
    // under the old hub's session.
    setSession(null);
    setCounted({});
    setAllStock(null);
    setOffSources(null);
    setOffError("");
    setPanel(null);
    setLoading(true);
    setLoadError("");
    setUpdateBusy(true);
    Promise.all([loadHubStock(hub), loadRegister(hub), loadUnresolved(hub), loadDuplicateCandidates()])
      .then(([stock, reg, unres, dups]) => {
        if (cancelled) return;
        setHubStock(stock);
        setRegistered(reg);
        setUnresolved(unres);
        setDuplicates(dups);
      })
      .catch((err) => { if (!cancelled) setLoadError(String(err?.message || err)); })
      .finally(() => { if (!cancelled) { setLoading(false); setUpdateBusy(false); } });
    return () => { cancelled = true; setUpdateBusy(false); };
  }, [hub]);

  // Count session opens the first time the Count tab is entered for this hub.
  useEffect(() => {
    if (!hub || tab !== "count" || session || !hubStock) return;
    let cancelled = false;
    (async () => {
      try {
        const s = await openOrResumeSession(hub);
        if (cancelled) return;
        setSession(s);
        // The off-shelf picture loads WITH the session: without it the panel
        // would show booked totals and the count would destroy display units —
        // the exact bug this rework removes. A failed load BLOCKS counting
        // (the panel offers a retry); partial data is never presented as
        // complete (CodeRabbit, PR #347).
        loadOffShelf(hub);
        const c = await loadCounted(hub, s.sessionId);
        if (cancelled) return;
        setCounted(c || {});
        // Every category at Hub 3 (countsAllCategories): a non-footwear
        // product's one-size "_" cell counts too.
        const all = countsAllCategories(hub);
        const byId = new Map((products || []).filter((p) => p && p.id).map((p) => [p.id, p]));
        const total = Object.entries(hubStock).reduce(
          (n, [pid, cells]) => n + Object.keys(cells || {}).filter((k) => isCountableCellKey(k, byId.get(pid), all)).length, 0);
        publishSessionTotal(hub, s.sessionId, total).catch(() => {});
      } catch (err) {
        if (!cancelled) flash("err", `Could not open the count session: ${err?.message || err}`);
      }
    })();
    return () => { cancelled = true; };
  }, [hub, tab, session, hubStock, flash, loadOffShelf]);

  // All-location stock loads once, when Leftovers (or Merge) first needs it.
  const ensureAllStock = useCallback(async () => {
    if (allStock) return allStock;
    const ids = Object.keys(registry || {});
    // The registry's own locations when /locations is unreadable — every
    // section, Hub 3, Pine and Concrete included.
    const fallback = [...listLocations(currentNetwork()).map((l) => l.id), TRANSIT_ID];
    const loaded = await loadAllStock(ids.length ? ids : fallback);
    setAllStock(loaded);
    return loaded;
  }, [allStock, registry]);

  useEffect(() => {
    if (tab === "leftovers" && !allStock && hub) ensureAllStock().catch(() => {});
  }, [tab, allStock, hub, ensureAllStock]);

  // ── Scanning (camera + hardware + typed) ───────────────────────────────────
  const [cameraOpen, setCameraOpen] = useState(false);
  const [manual, setManual] = useState("");
  const [panel, setPanel] = useState(null);   // { mode, product, size, code } | { mode:"duplicate", ... }
  const [merge, setMerge] = useState(null);   // { loser, other } — the merge overlay
  const [fullList, setFullList] = useState(false);

  const handleCode = useCallback(async (raw) => {
    const code = String(raw ?? "").trim();
    if (!code || !hub) return;
    setBusy(true);
    try {
      const barcodeRow = await lookupBarcode(code).catch(() => null);
      let out = resolveCleanupScan(code, { products, barcodeRow });
      if (out.kind === "unresolved" && barcodeRow && barcodeRow.productId) {
        // A barcode row whose product is not in this session's (filtered)
        // catalogue: it may have been merged away — before this catalogue
        // loaded, or on another device minutes ago. Ask /products directly and
        // follow the mergedInto chain to whoever answers for it today.
        const survivor = await fetchProductFollowingMerge(barcodeRow.productId).catch(() => null);
        if (survivor) out = { kind: "product", product: survivor, size: barcodeRow.size != null ? String(barcodeRow.size) : null };
      }
      if (out.kind === "product") {
        // Register mode builds its panel through registerPanelFor — the SAME
        // constructor the search results and the unregistered list use, so the
        // optional barcode shortcut lands on the identical screen.
        if (tab === "count") {
          // SCAN + QUANTITY (Hub 3, Junid 6 Nov 2026): every scan of the same
          // product+size while its panel is open adds ONE to that size's count;
          // a scan of anything else opens that item at 1. The count still goes
          // in through Adjust / Shelf matches — an absolute set, never a delta.
          const size = out.size != null ? String(out.size) : null;
          setPanel((prev) => (prev && prev.mode === "count" && prev.product && prev.product.id === out.product.id && (prev.size ?? null) === size
            ? { ...prev, tally: (Number(prev.tally) || 0) + 1 }
            : { ...countPanelFor(out.product, size), tally: 1 }));
        } else {
          setPanel(registerPanelFor(out.product, out.size));
          // The panel shows stock by location — the shortcut must start that
          // load just like the search and list paths do.
          ensureAllStock().catch(() => {});
        }
      } else if (out.kind === "duplicate") {
        // 2+ products answer to this code. NEVER resolve silently — the picker
        // shows them side by side. The index says whether they are registered
        // colourway SIBLINGS (legitimate, no merge banner) or an unexplained
        // collision (merge stays on offer).
        const claim = await lookupStyleClaim(normaliseStyleCode(code)).catch(() => null);
        // Index owners this device has not loaded must be SURFACED, exactly as
        // the style-number path surfaces them — otherwise this entry point
        // presents a partial list as a complete one.
        const loadedIds = new Set(out.products.map((p) => p.id));
        const unloadedIds = claimOwnerIds(claim).filter((id) =>
          !loadedIds.has(id) && !(products || []).some((x) => x && x.id === id));
        setPanel({
          mode: "choose", code, claimants: out.products,
          siblings: allRegisteredSiblings(claim, out.products.map((p) => p.id)) && !unloadedIds.length,
          unloadedIds,
        });
      } else if (tab === "count") {
        const noted = await recordUnresolvedScan({ hub, code, context: tab });
        if (noted.ok) {
          setUnresolved((u) => ({ ...u, [unresolvedScanKey(code)]: { code, context: tab } }));
          flash("warn", `Nothing owns “${code}” — noted as never registered. Carry on.`);
        } else {
          flash("err", `Nothing owns “${code}”, but the note could not be saved (${noted.message || "write failed"}) — try again.`);
        }
      } else {
        // The register shortcut missing is no event at all — the primary paths
        // (search, the unregistered list) are right there.
        flash("warn", `No product matches “${code}” — find the shoe by name instead.`);
      }
    } finally { setBusy(false); }
  }, [hub, tab, products, flash, ensureAllStock]);

  // ── The COUNT pass's primary entry: a STYLE NUMBER off the tongue label ──
  // (owner reversal 2026-08-06 — the count works exactly like registration
  // now). Resolution order: the /style_code_index claim (THE authority on who
  // owns a code, followed through any merge pointer), then the local catalogue
  // match. A number that reads cleanly but resolves to NOTHING is the
  // never-registered signal — recorded calmly in its own list, because that
  // detection is the point of this pass.
  const handleStyleNumber = useCallback(async (display, meta = null) => {
    if (!hub) return;
    setBusy(true);
    try {
      const normalised = normaliseStyleCode(display);
      // EVERY code-shaped token this label carries, the read one FIRST. One
      // set, used for the gather below, for the filing, and for the toast — so
      // the three can never disagree about what "this label" means.
      const labelTokens = labelTokenSet(display, meta && meta.allCodes);
      const multiToken = labelTokens.length > 1;
      // The label printed MORE than one code-shaped token (tapped or
      // auto-picked). Once the shoe resolves, EVERY token files as an identity
      // of that product — a conflict (a token another product owns) surfaces
      // through the duplicate flow, never silently (owner spec 2026-08-08).
      const fileAllCodes = async (productId) => {
        // GATED ON THE TOKEN SET, not on meta.allCodes (CodeRabbit, PR #371).
        // labelTokens includes the read code itself, so a read whose `display`
        // is absent from meta.allCodes still has other tokens worth filing —
        // and the resolved branch's "Linked; the next scan resolves by itself"
        // toast must never be a claim that nothing backs.
        const others = labelTokens.filter((c) => c && c !== normalised);
        if (!others.length || !productId || !normalised) return;
        try {
          const res = await recordLabelCodes({
            productId, chosenCode: normalised, otherCodes: others,
          });
          if (res && res.conflicts && res.conflicts.length) {
            const codes = res.conflicts.map((c) => formatStyleCodeForDisplay(c.code) || c.code).join(", ");
            flash("warn", `${codes} on this label already belongs to another product — flagged as a possible duplicate for review.`, 9000);
          }
        } catch { /* best-effort — the count itself must never block on this */ }
      };

      // ── EVERY TOKEN ON THE LABEL, ONE MERGED LIST (owner spec 2026-08-15) ──
      // THE BUG THIS REPLACES: the reader auto-picks ONE code-shaped token off
      // a multi-token label (a learned layout rule, or tier 2's preference —
      // chooseFromLabelRead), and everything below used to run against that
      // token ALONE. Whatever the label's OTHER numbers owned was invisible:
      // the branches below return on the first hit, and meta.allCodes was not
      // consulted until they had all failed. A Timberland label printing
      // A6CWNEN3 and A8425 showed only the first token's products.
      //
      // The admin intake gate never had this problem — its candidate list is
      // built from the token SET while the auto-pick only fills the text field
      // (StyleCodeGate.jsx: buildLinkSuggestions with allCodes + one
      // resolveAnyCode over [primary, ...others]). This is that gather, ported.
      // One list, no auto-pick: more than one candidate ALWAYS asks.
      // (labelTokens / multiToken are built above, beside fileAllCodes.)
      //
      // Every token's index claim — single-key /style_code_index reads, in
      // parallel. lookupStyleClaim already swallows its own errors (null), so
      // the primary token's semantics below are exactly what they always were.
      const claimResults = await Promise.all(labelTokens.map((t) => lookupStyleClaim(t)));
      const claimByToken = {};
      labelTokens.forEach((t, i) => { claimByToken[t] = claimResults[i]; });
      const claim = claimByToken[normalised] || null;
      // True once the any-token sweep has run over the WHOLE token set — the
      // later alternates block would then be asking the same question twice.
      let anyTokenSwept = false;
      // Candidates the merged gather PROVED, hoisted so EVERY exit can carry
      // them — including openLink() far below (Sonnet architect review,
      // PR #371). Without this the sweep-failed road drops a known owner: the
      // gather finds it via a secondary token's index claim, declines to
      // resolve it silently, falls through a chain that cannot see it, and
      // hands the operator a link panel that has forgotten it exists.
      let knownOwners = null;

      if (multiToken) {
        // The server half — the ONLY way an alias-only owner is visible (a code
        // filed against a product that never stamped it), and the only way an
        // owner this device cannot show becomes `unloadedIds`.
        //
        // COST, ACCEPTED DELIBERATELY: labelAlias's resolveAnyCode reads
        // /label_aliases whole-node, and this runs once per MULTI-TOKEN scan
        // instead of only on the failure path. It is NOT conditional on the
        // local gather coming up short — that shortcut was written first and
        // removed: with two local owners already found, skipping the call hid
        // a THIRD owner, and a hidden owner turns the collision framing into
        // the sibling framing, which offers a Merge that would destroy a real
        // colourway. Single-token labels still make zero calls here, and the
        // duplicate call the alternates block below used to make is suppressed
        // (`anyTokenSwept`), so the failure path costs exactly what it did.
        let sweep = null;
        try { sweep = await resolveAnyCodes(labelTokens); anyTokenSwept = true; } catch { sweep = null; }
        const serverOwners = sweep ? sweep.owners : [];
        // A REJECTED sweep is not "no other owner" (CodeRabbit, PR #371). It
        // means ownership is UNKNOWN, and an alias-only owner — one that never
        // stamped a product row — is invisible to the local gather by
        // construction. Resolving a single local candidate on that evidence
        // would open the wrong count panel with no sign anything was missed.
        // So a failed sweep may still WIDEN (2+ candidates still ask) but may
        // never NARROW to a silent answer: one candidate falls through to the
        // untouched pre-port chain below, which retries the sweep in the
        // alternates block and degrades to the link panel exactly as it did.
        const sweepFailed = !sweep;
        // Ids nothing local answers for — followed through their merge pointer
        // once each, exactly as the single-token branches below do. A failed
        // fetch leaves the id UNLOADED; it is never silently dropped.
        const localIds = new Set((products || []).map((p) => p && p.id));
        const wanted = [...new Set([
          ...serverOwners.map((o) => o && o.productId),
          ...labelTokens.flatMap((t) => claimOwnerIds(claimByToken[t] || null)),
        ])].filter((id) => id && !localIds.has(id));
        // In PARALLEL (CodeRabbit, PR #371): each fetch can follow up to five
        // merge hops, and this sits in the operator's hot path between the
        // shutter and the picker. Semantics are unchanged — every call already
        // degrades to null on its own.
        const fetchedList = await Promise.all(
          wanted.map((id) => fetchProductFollowingMerge(id).catch(() => null)));
        const resolvedById = {};
        wanted.forEach((id, i) => { if (fetchedList[i]) resolvedById[id] = fetchedList[i]; });
        const merged = mergeTokenCandidates({
          tokens: labelTokens, products, claims: claimByToken, serverOwners, resolved: resolvedById,
        });
        // The link context every escape from the picker needs. It is NOT
        // byte-identical to openLink()'s payload — an earlier comment claimed
        // it was, and that was wrong (Sonnet architect review, PR #371):
        // openLink() also carries `aliasCandidates` from the token fallback,
        // which does not exist here. What the two DO share is the part that
        // matters — the token set and `owners` — so neither road can hand the
        // operator a list that has forgotten a product.
        //
        knownOwners = merged.candidates.map((c) => ({ product: c.product, codes: c.codes }));
        // `owners` is load-bearing (CodeRabbit, PR #371). buildLinkSuggestions
        // ranks the IN-MEMORY catalogue, so an alias-only owner — a product a
        // code identifies without ever being stamped on it — cannot appear
        // there. Without carrying the picker's own candidates across, "show me
        // everything" would be a NARROWER list than the picker the operator
        // escaped from, which is the one thing this whole change forbids. This
        // is the admin gate's addServerOwners, ported (StyleCodeGate.jsx).
        const linkContext = {
          display, normalised,
          // The FULL token set, not raw meta.allCodes — see fileAllCodes.
          allCodes: labelTokens,
          modelName: meta && typeof meta.modelName === "string" ? meta.modelName : null,
          tokens: meta && Array.isArray(meta.tokens) ? meta.tokens : null,
          owners: knownOwners,
        };

        if (!merged.candidates.length && merged.unloadedIds.length) {
          // Owners are PROVEN to exist but NOT ONE can be shown. This is
          // checked before the picker: a picker with no rows and a "reload
          // first" footnote is a worse answer than saying the read failed.
          // Falling through instead would invite a duplicate or a false
          // never-registered note.
          flash("err", merged.unloadedIds.length > 1
            ? "This label's numbers match registered products, but none could be loaded — try again."
            : "A number on this label matches a registered product, but it couldn't be loaded — try again.");
          return;
        }

        if (merged.candidates.length + merged.unloadedIds.length > 1) {
          // MORE THAN ONE — never a silent pick, and never only one token's
          // half of the list. Every row carries the number(s) that found it.
          const single = merged.ownerCodes.length === 1 ? merged.ownerCodes[0] : null;
          setPanel({
            mode: "choose",
            // One shared owner code names the set honestly; several means the
            // label's own numbers disagree, and the display code is the anchor.
            code: single ? (formatStyleCodeForDisplay(single) || display) : display,
            claimants: merged.candidates.map((c) => c.product),
            matchedCodes: Object.fromEntries(merged.candidates.map((c) => [c.product.id, c.codes])),
            // Two DIFFERENT numbers naming two products is the duplicate
            // question, not a colourway choice — the copy must say so.
            multiToken: merged.ownerCodes.length > 1,
            // SIBLINGS only when every owner rode ONE code and the index
            // vouches for all of them (same rule as the alternates block
            // below): the collision framing offers the live Merge affordance,
            // and merging two legitimate colourways destroys stock history.
            siblings: !!single && !merged.unloadedIds.length
              && allRegisteredSiblings(claimByToken[single], merged.candidates.map((c) => c.product.id)),
            unloadedIds: merged.unloadedIds,
            // THE FULL TOKEN SET (CodeRabbit, PR #371) — raw meta.allCodes can
            // omit `display`, and every exit from this panel files through
            // panel.allCodes. Storing the derived set is what makes a picked
            // row record the WHOLE label identity, not the part the OCR
            // happened to repeat.
            allCodes: labelTokens,
            // Ownership could not be fully checked — say so rather than let
            // the list read as complete.
            sweepFailed,
            link: linkContext,
          });
          return;
        }

        if (merged.candidates.length === 1 && !merged.unloadedIds.length && !sweepFailed) {
          // EXACTLY ONE candidate across every token, unambiguous — it still
          // resolves in one step, as it always did.
          const only = merged.candidates[0];
          const cp = countPanelFor(only.product);
          if (cp) {
            if (!only.codes.includes(normalised)) {
              const via = formatStyleCodeForDisplay(only.codes[0]) || only.codes[0];
              flash("ok", `${display} isn't registered, but another number on this label (${via}) is — “${only.product.name}”. Linked; the next scan resolves by itself.`, 6500);
            }
            fileAllCodes(only.product.id);
            setPanel(cp);
            return;
          }
        }

        // Either nothing owns ANY of this label's numbers, or the sweep failed
        // and the answer is not safe to give silently. Every fallback below
        // (alias lookup, the per-size rule, token overlap, the link panel) is
        // untouched and still runs.
        //
        // ── WHY THE FALL-THROUGH IS NOT SEALED OFF (CodeRabbit, PR #371) ─────
        // The review is right that `sweepFailed` alone does not stop the chain
        // below from resolving the PRIMARY token's single local owner — and
        // proposed routing straight to the link panel instead. That fix is not
        // taken, because it would break a working flow for the sake of a risk
        // the operator can already see: with the index unreachable, EVERY
        // multi-token scan whose primary token is properly registered would
        // stop resolving and dump the operator into a browse list mid-count,
        // and it would skip the per-size auto-link rule and the alias
        // fallbacks on the way. This file's own doctrine is the opposite —
        // "a gate whose failure mode is 'nobody can work' is worse than the
        // duplicate it was guarding against" (StyleCodeGate.jsx), and a scan
        // must never dead-end.
        //
        // A primary-token hit is also DIRECT evidence: the code is stamped on
        // that product, and the count panel then shows its name and photo, so
        // a wrong shoe is visible to the human holding it. The only thing we
        // genuinely cannot vouch for is whether ANOTHER of this label's
        // numbers owns something else. So the answer is kept and the silence
        // is removed: say plainly what could not be checked.
        if (sweepFailed) {
          flash("warn", "The label-code index couldn't be reached, so this label's other numbers weren't checked — if this isn't the shoe in your hand, search by name.", 8000);
        }
      }

      const out = resolveStyleNumber(display, { products, claim });
      if (out.kind === "claim") {
        // The visible catalogue is pre-filtered of merged-away records, but the
        // guard costs nothing and this component must not depend on its caller
        // for that invariant.
        const local = products.find((x) => x && x.id === out.productId && !isMergedAway(x)) || null;
        let p = local;
        if (!p) {
          try {
            p = await fetchProductFollowingMerge(out.productId);
          } catch (err) {
            // A FAILED read is not a ghost — recording it as never-registered
            // would pollute the pass's primary signal with a false positive.
            flash("err", `Couldn't look that product up (${err?.message || err}) — try again.`);
            return;
          }
        }
        const cp = countPanelFor(p);
        if (cp) { fileAllCodes(p.id); setPanel(cp); return; }
        // A claim pointing at a ghost or id-less record falls through to
        // never-registered — with the toast, never a silent dead end.
      } else if (out.kind === "product") {
        fileAllCodes(out.product.id);
        setPanel(countPanelFor(out.product));
        return;
      } else if (out.kind === "choose") {
        // 2+ owners — colourway siblings or a genuine collision, the picker
        // shows them LARGE and the operator picks. Never silent (owner spec
        // 2026-08-07): a wrong silent pick is count corruption.
        setPanel({
          mode: "choose", code: display, claimants: out.products,
          siblings: out.siblings, unloadedIds: out.unloadedIds || [],
          // The FULL derived token set on every choose panel, not raw
          // meta.allCodes — some panels getting the deduped set and some
          // the raw one is exactly the inconsistency a later reader trips
          // over (Sonnet architect review, PR #371).
          allCodes: labelTokens,
        });
        return;
      }
      // Nothing claims or carries this code — but it may be the OTHER token of
      // a multi-token label someone already resolved: the exact code-alias
      // store answers (owner spec 2026-08-08 — whichever token a colleague
      // tapped, this one lands on the same product).
      // A FAILED lookup is not "no alias" — swallowing it would write a false
      // never-registered note for a code the alias store may well know
      // (CodeRabbit, PR #334).
      let aliasOwner = null;
      try {
        aliasOwner = await lookupCodeAlias(normalised);
      } catch (err) {
        flash("err", `Couldn't check ${display} against the label-code index (${err?.message || err}) — try again.`);
        return;
      }
      if (aliasOwner) {
        let p = products.find((x) => x && x.id === aliasOwner && !isMergedAway(x)) || null;
        if (!p) {
          try {
            p = await fetchProductFollowingMerge(aliasOwner);
          } catch (err) {
            // A FAILED read is not a ghost — a KNOWN identity must never land
            // on the never-registered list because the network blinked (Kimi
            // review, PR #334; same rule as the claim branch above).
            flash("err", `${display} is a known label code, but its product couldn't be loaded (${err?.message || err}) — try again.`);
            return;
          }
        }
        const cp = p ? countPanelFor(p) : null;
        if (cp) { fileAllCodes(p.id); setPanel(cp); return; }
        // p is genuinely gone (alias points at nothing live) — fall through
        // to the link offer; the operator decides what this code is.
      }
      // ── ANY-TOKEN RESOLUTION (owner spec 2026-08-13) ────────────────────────
      // The tapped token resolved to nothing — but the label printed OTHERS,
      // and the very same shoe may be registered under one of THEM (the OCR
      // used to keep one line, and which line varied between registrations:
      // "Lacoster white" holds its production line, not its article code). One
      // round trip checks every other token against the index, the alias store
      // and the stamped-products index. One owner resolves; several ask; a
      // failed call degrades to the link panel, never to a false
      // never-registered note.
      // `anyTokenSwept` — the merged gather above already asked this exact
      // question over the whole token set and found nothing; asking again is a
      // second whole-node read of /label_aliases for the same answer.
      const alternates = (meta && Array.isArray(meta.allCodes) ? meta.allCodes : [])
        .map(normaliseStyleCode).filter((c) => c && c !== normalised);
      if (alternates.length && !anyTokenSwept) {
        let anyTok = null;
        try { anyTok = await resolveAnyCodes(alternates); } catch { /* degrade to the panel below */ }
        if (anyTok && anyTok.resolved) {
          let p = products.find((x) => x && x.id === anyTok.resolved && !isMergedAway(x)) || null;
          if (!p) {
            try {
              p = await fetchProductFollowingMerge(anyTok.resolved);
            } catch (err) {
              // A FAILED read is not a ghost — the server just PROVED an owner
              // exists; falling through to the link panel would invite the
              // operator to mint a duplicate or a false never-registered note
              // (review, PR #354; same rule as the claim and alias branches).
              flash("err", `Another number on this label matches a registered product, but it couldn't be loaded (${err?.message || err}) — try again.`);
              return;
            }
          }
          const cp = p ? countPanelFor(p) : null;
          if (cp) {
            const matched = anyTok.owners[0] && anyTok.owners[0].code;
            flash("ok", `${display} isn't registered, but another number on this label (${formatStyleCodeForDisplay(matched) || matched}) is — “${p.name}”. Linked; the next scan resolves by itself.`, 6500);
            fileAllCodes(p.id);
            setPanel(cp);
            return;
          }
        } else if (anyTok && anyTok.owners.length > 1) {
          // Two tokens, two owners — the human decides, never a coin-flip.
          // An owner whose record cannot be loaded is NOT silently dropped
          // (architect review, PR #354): it rides `unloadedIds`, which the
          // panel surfaces as "N more products own this … reload before
          // trusting this list" and which forces the collision framing — a
          // hidden third owner behind a sibling picker could invite a merge
          // of the wrong pair. All owners unloadable = an error, never the
          // link panel: the server just proved owners exist.
          const claimants = [];
          const anyTokUnloaded = [];
          for (const o of anyTok.owners) {
            const p = products.find((x) => x && x.id === o.productId && !isMergedAway(x))
              || await fetchProductFollowingMerge(o.productId).catch(() => null);
            if (p && !claimants.some((c) => c.id === p.id)) claimants.push(p);
            else if (!p) anyTokUnloaded.push(o.productId);
          }
          if (!claimants.length) {
            flash("err", "This label's numbers match registered products, but none could be loaded — try again.");
            return;
          }
          if (claimants.length + anyTokUnloaded.length > 1) {
            // SIBLINGS, NOT COLLISION, when every owner rode ONE code and the
            // index registers them as that code's colourway set (review,
            // PR #354): the collision framing offers the live Merge
            // affordance, and merging two legitimate colourways destroys
            // stock history. Cross-code owners keep the collision framing —
            // one label naming two products IS the duplicate question.
            const ownerCodes = [...new Set(anyTok.owners.map((o) => normaliseStyleCode(o.code)).filter(Boolean))];
            let siblingSet = false;
            // An unloaded owner also blocks the sibling framing — the claim
            // may vouch for the VISIBLE ones while the hidden one is the
            // genuine collision (same rule as resolveStyleNumber's
            // `!unloadedIds.length`).
            if (ownerCodes.length === 1 && !anyTokUnloaded.length) {
              try {
                const sharedClaim = await lookupStyleClaim(ownerCodes[0]);
                siblingSet = allRegisteredSiblings(sharedClaim, claimants.map((c) => c.id));
              } catch { /* unknown stays collision framing — fail closed on merge, not on ask */ }
            }
            setPanel({
              mode: "choose", code: ownerCodes.length === 1 ? (formatStyleCodeForDisplay(ownerCodes[0]) || display) : display,
              claimants, siblings: siblingSet, unloadedIds: anyTokUnloaded,
              // Same rule as the branch above — one token set everywhere.
              allCodes: labelTokens,
            });
            return;
          }
        }
      }
      // THE PER-SIZE RULE (owner spec 2026-08-12, utils/perSizeStyleCode.js):
      // Lacoste prints a different article reference per SIZE — same prefix,
      // same colourway suffix, one article digit moved. When exactly ONE
      // registered product is a per-size sibling of this code, that IS the
      // shoe: file the alias without asking and count it. Two candidates, or
      // a conflict the server can see that this client cannot, drop to the
      // link panel — never a guess. A DIFFERENT colourway suffix never gets
      // here (the rule refuses it), because same fit in another colour is a
      // different product.
      const openLink = (aliasCandidates = null) => setPanel({
        mode: "link", kind: "code", display, normalised,
        // The full derived token set, not raw meta.allCodes — a pick here files
        // through panel.allCodes, and the read code belongs in that identity
        // (CodeRabbit, PR #371; same reasoning as fileAllCodes).
        allCodes: labelTokens,
        // The label's printed model line, when the OCR carried one — the
        // panel's second-strongest suggestion source (linkSuggestions.js).
        modelName: meta && typeof meta.modelName === "string" ? meta.modelName : null,
        // The label's stable word set (owner spec 2026-08-13) — feeds the
        // panel's name tier even on a code-ful read.
        tokens: meta && Array.isArray(meta.tokens) ? meta.tokens : null,
        // The alias store's own candidates, when the token fallback below ran
        // — they surface through the panel's alias tier.
        aliasCandidates,
        // ANY OWNER THE MERGED GATHER ALREADY PROVED (Sonnet architect review,
        // PR #371). This road is reached with a known candidate in hand when
        // the sweep FAILED: the gather found an owner through a secondary
        // token's index claim, declined to resolve it silently, and fell
        // through a chain that cannot see it. buildLinkSuggestions ranks the
        // catalogue by CODE and NAME, so an owner known only from an index
        // claim scores nothing there and would be demoted to a filler row —
        // the panel would have forgotten a product it was just told about.
        // Null on the ordinary dead-end road, where nothing was ever proved.
        owners: knownOwners,
      });
      const p = perSizeAutoCandidate(normalised, products);
      if (p) {
        try {
          const res = await recordLabelCodes({
            productId: p.id, chosenCode: normalised,
            otherCodes: (meta && Array.isArray(meta.allCodes) ? meta.allCodes : [])
              .filter((c) => normaliseStyleCode(c) !== normalised),
          });
          if (res && res.conflicts && res.conflicts.some((c) => c.code === normalised)) {
            // The server knows an owner this client could not see — flagged
            // for review over there; over here the human decides, never the rule.
            flash("warn", `${display} already belongs to another product — flagged for review. Pick the shoe yourself.`, 8000);
            openLink();
            return;
          }
          const otherClashes = (res && res.conflicts ? res.conflicts : []).filter((c) => c.code !== normalised);
          if (otherClashes.length) {
            const codes = otherClashes.map((c) => formatStyleCodeForDisplay(c.code) || c.code).join(", ");
            flash("warn", `${codes} on this label already belongs to another product — flagged as a possible duplicate for review.`, 9000);
          } else {
            flash("ok", `${display} is “${p.name}” — this brand prints a different code per size. Linked; the next scan resolves by itself.`, 6500);
          }
        } catch (err) {
          flash("warn", `${display} matched “${p.name}” (per-size label), but the link could not be saved (${err?.message || err}) — the next scan will match again.`, 8000);
        }
        setPanel(countPanelFor(p));
        return;
      }
      // ── THE TOKEN-OVERLAP FALLBACK (review, PR #354) ───────────────────────
      // Labels registered BEFORE the widening as code-less token readings
      // (t-map aliases) can now extract their serial as a single candidate —
      // which lands here instead of the token flow, and without this step the
      // alias store's HIGH-band answer would never be consulted: registered
      // stock would read as unrecognised until a human re-linked every label.
      // Same bands as handleAliasTokens: HIGH resolves silently; anything
      // else rides the panel's alias tier as candidates.
      let aliasCandidates = null;
      const fallbackTokens = meta && Array.isArray(meta.tokens) ? meta.tokens.filter(Boolean) : [];
      if (fallbackTokens.length >= 2) {
        try {
          const match = await matchLabelAlias(fallbackTokens);
          if (match.band === "high" && match.candidates[0]) {
            const p2 = products.find((x) => x && x.id === match.candidates[0].productId && !isMergedAway(x))
              || await fetchProductFollowingMerge(match.candidates[0].productId).catch(() => null);
            const cp2 = p2 ? countPanelFor(p2) : null;
            if (cp2) {
              flash("ok", `${display} isn't registered as a number, but this label's wording is — “${p2.name}”.`, 6000);
              fileAllCodes(p2.id);
              setPanel(cp2);
              return;
            }
          }
          if (Array.isArray(match.candidates) && match.candidates.length) aliasCandidates = match.candidates;
        } catch { /* the panel below is the degrade path — never a dead end */ }
      }
      // A clean read nothing owns NEVER dead-ends (the Lacoste labels blocked
      // a live count exactly here). The operator is holding a real shoe —
      // offer "this is the same shoe as…" with a product search; the pick
      // files a code alias through the existing labelAlias door, so the next
      // scan of this size resolves silently. "Note as never registered"
      // survives inside the panel as the deliberate answer, not the automatic
      // one.
      openLink(aliasCandidates);
    } finally { setBusy(false); }
  }, [hub, products, flash]);

  // ── The count's LABEL-READING path (owner design fix 2026-08-06) ──────────
  // A reading with no printed code is matched against the alias store by token
  // OVERLAP, never re-derived equality. Three bands: HIGH resolves silently;
  // MID shows the candidate LARGE and asks (a yes files the reading as another
  // alias, so the next scan of it is silent); LOW is the calm never-registered
  // path. A network failure is an error, never a false never-registered.
  const [aliasConfirm, setAliasConfirm] = useState(null);  // { tokens, candidates:[product], index, modelName }
  const handleAliasTokens = useCallback(async (tokens, meta = null) => {
    if (!hub) return;
    // A code-less read still often prints the MODEL NAME — it rides the meta
    // and feeds the link panel's name tier (CodeRabbit, PR #349).
    const modelName = meta && typeof meta.modelName === "string" ? meta.modelName : null;
    setBusy(true);
    try {
      let match;
      try {
        match = await matchLabelAlias(tokens);
      } catch (err) {
        flash("err", `Couldn't check that reading (${err?.message || err}) — try again.`);
        return;
      }
      const resolveCandidate = async (pid) => {
        const local = products.find((x) => x && x.id === pid && !isMergedAway(x)) || null;
        return local || await fetchProductFollowingMerge(pid).catch(() => null);
      };
      if (match.band === "high" && match.candidates[0]) {
        const p = await resolveCandidate(match.candidates[0].productId);
        if (p) { setPanel(countPanelFor(p)); return; }
      }
      if (match.band === "high" || match.band === "mid") {
        const candidates = [];
        for (const c of match.candidates) {
          const p = await resolveCandidate(c.productId);
          if (p) candidates.push(p);
        }
        if (candidates.length) { setAliasConfirm({ tokens, candidates, index: 0, modelName }); return; }
      }
      // A reading nothing matches NEVER dead-ends (same rule as the
      // style-number path): offer the link panel — the pick files this reading
      // as a token alias, so the next read of this label resolves. The match
      // call's own candidates ride along: below-band scores were previously
      // DISCARDED here, which is how the panel opened blank on the floor —
      // now they seed the suggestion list (linkSuggestions.js, alias tier).
      const preview = `reading (${tokens.length} tokens): ${tokens.slice(0, 5).join(" ")}`;
      setPanel({ mode: "link", kind: "tokens", tokens, preview, modelName,
                 aliasCandidates: match && Array.isArray(match.candidates) ? match.candidates : null });
    } finally { setBusy(false); }
  }, [hub, products, flash]);

  useEffect(() => {
    const uninstall = installBarcodeListener();
    const unsub = subscribeBarcode((value) => { handleCode(value); });
    return () => { unsub(); uninstall(); };
  }, [handleCode]);

  // Secondary path: type a name/code. Scan stays primary.
  const [query, setQuery] = useState("");
  // UNCAPPED (owner fix: the old { limit: 12 } silently truncated name
  // searches — the full set only ever appeared via a barcode hit). Every match
  // is reachable; RENDERING is paged (SEARCH_PAGE at a time) so a broad query
  // cannot stall the phone.
  const SEARCH_PAGE = 60;
  const [searchShown, setSearchShown] = useState(SEARCH_PAGE);
  useEffect(() => { setSearchShown(SEARCH_PAGE); }, [query, tab]);
  const searchHits = useMemo(() => {
    if (!query.trim()) return [];
    // The REGISTER search lists footwear ONLY — sneakers, soccer boots and the
    // rest of the footwear group — through the ONE cross-app classifier
    // (productIsFootwear, src/utils/footwearLine.js; soccer-boots is already a
    // FOOTWEAR_CATEGORY_KEYS member). Clothing, perfume, bags and accessories
    // can never appear. The classifier is preferred over the raw category
    // field, and it is deliberately NOT widened here: it is mirrored byte-for-
    // byte in marathon-pos-app, where it decides hub-vs-shop deduction.
    const pool = tab === "register" ? registerSearchPool(products) : products;
    return searchProducts(pool, query, { limit: Infinity });
  }, [products, query, tab]);

  // ── Derived views ──────────────────────────────────────────────────────────
  const progress = useMemo(
    () => registrationProgress({ products, hubStock: hubStock || {}, registered }),
    [products, hubStock, registered],
  );
  const countDone = Object.keys(counted).length;
  const countTotal = useMemo(() => {
    if (!hubStock) return 0;
    const all = countsAllCategories(hub);
    const byId = new Map((products || []).filter((p) => p && p.id).map((p) => [p.id, p]));
    return Object.entries(hubStock).reduce((n, [pid, cells]) => n + Object.keys(cells || {}).filter((k) => isCountableCellKey(k, byId.get(pid), all)).length, 0);
  }, [hubStock, hub, products]);

  // ── LEFTOVERS RECOMPUTE, THEY ARE NOT A SNAPSHOT ──────────────────────────
  // Every input is live state: `products` is the app's subscribed catalogue,
  // `registered` is refetched after each registration, and `identity.map` is
  // dropped and refetched whenever anything files a code or an alias
  // (invalidateIdentity below). Nothing here is stored, so registering a shoe
  // takes it off this list in the same session with no reload — the owner's
  // rule. `identity.ready` gates the FIRST paint only: listing a product as
  // unregistered before the identity stores have answered would show a card
  // and then snatch it away.
  const identity = useLabelIdentity();
  const leftovers = useMemo(() => {
    if (!hubStock || !identity.ready) return [];
    return buildLeftovers({ hub, products, hubStock, registered, allStock, identityMap: identity.map });
  }, [hub, products, hubStock, registered, allStock, identity.map, identity.ready]);
  // "We don't know yet" and "there is nothing" must never look the same on a
  // warehouse phone: a green "Nothing left over" tick shown while the identity
  // stores are still answering reads as "the pass is finished". `ready` goes
  // true once and never back, so this covers the FIRST load only — a later
  // refresh keeps the list on screen and says so beside it.
  const leftoversUnknown = !identity.ready;

  // Finished lines (zero stock everywhere, cells at this hub) and the
  // Deactivated list — same live inputs as `leftovers`, so a deactivation
  // moves a card between sections the moment /products echoes the write.
  const finishedLines = useMemo(() => {
    if (!hubStock || !identity.ready || !allStock) return [];
    return buildFinishedLines({ hub, products, hubStock, registered, allStock, identityMap: identity.map });
  }, [hub, products, hubStock, registered, allStock, identity.map, identity.ready]);
  // THE THIRD SECTION (owner spec 2026-08-31, BUG 2): every unregistered
  // footwear product the other two lists structurally cannot carry — stock only
  // outside the cleanup hubs, or no cells at all. 174 products live on
  // 2026-08-31, visible in NO list before this.
  const unregisteredElsewhere = useMemo(() => {
    if (!hubStock || !identity.ready || !allStock) return [];
    return buildUnregisteredElsewhere({ hub, products, hubStock, registered, allStock, identityMap: identity.map });
  }, [hub, products, hubStock, registered, allStock, identity.map, identity.ready]);
  const deactivatedRows = useMemo(
    () => buildDeactivatedRows({ products, allStock }),
    [products, allStock]);

  // ── THE LIKELY TWIN, PER LEFTOVER CARD (owner spec 2026-09-05, BUILD 2) ────
  // Built from ONE index over the catalogue (buildTwinIndex) rather than a scan
  // per card: with 300 rows on screen a per-card scan of ~4k products would
  // lock a warehouse phone up. Only the rows actually rendered are asked, and
  // only when the network stock picture is in (the ranking is evidence-based —
  // units, locations, photo, code — and ranking on a null allStock would
  // nominate on the wrong evidence). Never merges anything: the row is a
  // one-tap route into the existing merge screen, which still asks.
  const twinIndex = useMemo(
    () => (allStock ? buildTwinIndex({ products, identityMap: identity.map }) : null),
    [products, identity.map, allStock]);
  const twinFor = useMemo(() => {
    if (!twinIndex) return () => null;
    const cache = new Map();
    return (product) => {
      if (!product || !product.id) return null;
      if (!cache.has(product.id)) {
        cache.set(product.id, suggestTwin(product, { index: twinIndex, allStock, identityMap: identity.map }));
      }
      return cache.get(product.id);
    };
  }, [twinIndex, allStock, identity.map]);

  // One route into the merge overlay from every leftovers card, with the
  // pre-picked survivor when the card offered one. `ensureAllStock` first: the
  // merge screen refuses to enable its commit without the network picture.
  const openMerge = useCallback(async (loser, other) => {
    await ensureAllStock().catch(() => {});
    setMerge({ loser, other: other || null });
  }, [ensureAllStock]);
  // One tap each way. No confirm dialog by design — the action is reversible
  // in one tap, and the flash says what happened and what it means.
  const doDeactivate = useCallback(async (product) => {
    setBusy(true);
    try {
      const res = await deactivateProduct(product.id);
      if (res.ok) flash("ok", `${product.name} deactivated — no refills, not orderable. Reactivate below, or receive stock into it.`);
      else flash("err", `Could not deactivate: ${res.reason || "unknown"}`);
    } finally { setBusy(false); }
  }, [flash]);
  const doReactivate = useCallback(async (product) => {
    setBusy(true);
    try {
      const res = await reactivateProduct(product.id);
      if (res.ok) flash("ok", `${product.name} is active again — refills and ordering resume.`);
      else flash("err", `Could not reactivate: ${res.reason || "unknown"}`);
    } finally { setBusy(false); }
  }, [flash]);

  const refreshAfterMerge = useCallback(async () => {
    setMerge(null);
    setPanel(null);
    setAllStock(null);
    // A merge repoints every claim and every alias the loser owned onto the
    // survivor — the identity map is stale the moment it lands.
    invalidateIdentity();
    if (hub) {
      const [stock, reg] = await Promise.all([loadHubStock(hub), loadRegister(hub)]);
      setHubStock(stock);
      setRegistered(reg);
    }
  }, [hub]);

  // ── Registration writes ────────────────────────────────────────────────────
  const doRegister = useCallback(async ({ product, size, qty, styleCode = null, store = null }) => {
    setBusy(true);
    try {
      // ALL the facts ride this one call — size, style number AND the shop
      // the display stands at (the slot the count reads).
      const res = await registerDisplayUnit({ hub, product, size, qty, styleCode, store });
      if (!res.ok) { flash("err", res.message || "Could not register."); return; }
      // A registration may have filed a style code, a code alias or a wording
      // alias. The identity map is what Leftovers reads to decide "registered",
      // so it is PATCHED here with exactly what was written — that takes the
      // card off the list in the same session, with no reload and with no
      // round trip (owner rule 2026-08-23). A 200-shoe pass used to be 200
      // refetches of two whole nodes, each one briefly emptying the list.
      if (styleCode) {
        noteRegistered(product.id, {
          // NORMALISED, like the server map's own entries — a raw and a
          // normalised spelling of one code would otherwise show as two chips.
          codes: [styleCode.code, ...(styleCode.allCodes || [])].map((c) => normaliseStyleCode(c)).filter(Boolean),
          tokens: styleCode.aliasTokens || null,
        });
      }
      setRegistered(await loadRegister(hub));
      setHubStock(await loadHubStock(hub));
      if (res.warning) flash("warn", res.warning, 9000);
      else if (res.already) flash("ok", `${product.name} — size ${size} was already registered.`);
      else flash("ok", `${product.name} — size ${size}: ${qty} added to ${cleanupHubLabel(hub)}.`);
      setPanel(null);
      setQuery("");
    } finally { setBusy(false); }
  }, [hub, flash]);

  const doExtra = useCallback(async ({ product, size, store = null }) => {
    setBusy(true);
    try {
      const res = await addExtraDisplayUnit({ hub, product, size, store });
      if (!res.ok) { flash("err", res.message || "Could not add."); return; }
      setRegistered(await loadRegister(hub));
      setHubStock(await loadHubStock(hub));
      if (res.warning) flash("warn", res.warning, 8000);
      else flash("ok", `One more size ${size} added.`);
    } finally { setBusy(false); }
  }, [hub, flash]);

  // ── Count writes (the proven fences) ───────────────────────────────────────
  const canAdjust = canAdjustHubCount(viewer);
  // `actual` is the SHELF count; `offShelf` the units the system knows stand
  // elsewhere (displays at shops, ready orders). The stores compute every
  // delta as shelf + offShelf − booked, so an honest count never destroys an
  // off-shelf unit (owner spec 2026-08-12).
  const doCount = useCallback(async ({ product, sizeKey, expected, actual, offShelf = 0, offShelfNote = null }) => {
    if (!session) return;
    setBusy(true);
    try {
      const args = { hub, sessionId: session.sessionId, productId: product.id, sizeKey, expected, offShelf, offShelfNote };
      const shelfExpected = expected - offShelf;
      const res = actual === shelfExpected
        ? await confirmCell(args)
        : canAdjust
          ? await adjustCell({ ...args, actual, actorRole })
          : await flagCell({ ...args, actual });
      if (!res.ok) {
        flash(res.stale ? "warn" : "err", res.message || "Could not record.", 6500);
        // The fence rejected because the cell moved (a POS sale, a released
        // shipment). Pull that ONE cell back into the frozen snapshot so the
        // panel's next attempt is against the number the fence will accept —
        // without this a released-then-recounted cell loops on the same toast.
        if (res.stale && typeof res.live === "number") {
          setHubStock((s) => {
            if (!s) return s;
            const node = { ...(s[product.id] || {}) };
            node[sizeKey] = { ...(node[sizeKey] || {}), qty: res.live };
            return { ...s, [product.id]: node };
          });
        }
        return;
      }
      setCounted((c) => ({ ...c, [cellKey(product.id, sizeKey)]: res.record }));
      if (res.warning) flash("warn", res.warning, 9000);
      else flash("ok", actual === shelfExpected ? "Confirmed." : canAdjust ? `Shelf adjusted to ${actual}${offShelf ? ` (+${offShelf} off-shelf stays booked)` : ""}.` : `Flagged for an admin (${actual}).`);
    } finally { setBusy(false); }
  }, [hub, session, canAdjust, actorRole, flash]);

  // ── The LINK panel's two exits (owner spec 2026-08-12) ─────────────────────
  // A pick files the reading through the EXISTING labelAlias door — a code
  // files as an exact code alias (recordLabelCodes), a token reading as a
  // token alias (addLabelAlias) — then counting continues on the picked
  // product. Filing is best-effort: a failed write warns and still opens the
  // count (the human vouched for the identity; blocking the count on a network
  // blink is the exact dead-end this panel removes). Note-as-never-registered
  // is the deliberate second exit, with the same failed-write honesty as ever.
  const doLinkPick = useCallback(async (p) => {
    if (!panel || panel.mode !== "link" || !p) return;
    setBusy(true);
    // What was ACTUALLY persisted. The local identity patch below must describe
    // only that — a failed write, or a code that clashed and was filed as a
    // duplicate flag rather than a link, must not take the product off
    // Leftovers on the strength of a registration that never landed.
    let filedCodes = [];
    let filedTokens = null;
    try {
      if (panel.kind === "code") {
        const shown = formatStyleCodeForDisplay(panel.normalised) || panel.display;
        try {
          const res = await recordLabelCodes({
            productId: p.id, chosenCode: panel.normalised,
            otherCodes: (panel.allCodes || []).filter((c) => normaliseStyleCode(c) !== panel.normalised),
          });
          const conflicts = new Set(((res && res.conflicts) || []).map((c) => c && c.code).filter(Boolean));
          filedCodes = [...new Set([panel.normalised, ...(panel.allCodes || [])]
            .map((c) => normaliseStyleCode(c)).filter(Boolean))]
            .filter((c) => !conflicts.has(c));
          const clash = conflicts.has(panel.normalised);
          if (clash) {
            flash("warn", `${shown} already belongs to another product — flagged as a possible duplicate for review. Counting “${p.name}” anyway.`, 9000);
          } else {
            flash("ok", `${shown} linked to “${p.name}” — the next scan of this label resolves by itself.`);
          }
        } catch (err) {
          flash("warn", `Counting “${p.name}”, but the link could not be saved (${err?.message || err}) — the next scan of ${shown} will ask again.`, 8000);
        }
      } else {
        try {
          await addLabelAlias({ productId: p.id, tokens: panel.tokens });
          filedTokens = panel.tokens || null;
          flash("ok", `Label linked to “${p.name}” — the next read of it resolves by itself.`);
        } catch (err) {
          flash("warn", `Counting “${p.name}”, but the link could not be saved (${err?.message || err}) — the next read will ask again.`, 8000);
        }
      }
      // If a code or a wording was actually filed against p, p is REGISTERED
      // and must leave Leftovers immediately. Patched, not refetched: the
      // client knows exactly what it just wrote — and only that. A failed write
      // leaves the card where it is (the next scan will ask again, as the
      // warning says), so the list never hides a product on a promise.
      if (filedCodes.length || (filedTokens && filedTokens.length)) {
        noteRegistered(p.id, { codes: filedCodes, tokens: filedTokens });
      }
      setPanel(countPanelFor(p));
      setQuery("");
    } finally { setBusy(false); }
  }, [panel, flash]);

  const doLinkNote = useCallback(async () => {
    if (!panel || panel.mode !== "link") return;
    const label = panel.kind === "code" ? panel.display : panel.preview;
    setBusy(true);
    try {
      const noted = await recordUnresolvedScan({ hub, code: label, context: "count" })
        .catch((e) => ({ ok: false, message: String(e?.message || e) }));
      if (noted.ok) {
        setUnresolved((u) => ({ ...u, [unresolvedScanKey(label)]: { code: label, context: "count" } }));
        setPanel(null);
        flash("warn", `${label} noted as never registered. Carry on.`);
      } else {
        flash("err", `The note could not be saved (${noted.message || "write failed"}) — try again.`);
      }
    } finally { setBusy(false); }
  }, [panel, hub, flash]);/*@end useHubCleanupEngine*/
  return {
    registry, hub, setHubRaw, tab, setTab, setHub, busy, setBusy, toast, setToast, toastTimer, flash, hubStock, setHubStock, registered, setRegistered,
    unresolved, setUnresolved, duplicates, setDuplicates, session, setSession, counted, setCounted, allStock, setAllStock, offSources, setOffSources,
    offError, setOffError, loadOffShelf, loading, setLoading, loadError, setLoadError, ensureAllStock, cameraOpen, setCameraOpen, manual, setManual,
    panel, setPanel, merge, setMerge, fullList, setFullList, handleCode, handleStyleNumber, aliasConfirm, setAliasConfirm, handleAliasTokens, query,
    setQuery, SEARCH_PAGE, searchShown, setSearchShown, searchHits, progress, countDone, countTotal, identity, leftovers, leftoversUnknown,
    finishedLines, unregisteredElsewhere, deactivatedRows, twinIndex, twinFor, openMerge, doDeactivate, doReactivate, refreshAfterMerge, doRegister,
    doExtra, canAdjust, doCount, doLinkPick, doLinkNote,
  };
}

export function useLinkPanelEngine({ panel, products, busy, onPick, onNote, onClose }) {/*@lift useLinkPanelEngine*/
  const [q, setQ] = useState("");
  // UNCAPPED, like every other search in this file (the { limit: 12 } cap
  // silently truncated name searches once already — see the count search's
  // comment). Rendering is paged so a broad query cannot stall the phone.
  const LINK_PAGE = 12;
  const [linkShown, setLinkShown] = useState(LINK_PAGE);
  useEffect(() => { setLinkShown(LINK_PAGE); }, [q]);
  const hits = useMemo(() => (q.trim() ? searchProducts(products, q, { limit: Infinity }) : []), [products, q]);
  const shown = panel.kind === "code" ? (formatStyleCodeForDisplay(panel.normalised) || panel.display) : null;

  // ── RANKED SUGGESTIONS — the panel must NEVER be empty (owner spec
  // 2026-08-13, hardened same day after the SFA/SMA floor case) ── an empty
  // search box sent the operator hunting BY NAME, the exact duplicate-creating
  // behaviour the style-code system removes. buildLinkSuggestions ranks the
  // in-memory catalogue against everything this label gave us — code family,
  // same colour code, near-miss codes, shared code fragments, the printed
  // model name, the alias store's own candidates — with zero extra reads, and
  // fillToMin pads the tail with the closest catalogue rows (honestly worded)
  // so the operator ALWAYS gets photos to compare before falling back to
  // search. Tapping one goes through the SAME onPick as a search hit: the
  // operator decides, nothing auto-links (the tight auto-link threshold lives
  // in perSizeStyleCode.js and is untouched by any of this).
  const SUGGEST_PAGE = 10; // the owner asked for at least 10 on screen
  const suggestions = useMemo(() => {
    const ranked = buildLinkSuggestions({
    kind: panel.kind, normalised: panel.normalised, modelName: panel.modelName,
    tokens: panel.tokens, aliasCandidates: panel.aliasCandidates,
    // EVERY code-shaped token the label printed pools into this one ranked
    // list (owner spec 2026-08-13) — each row's reason names which token
    // found it, and the operator picks by photo.
    allCodes: panel.allCodes,
    // "Show me everything" must not silently drop the exact owners the picker
    // had just listed — the operator asked for the WHOLE list, and a list that
    // hides the rows they came from is a narrower answer than the one they
    // escaped (owner spec 2026-08-15). Off on the dead-end road, where exact
    // owners are by definition absent.
      includeExact: !!panel.everything,
      excludeIds: panel.excludeIds, products, fillToMin: SUGGEST_PAGE,
    });
    // ── OWNERS THE CATALOGUE RANKING CANNOT SEE (CodeRabbit, PR #371) ────────
    // buildLinkSuggestions ranks the in-memory catalogue, so a product a label
    // code identifies through the ALIAS store — never stamped on the product
    // row — cannot appear above. When this panel is the picker's "show me
    // everything" exit, dropping those owners would make the full list
    // NARROWER than the short list it replaced. They go in FIRST, as what they
    // are. This is the intake gate's addServerOwners, ported.
    const ex = new Set(panel.excludeIds || []);
    for (const o of [...(panel.owners || [])].reverse()) {
      if (!o || !o.product || ex.has(o.product.id)) continue;
      // It may ALREADY be here — but as a `fillToMin` filler reading "no code
      // or name overlap", which is the opposite of the truth for a product one
      // of these numbers actually identifies. A proven owner outranks anything
      // the catalogue ranking inferred, so the weaker row is replaced (its own
      // reasons ride along); a row that already scored exact is left alone.
      const at = ranked.findIndex((s) => s.product.id === o.product.id);
      if (at >= 0 && ranked[at].score >= TIER_SCORES.exact) continue;
      const prior = at >= 0 ? ranked.splice(at, 1)[0] : null;
      const codes = (o.codes || []).filter(Boolean);
      ranked.unshift({
        product: o.product,
        code: codes.length === 1 ? codes[0] : (prior && prior.code) || null,
        field: codes.length === 1 ? "confirmed" : (prior && prior.field) || null,
        tier: "exact", score: TIER_SCORES.exact, weak: false,
        reasons: [
          codes.length
            ? `a number on this label already identifies this product — matched ${codes.map((c) => formatStyleCodeForDisplay(c) || c).join(" · ")}`
            : "a number on this label already identifies this product",
          // Only a REAL prior tier is worth keeping; a filler's "no overlap"
          // line beside "already identifies this product" reads as a
          // contradiction.
          ...(prior && !prior.weak ? prior.reasons : []),
        ],
      });
    }
    return ranked;
  }, [panel, products]);
  const [suggestShown, setSuggestShown] = useState(SUGGEST_PAGE);
  // weak rows are BROWSING evidence (linkSuggestions.js) — when they are all
  // there is, the heading must say "closest we have", not claim a match
  // (substitute review, PR #353: prefix-cousins under "is it one of these?"
  // dressed weak rows up as suggestions).
  const anyRealMatch = suggestions.some((s) => !s.weak);

  // REACHED FROM THE PICKER ("show me everything") the opening claim would be
  // a lie — something DOES own one of this label's numbers, the operator just
  // said it isn't the shoe in their hand. Same panel, same mechanics, honest
  // words (owner spec 2026-08-15).
  const everything = !!panel.everything;/*@end useLinkPanelEngine*/
  return {
    q, setQ, LINK_PAGE, linkShown, setLinkShown, hits, shown, SUGGEST_PAGE, suggestions, suggestShown, setSuggestShown, anyRealMatch, everything,
  };
}

export function useChoosePanelEngine({ panel, tab, busy, onPick, onNone, onMerge, onShowAll, onClose }) {/*@lift useChoosePanelEngine*/
  const [photoColours, setPhotoColours] = useState(null);
  const [shooting, setShooting] = useState(false);
  const [autoNote, setAutoNote] = useState(null);
  const fileRef = useRef(null);
  const siblings = !!panel.siblings;

  // Candidates enriched with palettes. Most existing products carry no stored
  // dominantColours (the field only lands when a shoe photo was taken at
  // registration) — without this, the margin decision would fail closed on
  // every legacy product forever. The palette is computed once from the
  // product's own stored photo (CORS-enabled bucket) and kept in-session;
  // nothing is written back. A photo that cannot be read stays palette-less,
  // and selectByColourAffinity then refuses to auto-pick — fail closed.
  const paletteCache = useRef({});
  const [enriched, setEnriched] = useState(null);
  const enrichCandidates = async () => {
    const list = await Promise.all(panel.claimants.map(async (p) => {
      if (!p) return p;
      if (Array.isArray(p.dominantColours) && p.dominantColours.length) return p;
      if (!(p.id in paletteCache.current)) {
        paletteCache.current[p.id] = p.photoUrl ? await extractDominantColours(p.photoUrl).catch(() => []) : [];
      }
      const dc = paletteCache.current[p.id];
      return dc && dc.length ? { ...p, dominantColours: dc } : p;
    }));
    setEnriched(list);
    return list;
  };
  const candidates = enriched || panel.claimants;
  const ordered = photoColours ? orderByColourAffinity(candidates, photoColours) : candidates;

  // Earlier answers for this code — fetched once; a failed fetch degrades to
  // asking (never to a broken picker). Only sibling sets use them.
  const [answers, setAnswers] = useState(null);
  useEffect(() => {
    if (!siblings || !panel.code) return;
    let cancelled = false;
    fetchColourwayAnswers(normaliseStyleCode(panel.code))
      .then((rows) => { if (!cancelled) setAnswers(rows); })
      .catch(() => { if (!cancelled) setAnswers([]); });
    return () => { cancelled = true; };
  }, [siblings, panel.code]);

  // The pick IS the answer — store it against the shoe's signature (code +
  // the palette of the photo that DROVE this pick) so the question is never
  // asked twice for this physical shoe. The palette is passed EXPLICITLY by
  // the photo handler: the auto path decides before setPhotoColours commits,
  // so reading the state here would record the PREVIOUS photo's palette (or
  // none) against this answer — a stale signature that could silently
  // resolve a different shoe to the wrong colourway later (Kimi review,
  // PR #334). Best-effort: a failed store just means one more ask.
  const pick = (p, { remember = true, palette = photoColours } = {}) => {
    if (remember && siblings && panel.code && palette) {
      recordColourwayAnswer({
        code: normaliseStyleCode(panel.code), productId: p.id, palette,
      }).catch(() => {});
    }
    onPick(p);
  };

  async function handleShoePhoto(e) {
    const file = e.target.files && e.target.files[0];
    e.target.value = "";
    if (!file) return;
    setShooting(true);
    try {
      const colours = await extractDominantColours(file);
      if (!colours.length) { setPhotoColours(null); return; }
      if (siblings) {
        // Step 2 — the remembered answer. Already human-vouched, so it needs
        // no re-remembering; fail-closed matching inside.
        const remembered = matchColourwayAnswers(answers || [], colours);
        const rememberedProduct = remembered ? panel.claimants.find((c) => c && c.id === remembered) : null;
        if (rememberedProduct) { pick(rememberedProduct, { remember: false }); return; }
        // Step 3 — the margin decision, against every candidate's stored
        // image (palettes computed on the fly where not stored). `auto` only
        // on a clear win — and an auto pick is NEVER stored as an answer:
        // the answer store is human decisions only, or a margin-cleared guess
        // could later bypass the margin through step 2 (CodeRabbit, PR #334).
        // Only the HUMAN's tap below is remembered.
        const withPalettes = await enrichCandidates();
        const decided = selectByColourAffinity(withPalettes, colours);
        if (decided.kind === "auto") { pick(decided.product, { remember: false }); return; }
        setAutoNote("The photo can't separate these on colour — tap the shoe in your hand.");
      }
      setPhotoColours(colours);
    } finally { setShooting(false); }
  }

  // The card rows, in the shared renderer's shape. `reasons` carries WHICH of
  // the label's numbers found this product — the whole point of the merged
  // list — and the colour leader's hint, which used to be a separate line.
  const rows = ordered.map((p, i) => {
    const codes = (panel.matchedCodes && panel.matchedCodes[p.id]) || [];
    // A single-code picker (a barcode duplicate, one claimed code) still names
    // its number on every row: the operator should never have to infer it.
    const shownCodes = codes.length ? codes : (panel.code ? [panel.code] : []);
    const reasons = [];
    if (shownCodes.length) {
      reasons.push(`matched ${shownCodes.map((c) => formatStyleCodeForDisplay(c) || c).join(" · ")}`);
    }
    if (photoColours && i === 0) reasons.push("closest colour match — check it, don't trust it");
    return {
      product: p,
      code: shownCodes.length === 1 ? shownCodes[0] : null,
      field: shownCodes.length === 1 ? "confirmed" : null,
      reasons,
    };
  });/*@end useChoosePanelEngine*/
  return {
    photoColours, setPhotoColours, shooting, setShooting, autoNote, setAutoNote, fileRef, siblings, paletteCache, enriched, setEnriched,
    enrichCandidates, candidates, ordered, answers, setAnswers, pick, handleShoePhoto, rows,
  };
}

export function useRegisterPanelEngine({ panel, hub, registered, duplicates, products, busy, allStock, registry, identityMap,
                         onRegister, onExtra, onMerge, onClose }) {/*@lift useRegisterPanelEngine*/
  const { product } = panel;
  const sizes = realSizes(product);
  const [size, setSize] = useState(panel.size && sizes.includes(String(panel.size)) ? String(panel.size) : null);
  const [qty, setQty] = useState(1);
  // FACT 3 — which shop floor the display stands on (owner spec 2026-08-12:
  // one display SLOT per product per store; the count reads the slot). Required
  // for a NEW registration; on an already-registered display it is the way to
  // attach the store a legacy row never captured.
  const [dispStore, setDispStore] = useState(null);

  // ── The style-number step's state ──────────────────────────────────────────
  const codeOnFile = product.styleCodeNormalised || null;
  const [chosenCode, setChosenCode] = useState(null);      // display form, chosen or typed
  const [codeSource, setCodeSource] = useState(null);      // "label" | "manual"
  const [labelPhoto, setLabelPhoto] = useState(null);      // prepareLabelPhoto result, evidence
  const [skipReason, setSkipReason] = useState(null);
  const [skipOpen, setSkipOpen] = useState(false);
  const [aliasTokens, setAliasTokens] = useState(null);    // a label READING (no printed code)
  const [allCodes, setAllCodes] = useState(null);          // every code token on a multi-token label
  const [onFileReaderOpen, setOnFileReaderOpen] = useState(false); // optional alias capture for coded products

  // The shared tongue-label reader hands back the chosen code — one capture
  // path for BOTH passes (owner reversal 2026-08-06), never a second build.
  const takeCode = (code, { source, labelPhoto: photo, allCodes: codes = null, tokens = null, tokensAgreed = false }) => {
    setChosenCode(code);
    setCodeSource(source);
    setLabelPhoto(source === "label" ? photo : null);
    // Every code-shaped token the label printed (multi-token labels) — the
    // save files them ALL as identities of this product (owner spec 2026-08-08).
    setAllCodes(Array.isArray(codes) && codes.length > 1 ? codes : null);
    // The label's WORDING files as an alias beside the codes ONLY when it
    // passed the ≥2-of-3 frame agreement (the reader says so in
    // tokensAgreed). A coded read's wording is one frame's OCR — it ranks
    // suggestions, it is never written as a permanent identity (review, PR
    // #417: a glare-frame "MOTI0N" in /label_aliases is forever). Never into
    // styleCodeNormalised either way; a typed code carries no wording.
    setAliasTokens(source === "label" && tokensAgreed && Array.isArray(tokens) && tokens.length >= 2 ? tokens : null);
    setSkipReason(null);
  };
  // A reading with no printed article number: filed as an ALIAS on save —
  // never into styleCodeNormalised, so a product that already carries a code
  // simply gains another way to be found (no immutability dead end, ever).
  const takeTokens = (tokens) => {
    setAliasTokens(tokens);
    setChosenCode(null);
    setCodeSource(null);
    setLabelPhoto(null);
    setSkipReason(null);
  };

  // The collision fence — but no longer a wall. A code some OTHER live product
  // carries CHANGES MEANING here (owner spec 2026-08-07): the operator has
  // already found and selected this product, a human has vouched for the
  // identity, so the collision is a QUESTION — "same shoe, or a different
  // colourway?" — never an automatic duplicate and never a silent save.
  //   same shoe          → the genuine duplicate: route to the existing merge.
  //   different colourway → registered as a SIBLING owner via styleCodeSibling;
  //                         both keep the code, neither is flagged.
  const conflictOwners = chosenCode ? styleCodeOwners(chosenCode, products, product.id) : [];
  // Confident code-relatives of OTHER products (family / misread / truncated /
  // pending-exact) — the non-blocking wrong-shoe heads-up below. Exact owners
  // are the collision question's job, colourway near-misses are normal stock.
  const nearRelatives = useMemo(() => {
    const norm = chosenCode ? normaliseStyleCode(chosenCode) : null;
    if (!norm) return [];
    return codeSuggestions(norm, products)
      .filter((s) => s.product.id !== product.id
        && (s.tier === "family" || s.tier === "misread" || s.tier === "truncated" || s.tier === "pendingExact"))
      // codeSuggestions returns catalogue-iteration order; the note shows ONE
      // relative, so it must be the STRONGEST, not the first encountered
      // (Sonnet + Kimi substitute review, PR #351 — their one shared finding).
      .sort((a, b) => b.score - a.score);
  }, [chosenCode, products, product.id]);
  // Answered "different colourway" for THIS code (or the index already lists
  // this product as a sibling owner — checked below). Keyed by the normalised
  // code so re-entering a different code re-asks.
  const [siblingOkFor, setSiblingOkFor] = useState(null);
  const [siblingBusy, setSiblingBusy] = useState(false);
  const [siblingErr, setSiblingErr] = useState(null);
  const chosenNormalised = chosenCode ? normaliseStyleCode(chosenCode) : null;
  const siblingOk = !!chosenNormalised && siblingOkFor === chosenNormalised;

  // If the index ALREADY registers this product and the conflicting owner(s)
  // as siblings of this code — a previously answered pair — don't re-ask.
  useEffect(() => {
    let stale = false;
    if (!chosenNormalised || !conflictOwners.length || siblingOk) return undefined;
    lookupStyleClaim(chosenNormalised).then((claim) => {
      if (stale || !claim) return;
      const ids = [product.id, ...conflictOwners.map((p) => p.id)];
      if (allRegisteredSiblings(claim, ids)) setSiblingOkFor(chosenNormalised);
    }).catch(() => {});
    return () => { stale = true; };
    // conflictOwners is derived from chosenCode+products; the code is the key.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [chosenNormalised, product.id, siblingOk]);

  // Order matters: a captured READING outranks the null default even when a
  // code is on file — the store files it as an alias alongside the code.
  const styleCodePayload = skipReason
    ? { skipped: skipReason }
    : chosenCode
      ? { code: chosenCode, source: codeSource || "manual", labelPhoto: codeSource === "label" ? labelPhoto : null,
          ...(allCodes ? { allCodes } : {}),
          // The wording files as an alias ALONGSIDE the code (registerDisplayUnit
          // files aliasTokens whenever present, code or no code).
          ...(aliasTokens ? { aliasTokens } : {}) }
      : aliasTokens
        ? { aliasTokens }
        : null;
  const styleReady = styleStepSatisfied(product, styleCodePayload)
    && collisionQuestion({ conflictOwners, siblingOk }) !== "ask";

  const regFor = (s) => registered[`${product.id}__${stockSizeKey(s)}`] || null;
  const marks = {};
  for (const s of sizes) { const r = regFor(s); if (r) marks[s] = `✓${r.qty > 1 ? ` ${r.qty}` : ""}`; }

  const dup = openDuplicateFor(product.id, duplicates);
  const dupOther = dup ? products.find((p) => p && p.id === dup.otherId) : null;
  const existing = size ? regFor(size) : null;

  const stockLocs = allStock ? locationsHolding(product.id, allStock) : null;

  const SKIP_LABELS = {
    label_unreadable: "Label is there but unreadable",
    label_missing: "Tongue label is missing",
    no_code_exists: "This brand prints no style number",
  };/*@end useRegisterPanelEngine*/
  return {
    product, sizes, size, setSize, qty, setQty, dispStore, setDispStore, codeOnFile, chosenCode, setChosenCode, codeSource, setCodeSource, labelPhoto,
    setLabelPhoto, skipReason, setSkipReason, skipOpen, setSkipOpen, aliasTokens, setAliasTokens, allCodes, setAllCodes, onFileReaderOpen,
    setOnFileReaderOpen, takeCode, takeTokens, conflictOwners, nearRelatives, siblingOkFor, setSiblingOkFor, siblingBusy, setSiblingBusy, siblingErr,
    setSiblingErr, chosenNormalised, siblingOk, styleCodePayload, styleReady, regFor, marks, dup, dupOther, existing, stockLocs, SKIP_LABELS,
  };
}

export function useCountPanelEngine({ panel, hub, hubStock, counted, busy, canAdjust, offSources, offError, onRetryOffShelf, registry, identityMap, onRecord, onClose }) {/*@lift useCountPanelEngine*/
  const { product } = panel;
  const cells = hubStock[product.id] || {};
  // Every category at Hub 3: a non-footwear product's one-size "_" cell is a
  // real cell, and a one-size product with no size run counts as "_".
  const allCategories = countsAllCategories(hub);
  const sizeKeys = useMemo(() => {
    const fromCells = Object.keys(cells).filter((k) => isCountableCellKey(k, product, allCategories));
    const fromSizes = realSizes(product).map(stockSizeKey);
    const keys = [...new Set([...fromCells, ...fromSizes])];
    if (!keys.length && allCategories && isOneSizeCountable(product)) keys.push(stockSizeKey(null));
    return keys;
  }, [cells, product, allCategories]);
  // The scanned size's cell key; a product with ONE countable size takes that
  // one whatever its barcode row spells (no size, "One Size", "OS"…).
  const scannedRaw = panel.size ? stockSizeKey(String(panel.size)) : null;
  const scannedKey = scannedRaw && sizeKeys.includes(scannedRaw) ? scannedRaw : (sizeKeys.length === 1 ? sizeKeys[0] : scannedRaw);
  const [sizeKey, setSizeKey] = useState(scannedKey && sizeKeys.includes(scannedKey) ? scannedKey : null);
  const [actual, setActual] = useState(panel.tally && scannedKey && sizeKeys.includes(scannedKey) ? String(panel.tally) : "");
  // Each further scan of this product+size raises the count by one (HubCleanup
  // handleCode). It lands in the count box for the scanned size only.
  useEffect(() => {
    if (panel.tally && scannedKey && sizeKey === scannedKey) setActual(String(panel.tally));
  }, [panel.tally, sizeKey]); // eslint-disable-line react-hooks/exhaustive-deps
  const unitWord = productIsFootwear(product) ? "pairs" : "units";

  // A display can change size MID-COUNT (one sells, another goes out). The
  // slots half of the off-shelf picture is re-read one-shot when this panel
  // opens, so the count reads the slot's CURRENT state — no floor re-walk.
  const [freshSlots, setFreshSlots] = useState(null);
  useEffect(() => {
    let cancelled = false;
    loadDisplaySlots()
      .then((s) => { if (!cancelled) setFreshSlots(s); })
      .catch(() => { /* the entry-time snapshot still answers */ });
    return () => { cancelled = true; };
  }, [product.id]);

  const sources = useMemo(() => {
    if (!offSources) return null;
    return freshSlots ? { ...offSources, slots: freshSlots } : offSources;
  }, [offSources, freshSlots]);

  const expected = sizeKey ? qtyOf(cells[sizeKey]) : 0;
  const rawRecord = sizeKey ? counted[cellKey(product.id, sizeKey)] : null;
  // A record staled by a shipment release is NOT a count any more — the shelf
  // gained units this counter never saw. The panel reopens the cell and says
  // what changed and when (owner spec 2026-08-12, the shelve-then-count race).
  const staleRecord = rawRecord && rawRecord.staleAt ? rawRecord : null;
  const record = recordIsCurrent(rawRecord) ? rawRecord : null;

  const labelOf = (s) => labelFor(s, registry);
  const off = sizeKey && sources
    ? offShelfForCell({ hub, productId: product.id, sizeKey, sources, labelOf })
    : { total: 0, parts: [] };
  const offNote = off.parts.map((p) => `${p.qty} ${p.label}`).join(" · ") || null;
  const shelfRaw = expectedOnShelf(expected, off);
  const shelfExpected = Math.max(0, shelfRaw);
  const hasUnverifiable = off.parts.some((p) => !p.verified);

  const marks = {};
  for (const k of sizeKeys) {
    const r = counted[cellKey(product.id, k)];
    if (recordIsCurrent(r)) marks[sizeLabelOf(k)] = "✓";
    else if (r && r.staleAt) marks[sizeLabelOf(k)] = "↻";     // changed since counting
  }

  const labels = sizeKeys.map(sizeLabelOf);
  const keyByLabel = Object.fromEntries(sizeKeys.map((k) => [sizeLabelOf(k), k]));

  const record_ = ({ actualCount }) => onRecord({
    product, sizeKey, expected, actual: actualCount,
    offShelf: off.total, offShelfNote: offNote,
  });/*@end useCountPanelEngine*/
  return {
    product, cells, allCategories, sizeKeys, scannedRaw, scannedKey, sizeKey, setSizeKey, actual, setActual, unitWord, freshSlots, setFreshSlots,
    sources, expected, rawRecord, staleRecord, record, labelOf, off, offNote, shelfRaw, shelfExpected, hasUnverifiable, marks, labels, keyByLabel,
    record_,
  };
}
