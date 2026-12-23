// P17-policy: the Engine Policy card's logic, shared with the GUARDED src/components/stock/EnginePolicyCard.jsx the
// second way Junid allowed (23 Dec 2026, 22:53). Its state, the census read, and every setCategoryPolicy call
// (save, preview, groups, rows, revert, central-fed, policy follow) are locked inside EnginePolicyAuthed and a few
// unexported helpers, so they are copied here WORD FOR WORD between the @copy markers.
// src/next/hosts/P17-policy.copy.test.js proves the old file still holds exactly these lines. Only the lines outside
// the markers are new: imports, the function's name, the list of what it hands back, and the host around it.
// NOT ONE NUMBER, DEFAULT, LIMIT, CHECK OR FORMULA IS DECIDED HERE. The window.confirm questions are the old ones,
// asked the same way, because they sit inside the copied handlers.
//
// GATE, as today: EnginePolicyCard's default export runs no hook for a refused viewer. So does EnginePolicyHost:
// enginePolicyVisibleForViewer is asked before the copied hook is ever mounted.
import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { httpsCallable } from "firebase/functions";
import { functions } from "../../firebase";
import {
  editorRows, draftFromEntry, seedLocation,
  onTargetChanged, policyFromDraft, validateDraft, previewKey, canSave, changedFields,
  nextScanAt, lastChange,
  isPerSizeRow, fillAllSizes, seedArmedLocation, bySizeRank, sizeLabel,
  perSizeMode, setEverySize,
  mainListEntries, previewFromArmModel, armedInTruth, catalogueOutsideTheList, draftForOwnRun,
} from "../../components/stock/enginePolicyCore";
import { FOOTWEAR_OWN_NUMBERS_KEYS } from "../../utils/footwearLine.js";
import { serverNowMs } from "../../utils/serverTime";
import { writableRow, shapeOfRow } from "../../components/stock/targetOverride";
import { enginePolicyVisibleForViewer } from "../../config/enginePolicy";
import { isSuperAdmin as isSuperAdminEmail, superAdminName } from "../../config/superAdmins";
import { nameOf } from "../../components/stock/sectionRouting";
import { effectiveCategoryKey } from "../../utils/productTaxonomy.js";
import { isDeactivated } from "../../utils/deactivation.js";
import { createHost } from "../engine";
import { viewerOf } from "../packages/P17-policy.js";
import { writeSwitch } from "../writes";

/** THE ONE WRITE SWITCH (S145-ANSWERS.txt 1). One key per write job. A job goes into PASSED only with a named,
 *  passed same-writes test AND its review; until then its button is off with "Not tested yet" beside it. */
export const JOBS = {
  save: "policy-save",              // Save policy (setCategoryPolicy, or setGroup for a group)
  group: "policy-group",            // Arm / turn off a group, add or take out a member (setGroup)
  revert: "policy-revert",          // Revert in Change History (category, group, product targets, central-fed, division)
  division: "policy-division",      // setConcreteDivision (reached only through a revert today)
  follow: "policy-follow",          // Make X follow Y / Stop following (setPolicyFollow)
  centralFed: "policy-clothing",    // Central-fed clothing Save / Switch off (setCentralFed)
  rows: "policy-rows-save",            // Save N rows in Old Rows (setProductTargets rows)
};
const PASSED = {};
export const mayWrite = writeSwitch(PASSED);

// May this category be given numbers of its own although it is footwear?
/*@copy components/stock/EnginePolicyCard.jsx:82-82 (guarded: word for word, proven by src/next/hosts/P17-policy.copy.test.js)*/
const ownNumbers = (c) => !!c && !c.isGroup && (c.ownNumbersAllowed === true || FOOTWEAR_OWN_NUMBERS_KEYS.includes(c.key));
/*@end components/stock/EnginePolicyCard.jsx:82-82*/

/*@copy components/stock/EnginePolicyCard.jsx:99-103 (guarded: word for word, proven by src/next/hosts/P17-policy.copy.test.js)*/
const CALLABLE_TIMEOUT_MS = 300000;
const setCategoryPolicyFn = () => httpsCallable(functions, "setCategoryPolicy", { timeout: CALLABLE_TIMEOUT_MS });

const LOC_LABELS = { hub2: "Hub 2", hub1: "Hub 1", hub3: "Hub 3", central: "Central", "marathon-pe": "Marathon PE", "marathon-pine": "Marathon Pine", trophy: "Trophy" };
const locLabel = (l) => LOC_LABELS[l] || nameOf(l);   // any other location is named by the network registry
/*@end components/stock/EnginePolicyCard.jsx:99-103*/

/*@copy components/stock/EnginePolicyCard.jsx:144-150 (guarded: word for word, proven by src/next/hosts/P17-policy.copy.test.js)*/
const SA_OFFSET_MS = 2 * 60 * 60 * 1000;
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const fmtWhen = (ms) => {
  if (!Number.isFinite(ms)) return "";
  const d = new Date(ms + SA_OFFSET_MS);
  return `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]} at ${String(d.getUTCHours()).padStart(2, "0")}:${String(d.getUTCMinutes()).padStart(2, "0")}`;
};
/*@end components/stock/EnginePolicyCard.jsx:144-150*/

// EnginePolicyAuthed({ viewer, products, onExit }), up to the line before its drawing (EnginePolicyCard.jsx:884).
// eslint-disable-next-line no-unused-vars
export function useEnginePolicy({ viewer, products, onExit }) {
/*@copy components/stock/EnginePolicyCard.jsx:229-882 (guarded: word for word, proven by src/next/hosts/P17-policy.copy.test.js)*/
  const [census, setCensus] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [openKey, setOpenKey] = useState("");     // the category (or group) on the detail screen
  const [parentKey, setParentKey] = useState(""); // the group a member was opened FROM, so Back returns to it
  const [draft, setDraft] = useState({});
  const [preview, setPreview] = useState(null);   // { key, model, before, changes }
  const [busy, setBusy] = useState("");
  const [note, setNote] = useState(null);         // { kind, text }
  const [panel, setPanel] = useState("");         // "" | "rows" | "history"
  // ── THE TABS ───────────────────────────────────────────────────────────────
  // "categories" is what this card has always been. "seating" is the same
  // policy question asked per PRODUCT instead of per category — which shop
  // carries this line — so it belongs here rather than on a surface of its own.
  // The tab renders inside EnginePolicyAuthed, which only ever mounts for a
  // verified viewer, and it re-checks that condition for itself below:
  // three independent gates, exactly as the card's other contents have.
  const [tab, setTab] = useState("categories");
  const [rows, setRows] = useState(null);         // the explicit-row list, when opened
  const [rowsMeta, setRowsMeta] = useState(null); // { total, truncated, limit, loc, locations, byLocation }
  const [rowDraft, setRowDraft] = useState({});
  // After a MEMBER is saved the list reloads and the member is folded back
  // into its group — so the screen returns to the GROUP, not to a list the
  // member is not on. The key is held here and honoured when the fresh census
  // arrives. (Adversarial review, PR #405.)
  const reopenAfterLoad = useRef("");

  // The timer is held and cleared, rather than fired and forgotten: a second
  // message inside the window used to inherit the first one's timer, and an
  // unmount left a pending setNote to run against a dead tree.
  const flashTimer = useRef(null);
  const flash = useCallback((kind, text) => {
    if (flashTimer.current) clearTimeout(flashTimer.current);
    setNote({ kind, text });
    flashTimer.current = setTimeout(() => { flashTimer.current = null; setNote(null); }, 9000);
  }, []);
  useEffect(() => () => { if (flashTimer.current) clearTimeout(flashTimer.current); }, []);

  // ONE call, on mount, for the whole list. The counts are derived from
  // /products and /stock server-side; a browser that read those would download
  // the catalogue onto a phone on a shop network.
  const load = useCallback(async (refresh = false) => {
    setLoading(true); setError("");
    try {
      const res = await setCategoryPolicyFn()(refresh ? { action: "census", refresh: true } : { action: "census" });
      setCensus(res.data);
    } catch (e) {
      setError(e?.message || String(e));
    } finally {
      setLoading(false);
    }
  }, []);
  useEffect(() => { load(); }, [load]);

  // THE MAIN LIST: categories and groups sorted in together, a group's members
  // folded into the group's entry. See mainListEntries.
  const categories = useMemo(() => mainListEntries(census), [census]);
  // Find-by-name over the list (label or key). A match on a member keeps its
  // group row above it, so the row still reads as "part of Footwear".
  const [find, setFind] = useState("");
  const shownCategories = useMemo(() => {
    const q = find.trim().toLowerCase();
    if (!q) return categories;
    const hit = (c) => String(c.label || "").toLowerCase().includes(q) || String(c.key || "").toLowerCase().includes(q);
    const keep = new Set(categories.filter(hit).map((c) => c.key));
    for (const c of categories) if (keep.has(c.key) && c.underGroup) keep.add(c.underGroup);
    return categories.filter((c) => keep.has(c.key));
  }, [categories, find]);
  // What the catalogue holds that no row above speaks for (enginePolicyCore.
  // catalogueOutsideTheList) — from the product list the app already has.
  const outside = useMemo(
    () => (census ? catalogueOutsideTheList({ products, census, categoryKeyOf: effectiveCategoryKey, isDeactivated }) : null),
    [products, census],
  );
  // EVERY entry, members included — the detail screen can open a member from
  // inside its group even though the main list does not show it.
  const allEntries = useMemo(() => [...(census?.categories || []), ...(census?.groupEntries || [])], [census]);

  const open = allEntries.find((c) => c.key === openKey) || null;
  const parent = parentKey ? allEntries.find((c) => c.key === parentKey) || null : null;
  const destinations = census?.destinations || [];
  const errors = useMemo(() => validateDraft(draft), [draft]);
  // DERIVED, not read back from what was saved last time — see perSizeMode.
  const perSize = perSizeMode(open);
  const keyNow = useMemo(() => previewKey(openKey, draft, { perSize }), [openKey, draft, perSize]);
  // Kids Shoes' own numbers are carried-only at every location, whatever edit
  // reshaped a draft row (the server refuses anything else) — set once, here,
  // where the draft becomes the policy that is previewed and saved.
  const proposed = useMemo(() => {
    const p = policyFromDraft(draft, { perSize });
    if (!p || !ownNumbers(open)) return p;
    return Object.fromEntries(Object.entries(p).map(([loc, e]) => [loc, loc !== "perSize" && e && typeof e === "object" ? { ...e, carriedOnly: true } : e]));
  }, [draft, perSize, open]);
  const banner = useMemo(() => changedFields(open?.entry || null, proposed, { perSize }), [open, proposed, perSize]);
  const saveable = canSave({ preview, previewKeyNow: keyNow, errors, busy: !!busy });
  const scan = nextScanAt(serverNowMs());
  const stamp = lastChange(census?.history);

  useEffect(() => {
    const key = reopenAfterLoad.current;
    if (!key || !census) return;
    reopenAfterLoad.current = "";
    const entry = (census.groupEntries || []).find((c) => c.key === key) || (census.categories || []).find((c) => c.key === key);
    if (entry) openCategory(entry);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [census]);

  const openCategory = (c, from = null) => {
    setOpenKey(c.key);
    setParentKey(from ? from.key : "");
    setPreview(null);
    setPanel("");
    setRows(null);
    // A GROUPED category's editor opens on the GROUP'S numbers, because those
    // are the numbers in force. Saving them writes an entry of its own, which
    // takes the category out of the group — said in one line on its screen.
    // A GROUP opens on its own policy.
    const start = draftFromEntry({ entry: c.effectiveEntry || c.entry, carriage: c.carriage, destinations });
    // KIDS SHOES (Junid, 22 Nov 2026) has its own size run and may have its
    // own numbers: with none saved yet, its editor is the Footwear policy laid
    // out on the KIDS sizes — blank where nobody has chosen a number.
    setDraft(ownNumbers(c) && !c.entry ? draftForOwnRun(start, c.sizeRun) : start);
  };
  // Back from a member returns to its group; Back from anything else to the list.
  const closeCategory = () => {
    if (parent) { openCategory(parent); return; }
    closeAll();
  };
  const closeAll = () => { setOpenKey(""); setParentKey(""); setDraft({}); setPreview(null); setPanel(""); setRows(null); };

  const setField = (loc, field, value, sizeKey = null) => {
    setPreview(null);   // belt to the previewKey's braces: any edit invalidates
    setDraft((d) => {
      const row = d[loc];
      if (sizeKey) {
        const sizes = { ...(row?.sizes || {}) };
        const sr = sizes[sizeKey] || { target: "", minQty: "", reorderPoint: "" };
        sizes[sizeKey] = field === "target" ? onTargetChanged(sr, value) : { ...sr, [field]: value };
        return { ...d, [loc]: { sizes } };
      }
      const base = row && !isPerSizeRow(row) ? row : seedLocation(null);
      return { ...d, [loc]: field === "target" ? onTargetChanged(base, value) : { ...base, [field]: value } };
    });
  };

  // "Same for every size" — a typing aid. It writes each size individually
  // into the draft, and the save writes each one as its own stored entry. See
  // fillAllSizes: nothing anywhere stores "they are all 4".
  const quickFill = (loc, sizeRun) => {
    setPreview(null);
    setDraft((d) => {
      const sizes = d[loc]?.sizes || {};
      // The first size that has a number is the template. If none has one, the
      // button is not offered.
      const from = Object.keys(sizes).sort(bySizeRank).map((k) => sizes[k]).find((r) => String(r?.target ?? "").trim() !== "");
      if (!from) return d;
      // THE UNION THE PANEL RENDERS, not the derived run alone: a stored size
      // can fall outside the current run once the run shrinks, and filling
      // from the run alone discarded it. (CodeRabbit, PR #401.)
      const union = [...new Set([...(sizeRun || []), ...Object.keys(sizes)])].sort(bySizeRank);
      return { ...d, [loc]: fillAllSizes(union, from) };
    });
  };

  // The apply-to-all input. One number into every size field at once — the
  // typing aid the per-size grid needed: six sizes at one number was six
  // entries, which is how a flat run gets typed wrong.
  const setAllSizes = (loc, value, sizeRun) => {
    setPreview(null);
    setDraft((d) => ({ ...d, [loc]: setEverySize(d[loc], value, sizeRun) }));
  };

  // ── ARMING A LOCATION SEATS NOTHING (2026-09-09) ────────────────────────────
  // A POLICY SAYS HOW MANY TO KEEP, NEVER WHERE TO KEEP. A newly armed leg is
  // therefore seeded "Carried only" — it reaches only products this location
  // already holds a stock cell for (a zero cell counts; a sold-out product
  // stays armed). The server enforces it whatever this screen sends, in
  // applyCategoryPolicy's gateNewLegsToSeated, so a script cannot arm wide
  // either; seeding it here is what makes the chip on screen tell the truth
  // from the first render instead of after a save.
  //
  // The owner can still turn the scope off with the chip before saving — this
  // is a default, not a lock. What is gone is arming a category at a shop
  // WITHOUT DECIDING, which is what put every slide in the catalogue on both
  // hubs' queues on 2026-09-08.
  //
  // An ALREADY ARMED leg is untouched by any of this: it does not pass through
  // here, and the server gates new legs only.
  const armStore = (loc, carries) => {
    if (!carries) {
      // A DISARMED GROUP's numbers reach nothing until the group is armed, so
      // the warning says that instead of promising demand that will not come.
      const dormant = open?.isGroup && !open.armed;
      const ok = window.confirm(
        `${locLabel(loc)} does not stock ${open?.label} today.\n\n` +
        (dormant
          ? `These numbers do nothing while the group is not armed. Once it is armed, the engine will ask ` +
            `for the products ${locLabel(loc)} already stocks in its ${(open.memberCategoryKeys || []).length} categories — and ${locLabel(loc)} stocks none of them today, so it will ask for nothing until stock arrives there.\n\n`
          : `${locLabel(loc)} holds no stock cell for anything in this category, and arming it does not create one. ` +
            `The engine will ask for nothing here until stock arrives — arming sets how many to keep, not where to keep it.\n\n`) +
        `Arm it anyway?`);
      if (!ok) return;
    }
    setPreview(null);
    // A SIZED CATEGORY ARMS SIZE BY SIZE. The gate used to be the STORED
    // perSize flag, so a category that had never been armed per-size could only
    // ever be given one number — which, for a sized category, arms nothing at
    // all. The run is the condition now: it comes from live data, and where
    // there is none (a one-size category) the single field is still correct.
    setDraft((d) => ({ ...d,
      [loc]: seedArmedLocation({ sizeRun: open?.sizeRun || [],
        target: open?.effectiveEntry?.[loc]?.target ?? null }) }));
  };

  const dropStore = (loc) => {
    setPreview(null);
    setDraft((d) => { const n = { ...d }; delete n[loc]; return n; });
  };

  // Switch one leg between "one number for the whole shop" and "a number per
  // size". Only offered where the category is per-size AND has a derived run —
  // a run that cannot be derived is a STOP, not a guessed list.
  const switchShape = (loc, toPerSize, sizeRun) => {
    setPreview(null);
    setDraft((d) => {
      const row = d[loc];
      if (toPerSize) {
        const seed = row && !isPerSizeRow(row) ? row : { target: "", minQty: "", reorderPoint: "" };
        return { ...d, [loc]: fillAllSizes(sizeRun, seed) };
      }
      const sizes = row?.sizes || {};
      const first = Object.keys(sizes).sort(bySizeRank).map((k) => sizes[k])
        .find((r) => String(r?.target ?? "").trim() !== "") || { target: "", minQty: "", reorderPoint: "" };
      return { ...d, [loc]: { ...first } };
    });
  };

  // ── MEMBERSHIP AND ARMING — THE TWO THINGS THE GROUP SCREEN COULD NOT DO ──
  //
  // A group existed and could be given numbers, but nothing on this card could
  // change who is in it or turn it on: both had to be done by a script against
  // live config. That is why the shipped "Sneakers" group still excludes soccer
  // boots (whose run is the same 3-13) and still includes kids-shoes (whose run
  // is 26-33 and shares not one size with the rest — arming it alongside the
  // adults would silently arm nothing).
  //
  // Both go through setGroup, which validates membership, refuses a category
  // that already belongs to another group, and refuses to arm a group with no
  // numbers. This screen sends the live group with ONE field changed and the
  // live group as the expectation, so a change made underneath is refused.
  const saveGroup = async (next, { confirm: ask, done }) => {
    if (busy || !open?.isGroup) return;
    if (ask && !(typeof window !== "undefined" && window.confirm && window.confirm(ask))) return;
    setBusy("group");
    try {
      await setCategoryPolicyFn()({ action: "setGroup", groupKey: open.groupKey, group: next, expectedBefore: open.group ?? null });
      flash("ok", done);
      reopenAfterLoad.current = open.key;
      await load(true);
    } catch (e) {
      reopenAfterLoad.current = "";
      flash("bad", e?.message || String(e));
    } finally { setBusy(""); }
  };

  const addMember = (key) => {
    const members = [...(open?.memberCategoryKeys || []), key];
    const label = allEntries.find((c) => c.key === key)?.label || key;
    saveGroup({ ...(open.group || {}), memberCategoryKeys: members }, {
      confirm: `Add ${label} to ${open.label}?\n\n`
        + `It follows the group's numbers from the next scan${open.armed ? "" : " — once the group is armed"}. `
        + `A category with its OWN numbers keeps them and ignores the group.`,
      done: `${label} joined ${open.label}.`,
    });
  };

  const removeMember = (key) => {
    const members = (open?.memberCategoryKeys || []).filter((k) => k !== key);
    const label = allEntries.find((c) => c.key === key)?.label || key;
    if (!members.length) { flash("bad", "A group must keep at least one category — delete the group instead."); return; }
    saveGroup({ ...(open.group || {}), memberCategoryKeys: members }, {
      confirm: `Take ${label} out of ${open.label}?\n\n`
        + `It stops following the group's numbers${open.armed ? " at the next scan" : ""}, and can be given its own.`,
      done: `${label} left ${open.label}.`,
    });
  };

  // ARMING IS THE DANGEROUS HALF and is confirmed with the number that decides
  // whether it is a good idea: how many refills the next scan would ask for.
  // The preview panel already has it; this repeats it in the confirm, because
  // the confirm is the last thing read before it happens.
  const toggleArmed = () => {
    const next = !open.armed;
    // THE PREVIEW ONLY COUNTS WHILE IT IS ABOUT THE NUMBERS ON SCREEN. It is
    // stamped with the draft key it was computed from, and arming sends the
    // LIVE group with only `armed` changed — so a preview of an edited, unsaved
    // draft would put a refill count in the confirm that the write does not
    // produce. The confirm is the last thing read before a group starts asking
    // for stock across thousands of products; a number in it that describes
    // something else is worse than no number. (CodeRabbit, PR #497.)
    const req = preview && preview.key === keyNow ? preview.model?.totalRequests : undefined;
    saveGroup({ ...(open.group || {}), armed: next }, {
      confirm: next
        ? `Arm ${open.label}?\n\nThe engine starts keeping every product in its `
          + `${(open.memberCategoryKeys || []).length} categories to these numbers at `
          + `${(open.armedEffective || []).map(locLabel).join(", ") || "the locations named"}.`
          + (Number.isFinite(req) ? `\n\nThe next scan would ask for at most ${req} refills.` : "")
        : `Turn ${open.label} off?\n\nIts categories fall back to their own numbers, or to the engine's rules.`,
      done: next ? `${open.label} armed. The next scan (${scan.label}) uses these numbers.` : `${open.label} is off.`,
    });
  };

  // The group object a save or preview sends: the live group with ONLY its
  // policy replaced. label, members and armed go back exactly as they came —
  // this screen edits numbers; arming is a separate deliberate act and is not
  // offered here.
  const groupFor = (g, policy) => ({ ...(g.group || {}), policy: policy === null ? null : policy });

  const runPreview = async () => {
    if (busy || Object.keys(errors).length) return;
    setBusy("preview");
    const forKey = keyNow;
    try {
      if (open?.isGroup) {
        // A group previews through setGroup's dry run, which models every
        // member as if the group were armed and writes nothing.
        const res = await setCategoryPolicyFn()({ action: "setGroup", groupKey: open.groupKey, group: groupFor(open, proposed), dryRun: true });
        setPreview({ key: forKey, model: previewFromArmModel(res.data.armModel, { armed: open.armed }), before: null, changes: banner });
      } else {
        const res = await setCategoryPolicyFn()({ categoryKey: openKey, policy: proposed, dryRun: true });
        // The preview is stamped with the key of the values it was computed FROM.
        // If the owner edited a field while it was in flight, this preview is
        // about numbers that are no longer on screen and must not enable Save.
        setPreview({ key: forKey, model: res.data.preview.after, before: res.data.preview.before, changes: res.data.changes });
      }
    } catch (e) {
      flash("bad", e?.message || String(e));
    } finally {
      setBusy("");
    }
  };

  const save = async () => {
    if (!saveable) return;
    // A footwear category's numbers live on the footwear policy. The server
    // refuses an own entry while that policy is armed; saying so here, before
    // a round trip, is the honest version of the same answer.
    // A null `proposed` (every location dropped) DELETES a stray own entry —
    // always allowed, it is how a copy is removed. (CodeRabbit, PR #646.)
    // (Kids Shoes is the one footwear category with numbers of its own.)
    if (open && !open.isGroup && open.footwearMember && !ownNumbers(open) && proposed !== null && census?.groups?.["footwear-all"]?.armed === true) {
      flash("bad", `Footwear is set once, on ${parent?.label || open.groupLabel || "Footwear"} — change the numbers there.`);
      return;
    }
    // A MEMBER that has no entry of its own gets one here — and leaves its
    // group's governance for good, even if the numbers typed are the group's
    // own. That is a bigger change than the numbers look, so it is confirmed.
    if (open && !open.isGroup && open.memberOfGroup && !open.entry && typeof window !== "undefined" && window.confirm) {
      const ok = window.confirm(
        `${open.label} will get its own numbers and stop following ${parent?.label || open.groupLabel || "its group"}.\n\nContinue?`);
      if (!ok) return;
    }
    const backTo = parent ? parent.key : "";
    setBusy("save");
    try {
      const res = open?.isGroup
        // A GROUP saves through setGroup: the live group with only its policy
        // replaced, and the live group as the expectation — armed stays what
        // it was.
        ? await setCategoryPolicyFn()({ action: "setGroup", groupKey: open.groupKey, group: groupFor(open, proposed), expectedBefore: open.group ?? null })
        : await setCategoryPolicyFn()({
          categoryKey: openKey,
          policy: proposed,
          // The exact entry this editor was opened on. The server refuses the
          // write if live no longer matches it, so a change somebody else made
          // while this was open is never silently discarded. A GROUPED category
          // has no entry of its own, so the expectation is null — which is true,
          // and which the server checks.
          expectedBefore: open?.entry ?? null,
        });
      if (res.data.noChange) flash("ok", "Nothing to save — these are the numbers already live.");
      else if (open?.isGroup && !open.armed) flash("ok", "Saved. The group is not armed, so the next scan asks for nothing from it.");
      else flash("ok", `Saved. The next scan (${scan.label}) uses these numbers.`);
      closeAll();
      reopenAfterLoad.current = backTo;
      await load(true);
    } catch (e) {
      // A reload that failed after a successful write must not leave the
      // reopen armed for some later, unrelated refresh. (Delta review, #405.)
      reopenAfterLoad.current = "";
      flash("bad", e?.message || String(e));
      if (/changed while/i.test(e?.message || "")) await load(true);
    } finally {
      setBusy("");
    }
  };

  const revertTargets = async (h) => {
    // ── THE EXPECTATION IS THE ENTRY'S OWN AFTER-STATE ──────────────────────
    // Not the live row. Sampling live would accept exactly the write this check
    // exists to refuse: entry moves M from 5 to 9, a LATER edit moves it to 7,
    // and reverting the older entry would send expected 7, be accepted, and put
    // back 5 — silently discarding the later edit. "Put this entry back" is
    // only honest while the row still holds what that entry left, so that is
    // what the server is asked to find. An entry with no after-state (none
    // exist — it has been recorded since this shipped) is REFUSED rather than
    // reverted on a guess. (CodeRabbit, PR #497.)
    const after = Array.isArray(h.after) ? h.after : null;
    if (!after) {
      flash("bad", "That entry does not record what it left behind, so it cannot be put back safely.");
      return;
    }
    const afterBySize = Object.fromEntries(after.map((a) => [a?.sizeKey, a]));
    const rows = [], remove = [], expected = {};
    const stuck = [];
    for (const b of (h.before || [])) {
      const k = b?.sizeKey;
      if (typeof k !== "string" || !k) continue;
      const a = afterBySize[k];
      if (!a) {
        flash("bad", `That entry does not record what it left on ${sizeLabel(k)}, so it cannot be put back safely.`);
        return;
      }
      // `absent: true` is the flag for "this write left no row"; RTDB deletes a
      // key written null, so it could not have been recorded as one.
      // shapeOfRow, the SAME normalisation the server's shapeOf uses and the
      // editor's expectation uses — one function, so a drift check can never
      // fire on a difference that is only in how the two sides read a value.
      expected[k] = a.absent === true || !a.row ? null : shapeOfRow(a.row);
      if (!b.row || typeof b.row !== "object") { remove.push(k); continue; }
      // A captured row the live rule would refuse is reported, never repaired:
      // coercing a string target to a number nobody wrote, or to 0, would
      // switch a shop off in the name of an undo.
      if (!writableRow(b.row)) { stuck.push(k); continue; }
      const row = { sizeKey: k, target: b.row.target, minQty: b.row.minQty };
      if (typeof b.row.reorderPoint === "number" && b.row.reorderPoint < b.row.target) row.reorderPoint = b.row.reorderPoint;
      rows.push(row);
    }
    for (const k of stuck) delete expected[k];
    if (!rows.length && !remove.length) { flash("bad", "There is nothing in that entry to put back."); return; }
    const ok = window.confirm(
      `Put ${h.productName || h.pid} back to how it was at ${locLabel(h.loc)} on ${fmtWhen(h.at)}?\n\n`
      + `${rows.length + remove.length} ${rows.length + remove.length === 1 ? "size" : "sizes"}.`
      + (stuck.length ? `\n\n${stuck.length} cannot be put back — the record is a shape the rule refuses.` : ""));
    if (!ok) return;
    setBusy("revert");
    try {
      // allowRemoveForeign, and the drift check is what makes it safe rather
      // than a loophole: every size the revert touches is expected to still
      // hold what THIS entry left, so a row somebody else has since replaced
      // fails the check before the flag is ever consulted. Without it a revert
      // would break on a row a script had merely re-stamped with the same
      // numbers under a different source.
      await setCategoryPolicyFn()({ action: "setProductTargets", loc: h.loc, pid: h.pid,
        rows, remove, expected, allowRemoveForeign: true });
      flash("ok", `${h.productName || h.pid} put back to how it was on ${fmtWhen(h.at)}.`);
      await load(true);
    } catch (e) {
      flash("bad", e?.message || String(e));
    } finally { setBusy(""); }
  };

  const revert = async (h) => {
    if (busy) return;
    if (h.kind === "rows") {
      flash("bad", "Row edits are not reverted from here — the entry records exactly what they were.");
      return;
    }
    // ── A PRODUCT OVERRIDE REVERTS THROUGH THE SAME ACTION THAT MADE IT ──────
    // The entry holds every row it replaced, in full, including the fact that
    // there was no row (`row: null`). Putting it back is therefore the same
    // complete-set write in the other direction: rows that existed go back as
    // they were, rows that did not are removed.
    //
    // THE EXPECTATION IS READ LIVE, not taken from the entry. An entry from six
    // weeks ago says what the numbers WERE, not what they are, and reverting
    // onto somebody's later change without noticing is the one outcome a
    // history with a revert button must never produce.
    if (h.kind === "targets") return revertTargets(h);
    if (h.kind === "centralFed") return revertCentralFed(h);
    if (h.kind === "concreteDivision") return saveConcreteDivision(h.before ?? null, h.after ?? null);
    // The link reverts through the action that made it: back to what it was
    // (off, when the entry switched it on), expecting what it became.
    if (h.kind === "policyFollow") return savePolicyFollow(h.location, h.before ?? null, h.after ?? null);
    const what = h.kind === "group" ? h.groupKey : h.categoryKey;
    const ok = window.confirm(
      `Put ${what} back to how it was before this change?\n\n` +
      (h.kind === "group"
        ? `label ${h.after?.label ?? "—"} -> ${h.before?.label ?? "—"}, armed ${String(h.after?.armed ?? "—")} -> ${String(h.before?.armed ?? "—")}`
        : (h.changes || []).map((c) => `  ${c.loc || ""} ${c.field}: ${c.to ?? "not set"} -> ${c.from ?? "not set"}`).join("\n")));
    if (!ok) return;
    setBusy("revert");
    try {
      if (h.kind === "group") {
        // The group's previous state, whole, with the state it became as the
        // expectation — same drift discipline as a category revert. A revert
        // that would re-ARM a group goes through the same cap gate as any
        // other arming write; the server refuses it over the cap.
        // `revertOf` names the entry being undone: the server lets a genuine
        // revert put back a state its footwear rule would otherwise refuse
        // (a footwear category's own numbers), and the scan then flags it as
        // drift. It checks the entry itself — the id is not a password.
        await setCategoryPolicyFn()({ action: "setGroup", groupKey: h.groupKey, group: h.before ?? null, expectedBefore: h.after ?? null, revertOf: h.id });
      } else {
        await setCategoryPolicyFn()({ categoryKey: h.categoryKey, policy: h.before ?? null, expectedBefore: h.after ?? null, revertOf: h.id });
      }
      flash("ok", `${what} put back to how it was on ${fmtWhen(h.at)}.`);
      closeAll();
      await load(true);
    } catch (e) {
      flash("bad", e?.message || String(e));
    } finally {
      setBusy("");
    }
  };

  // ── CENTRAL-FED CLOTHING (centralFed.js) — Concrete keeps its clothing in
  // the shop, N of every size, straight from Central. One number per store,
  // through the same callable, history and revert as every write here.
  const saveConcreteDivision = async (policy, expectedBefore) => {
    setBusy(true);
    try {
      await setCategoryPolicyFn()({ action: "setConcreteDivision", policy, expectedBefore });
      await load(true);
    } catch (e) {
      setError(e?.message || String(e));
    }
    setBusy(false);
  };
  // ── PINE FOLLOWS TROPHY (policyFollow.js) — the link, on or off. Through the
  // same callable, history and Revert as every write here.
  const savePolicyFollow = async (location, follows, expectedBefore) => {
    if (busy) return;
    const ok = window.confirm(follows
      ? `Make ${locLabel(location)} follow ${locLabel(follows)}?\n\nEvery product ${locLabel(location)} already carries will keep what ${locLabel(follows)}'s policy says, from the next scan. No product is added to ${locLabel(location)} and where its stock comes from does not change.`
      : `Stop ${locLabel(location)} following ${locLabel(expectedBefore)}?\n\n${locLabel(location)} goes back to its own numbers from the next scan.`);
    if (!ok) return;
    setBusy("policyFollow");
    try {
      await setCategoryPolicyFn()({ action: "setPolicyFollow", location, follows, expectedBefore });
      flash("ok", follows ? `${locLabel(location)} follows ${locLabel(follows)}.` : `${locLabel(location)} no longer follows ${locLabel(expectedBefore)}.`);
      await load(true);
    } catch (e) {
      flash("bad", e?.message || String(e));
    } finally { setBusy(""); }
  };
  const saveCentralFed = async (location, perSize) => {
    setBusy("centralFed");
    try {
      const before = census?.centralFedClothing?.[location] ?? null;
      await setCategoryPolicyFn()({ action: "setCentralFed", location, perSize, expectedBefore: before });
      flash("ok", perSize === null ? `${location}: clothing no longer kept in the shop from Central.` : `${location}: clothing kept in the shop, ${perSize} per size, from Central.`);
      await load(true);
    } catch (e) {
      flash("bad", e?.message || String(e));
    } finally {
      setBusy("");
    }
  };
  const revertCentralFed = async (h) => {
    if (!window.confirm(`Put ${h.location} back to ${h.before ?? "off"} per size (it is ${h.after ?? "off"})?`)) return;
    setBusy("revert");
    try {
      await setCategoryPolicyFn()({ action: "setCentralFed", location: h.location, perSize: h.before ?? null, expectedBefore: h.after ?? null });
      flash("ok", `${h.location} put back to how it was on ${fmtWhen(h.at)}.`);
      await load(true);
    } catch (e) {
      flash("bad", e?.message || String(e));
    } finally {
      setBusy("");
    }
  };

  // ── THE EXPLICIT-ROW LIST ─────────────────────────────────────────────────
  // Opened from the "N old rows" chip. These rows are the source of truth for
  // the products that carry them; this reads them and lets them be edited in
  // place. NOTHING HERE DELETES ONE — the server refuses it, and there is no
  // control for it either.
  const openRows = async (key, loc = null) => {
    // NARROWING THROWS THE DRAFT AWAY, so it asks first. (Delta review, #401.)
    if (Object.keys(rowDraft).length) {
      const n = Object.keys(rowDraft).length;
      const ok = window.confirm(
        `You have ${n} unsaved ${n === 1 ? "row" : "rows"}.\n\nChanging which rows are shown discards ${n === 1 ? "it" : "them"}. Continue?`);
      if (!ok) return;
    }
    setPanel("rows"); setRows(null); setRowDraft({});
    setBusy("rows");
    try {
      // A GROUP's rows are every member's rows — the server sums them the same
      // way the chip did.
      const who = open?.isGroup ? { groupKey: open.groupKey } : { categoryKey: key };
      const res = await setCategoryPolicyFn()(loc ? { action: "rows", ...who, loc } : { action: "rows", ...who });
      setRows(res.data.rows || []);
      // The server caps the list. Held separately from `rows` so the panel can
      // say "showing N of M" honestly rather than silently rendering a prefix.
      setRowsMeta({ total: res.data.total, matching: res.data.matching ?? res.data.total,
        truncated: !!res.data.truncated, narrowingHelps: !!res.data.narrowingHelps, limit: res.data.limit,
        loc: res.data.loc || null, locations: res.data.locations || [], byLocation: res.data.byLocation || {} });
    } catch (e) {
      flash("bad", e?.message || String(e));
      setPanel("");
    } finally {
      setBusy("");
    }
  };

  const saveRows = async () => {
    const edits = Object.entries(rowDraft).map(([id, r]) => {
      const [loc, pid, sizeKey] = id.split("::");
      // `expected` is REQUIRED by the server — it is what this list was
      // rendered from, and it is how a change somebody else made while the list
      // was open gets refused instead of silently reverted. A row that is not
      // in `rows` cannot have been edited here, so it is dropped rather than
      // sent without one.
      const src = (rows || []).find((x) => `${x.loc}::${x.pid}::${x.sizeKey}` === id);
      if (!src) return null;
      const n = (v) => { const t = String(v ?? "").trim(); return /^\d+$/.test(t) ? Number(t) : null; };
      return {
        loc, pid, sizeKey, target: n(r.target), minQty: n(r.minQty), reorderPoint: n(r.reorderPoint),
        expected: { target: src.target, minQty: src.minQty, reorderPoint: src.reorderPoint },
      };
    }).filter(Boolean);
    if (!edits.length) return;
    setBusy("rows-save");
    try {
      const res = await setCategoryPolicyFn()(open?.isGroup
        ? { action: "setRows", groupKey: open.groupKey, rows: edits }
        : { action: "setRows", categoryKey: openKey, rows: edits });
      flash("ok", res.data.noChange ? "Nothing to save — those are the numbers already on the rows."
        : `${res.data.rowCount} ${res.data.rowCount === 1 ? "row" : "rows"} updated.`);
      setRowDraft({});
      await openRows(openKey, rowsMeta?.loc || null);
      await load(true);
    } catch (e) {
      flash("bad", e?.message || String(e));
    } finally {
      setBusy("");
    }
  };

  // ── RENDER ────────────────────────────────────────────────────────────────
  // Counted over EVERY category, members included — a member with its own
  // armed entry is governed even though the list folds it into its group.
  // (Architecture review, PR #405.)
  // A category may join a group only if it is not already in one — the server
  // refuses an overlap, and offering it here would be offering a refusal.
  const groupable = (census?.categories || []).filter((c) => !c.memberOfGroup)
    .map((c) => ({ key: c.key, label: c.label, products: c.products, sizeRun: c.sizeRun || [] }));
  const allCats = census?.categories || [];
  // Governed IN TRUTH: a category whose every size is unnamed at every armed
  // per-size location keeps nothing anywhere, and is not counted.
  const governed = allCats.filter((c) => armedInTruth(c).real.length).length;
  const oldRows = (census?.categories || []).reduce((n, c) => n + (c.ownRowCells || 0), 0);
/*@end components/stock/EnginePolicyCard.jsx:229-882*/
  // Every handler that writes is handed back behind THE ONE WRITE SWITCH (src/next/writes.js): it does nothing
  // until its job is in PASSED. The copied handlers above are not touched; only what leaves this hook is wrapped.
  // census, rows and the preview (dryRun: true) only read, as today, and stay open.
  const guard = (job, fn) => (...a) => { if (!mayWrite(job)) return undefined; return fn(...a); };
  return {
    census, setCensus, loading, setLoading, error, setError, openKey, setOpenKey, parentKey, setParentKey, draft, setDraft, preview, setPreview,
    busy, setBusy, note, setNote, panel, setPanel, tab, setTab, rows, setRows, rowsMeta, setRowsMeta, rowDraft, setRowDraft, reopenAfterLoad,
    flashTimer, flash, load, categories, find, setFind, shownCategories, outside, allEntries, open, parent, destinations, errors, perSize, keyNow,
    proposed, banner, saveable, scan, stamp, openCategory, closeCategory, closeAll, setField, quickFill, setAllSizes, armStore, dropStore,
    switchShape, groupFor, runPreview, openRows, groupable, allCats, governed, oldRows,
    save: guard(JOBS.save, save),
    saveGroup: guard(JOBS.group, saveGroup), addMember: guard(JOBS.group, addMember), removeMember: guard(JOBS.group, removeMember), toggleArmed: guard(JOBS.group, toggleArmed),
    revert: guard(JOBS.revert, revert), revertTargets: guard(JOBS.revert, revertTargets), revertCentralFed: guard(JOBS.revert, revertCentralFed),
    saveConcreteDivision: guard(JOBS.division, saveConcreteDivision),
    savePolicyFollow: guard(JOBS.follow, savePolicyFollow),
    saveCentralFed: guard(JOBS.centralFed, saveCentralFed),
    saveRows: guard(JOBS.rows, saveRows),
  };
}

/*@copy components/stock/EnginePolicyCard.jsx:1038-1042 (guarded: word for word, proven by src/next/hosts/P17-policy.copy.test.js)*/
const rowSeed = (rows, id) => {
  const r = (rows || []).find((x) => `${x.loc}::${x.pid}::${x.sizeKey}` === id) || {};
  return { target: r.target == null ? "" : String(r.target), minQty: r.minQty == null ? "" : String(r.minQty),
    reorderPoint: r.reorderPoint == null ? "" : String(r.reorderPoint) };
};
/*@end components/stock/EnginePolicyCard.jsx:1038-1042*/

/*@copy components/stock/EnginePolicyCard.jsx:1074-1116 (guarded: word for word, proven by src/next/hosts/P17-policy.copy.test.js)*/
function categoryChips(c) {
  const out = [];
  // ── THE CHIP READS THE CATEGORY'S RUN, NOT WHAT WAS SAVED LAST TIME ───────
  // It used to read the STORED perSize flag, so Soccer Jerseys — 189 products,
  // every one of them S to XXXL — wore a "one size" chip because nobody had
  // armed it per-size yet. The chip is the first thing read on the screen, and
  // it was telling the owner the opposite of the truth about the category he
  // had come to arm. Same root cause as the defect this branch exists for, one
  // control along: the stored flag describes the last policy, not the category.
  // (Owner screenshot, 2026-08-28.)
  out.push({ tone: "gray", text: perSizeMode(c) ? "per size" : "one size" });
  // A GROUP is one entry with a small count of what it holds. Its armed state
  // is the group's flag: a disarmed group with numbers in it is "not armed",
  // never "armed at N" — the numbers are not in the engine's resolution.
  if (c.isGroup) {
    const n = (c.memberCategoryKeys || []).length;
    out.push({ tone: "blue", text: `${n} ${n === 1 ? "category" : "categories"}` });
    if (c.armed === true && (c.armedEffective || []).length) out.push({ tone: "green", text: `armed at ${c.armedEffective.length}` });
    else out.push({ tone: "gray", text: "not armed" });
  } else {
    if (c.policySource === "group") out.push({ tone: "blue", text: `in ${c.groupLabel || c.groupKey}` });
    else if (c.memberOfGroup && !c.entry) out.push({ tone: "blue", text: "in its group" });
    // ARMED IN TRUTH (enginePolicyCore.armedInTruth): a per-size location that
    // names none of this category's sizes keeps nothing of it, so it is not
    // counted as armed — Kids Shoes under a Footwear policy that speaks for
    // 3–13 read "armed at 3" while Hub 1 and Hub 2 kept no kids shoe at all.
    const truth = armedInTruth(c);
    if (truth.real.length) out.push({ tone: "green", text: `armed at ${truth.real.length}` });
    else out.push({ tone: "gray", text: "no policy" });
    if (truth.hollow.length) out.push({ tone: "amber", text: `no numbers for its sizes at ${truth.hollow.map(locLabel).join(" · ")}` });
    if (truth.partial.length) out.push({ tone: "amber", text: `some sizes without numbers at ${truth.partial.map(locLabel).join(" · ")}` });
  }
  // "N old rows" — the explicit /stock_targets rows the engine reads first. A
  // LINK that opens them for editing; never a count of something to clear.
  if (c.ownRowCells > 0) out.push({ tone: "amber", text: `${c.ownRowCells} old ${c.ownRowCells === 1 ? "row" : "rows"}`, rows: true });
  // ONE FOOTWEAR POLICY: any way footwear has stopped being one policy — a
  // category with its own numbers, a missing member, Hub 1 ≠ Hub 2. Computed
  // server-side by the same check the scan writes to Health.
  if ((c.footwearDrift || []).length) out.push({ tone: "red", text: "drift" });
  if (c.refused) out.push({ tone: "red", text: "no policy by decision" });
  if (c.rowOnly) out.push({ tone: "gray", text: "not in the taxonomy" });
  return out;
}
/*@end components/stock/EnginePolicyCard.jsx:1074-1116*/

/*@copy components/stock/EnginePolicyCard.jsx:1337-1337 (guarded: word for word, proven by src/next/hosts/P17-policy.copy.test.js)*/
const carriedCount = (c) => Object.values(c.carriage || {}).filter((v) => v?.carries).length;
/*@end components/stock/EnginePolicyCard.jsx:1337-1337*/

/*@copy components/stock/EnginePolicyCard.jsx:1413-1420 (guarded: word for word, proven by src/next/hosts/P17-policy.copy.test.js)*/
function headlineNumber(entry) {
  if (!entry || typeof entry !== "object") return "—";
  if (entry.sizes && typeof entry.sizes === "object") {
    const n = Object.keys(entry.sizes).length;
    return `${n} ${n === 1 ? "size" : "sizes"}`;
  }
  return typeof entry.target === "number" ? String(entry.target) : "—";
}
/*@end components/stock/EnginePolicyCard.jsx:1413-1420*/

/*@copy components/stock/EnginePolicyCard.jsx:1806-1817 (guarded: word for word, proven by src/next/hosts/P17-policy.copy.test.js)*/
function whoLabel(by) {
  if (by === null || by === undefined || by === "") return "";
  // A non-string `by` should not silently vanish: the server writes a string
  // today, but a label that disappears is how a change ends up looking
  // authorless. Coerce, then apply the same rules. (CodeRabbit, PR #469.)
  const s = typeof by === "string" ? by : String(by);
  if (!s || s === "[object Object]") return "";
  // Two super admins now: name which one, so the history still says who.
  if (isSuperAdminEmail(s)) return superAdminName(s);
  const at = s.indexOf("@");
  return at > 0 ? s.slice(0, at) : s;
}
/*@end components/stock/EnginePolicyCard.jsx:1806-1817*/

/*@copy components/stock/EnginePolicyCard.jsx:1901-1901 (guarded: word for word, proven by src/next/hosts/P17-policy.copy.test.js)*/
const SHORT_LOC = { "marathon-pine": "Pine", concrete: "Concrete" };
/*@end components/stock/EnginePolicyCard.jsx:1901-1901*/

export { ownNumbers, locLabel, fmtWhen, rowSeed, categoryChips, carriedCount, headlineNumber, whoLabel, SHORT_LOC };

// ── The host: one engine for the list and every category screen above it (BUILDING.md, step 5) ──
const engine = createHost(({ app, onExit, onHeld }) => {
  const v = useEnginePolicy({ viewer: viewerOf(app), products: app.products, onExit });
  // A save, a preview or a revert on its way: kept while another tab is in front, so its answer lands.
  const held = !!v.busy;
  useEffect(() => { onHeld?.(held); }, [held, onHeld]);
  return v;
});
/** Mounted for stock.settings.engine and its category screens. A refused viewer mounts nothing (Gate 2b). */
export function EnginePolicyHost(props) {
  if (!enginePolicyVisibleForViewer(viewerOf(props.app))) return null;
  return <engine.Host {...props} />;
}
export const useEnginePolicyHost = engine.use;
