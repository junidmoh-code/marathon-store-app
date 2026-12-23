// ─── ENGINE POLICY ────────────────────────────────────────────────────────────
// What each category keeps at every location, and when the engine asks for
// more. The owner-facing face of /config/refillEngine/categoryPolicy and
// /config/refillEngine/policyGroups.
//
// ── THE STANDING RULE FOR THIS SCREEN: NO PARAGRAPH ANYWHERE ─────────────────
// Numbers, labels, chips and controls. One short line at most per control, and
// only where a number alone would be ambiguous. Every explanation that used to
// live on the screen lives in this file's comments instead. The tests pin it:
// no rendered text node on the list, the detail, the preview or the rows
// panel is longer than one line's worth.
//
// ── WHAT THE SCREEN IS ───────────────────────────────────────────────────────
//   LIST      one row per category — and ONE row per GROUP, sorted in with the
//             rest, its members folded inside it (mainListEntries). A photo,
//             the counts, a chip row, the armed state.
//   DETAIL    the same screen for a category and a group: header (photo, name,
//             chips, headline numbers) → for a group, its member list → a 2×2
//             stat block, label and number only → ONE BORDERED BOX PER
//             LOCATION, each with its own Keep / Minimum / Ask at header row
//             directly above its inputs → the unsaved-changes list → the
//             next-scan preview → Save and History.
//
// ── THE FOUR THINGS THIS SCREEN IS TRYING TO PREVENT ─────────────────────────
//
//   1. ARMING A STORE THAT DOES NOT CARRY THE CATEGORY. A mapped product is
//      managed at a mapped location UNCONDITIONALLY — refill-engine.cjs
//      managedPids has no carriage gate, deliberately — so arming an uncarried
//      store invents demand for EVERY product in the category at a shop that
//      has never stocked one. "Arm this store" is its own button with its own
//      confirmation; a carried-but-unarmed one gets "Stock here".
//
//   2. SAVING WITHOUT KNOWING WHAT THE NEXT SCAN WILL DO. Save stays disabled
//      until a preview has run against the values currently on screen, and any
//      edit invalidates it — including an edit to one size inside a run.
//
//   3. NOT KNOWING WHOSE NUMBERS THESE ARE. A category is governed by its own
//      entry or by a GROUP. A group's members are reached from inside the
//      group; a member's own numbers beat the group's, and that is said in one
//      line above the member list and one line on the member's own screen.
//
//   4. TREATING A HAND-MADE ROW AS A PROBLEM. 7,693 explicit /stock_targets
//      rows on 1,650 products (2026-08-22) are the SOURCE OF TRUTH for the
//      products that carry them. The "N old rows" chip OPENS THEM FOR EDITING.
//      Nothing on this screen deletes one, and the tests assert no button says
//      clear, remove or delete.
//
// ── ACCESS ───────────────────────────────────────────────────────────────────
// The owner, OR an account carrying the `engine_policy` permission (2026-08-27),
// through FOUR independent gates: the home tile does not render (App.jsx), the
// route refuses to mount this component (App.jsx), this component refuses on its
// own (the `Refused` branch below), and setCategoryPolicy re-checks server-side —
// itself twice, in the onCall wrapper and again inside the write module, which
// reads the permission flag for itself rather than being told the answer.
//
// The check is the Auth email OR /users/{uid}/permFlags/engine_policy === true —
// the SAME scalar the server reads, so a client answer and a server answer
// cannot drift. Not the permissions array, not a role, not a stockRole. See
// src/config/enginePolicy.js.
//
// THE COMPONENT IS SPLIT so the default export holds ZERO hooks — a refused
// viewer must open no subscription and start no fetch.
//
// NONE OF THAT IS A SECURITY BOUNDARY YET. /config/refillEngine is writable by
// any stockRole 'admin' account (four live). The console rule printed by
// scripts/print-engine-policy-rule.mjs narrows them to one; it is not live.

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { httpsCallable } from "firebase/functions";
import { functions } from "../../firebase";
import { FONT, BG, BORDER, GLASS, RADIUS, GRAY, GREEN, RED, AMBER, BLUE_L, bGreen, bGray, bGhost, bRed, input, tabOn, tabOff } from "./ui";
import { T, TYPE, sg } from "../../theme/tokens";
import {
  COLUMN_LABELS, FIELD_ORDER, editorRows, draftFromEntry, seedLocation,
  onTargetChanged, policyFromDraft, validateDraft, previewKey, canSave, changedFields,
  nextScanAt, previewVerdict, firstSentence, lastChange, defaultMinQty,
  isPerSizeRow, fillAllSizes, seedPerSizeLocation, seedArmedLocation, bySizeRank, sizeLabel,
  perSizeMode, setEverySize,
  mainListEntries, previewFromArmModel, policyGaps, armedInTruth, catalogueOutsideTheList, draftForOwnRun,
} from "./enginePolicyCore";
import { FOOTWEAR_OWN_NUMBERS_KEYS } from "../../utils/footwearLine.js";
// May this category be given numbers of its own although it is footwear?
const ownNumbers = (c) => !!c && !c.isGroup && (c.ownNumbersAllowed === true || FOOTWEAR_OWN_NUMBERS_KEYS.includes(c.key));
import { serverNowMs } from "../../utils/serverTime";
import SeatingTab from "./SeatingTab";
import ArmingTab from "./ArmingTab";
import { writableRow, shapeOfRow } from "./targetOverride";
import { enginePolicyVisibleForViewer } from "../../config/enginePolicy";
import { isSuperAdmin as isSuperAdminEmail, superAdminName } from "../../config/superAdmins";
import { nameOf } from "./sectionRouting";
import { locationOf } from "../../utils/networkRegistry";
import { currentNetwork } from "../../utils/networkStore";
import { effectiveCategoryKey } from "../../utils/productTaxonomy.js";
import { isDeactivated } from "../../utils/deactivation.js";

// 300s to match the function's own timeoutSeconds. The Firebase JS SDK defaults
// httpsCallable to 70,000ms; the census, the row list and the group model can
// run longer, and a save whose response was never received looks like a save
// that did not happen. (CodeRabbit, PR #401.)
const CALLABLE_TIMEOUT_MS = 300000;
const setCategoryPolicyFn = () => httpsCallable(functions, "setCategoryPolicy", { timeout: CALLABLE_TIMEOUT_MS });

const LOC_LABELS = { hub2: "Hub 2", hub1: "Hub 1", hub3: "Hub 3", central: "Central", "marathon-pe": "Marathon PE", "marathon-pine": "Marathon Pine", trophy: "Trophy" };
const locLabel = (l) => LOC_LABELS[l] || nameOf(l);   // any other location is named by the network registry
// A hub and a shop are different kinds of place; the glyph is the only thing
// left to say so with once the line is one line. Two glyphs, not seven.
const locIcon = (l) => (/^hub|^central/.test(l) || locationOf(currentNetwork(), l)?.type === "hub" ? "🏬" : "🏪");

// ── CATEGORY IMAGERY ─────────────────────────────────────────────────────────
// A studio photograph per category, generated once (scripts/generate-
// category-images.mjs) and cached on the taxonomy entry as `imageUrl`. A group
// borrows its biggest member's. EMOJI IS THE FALLBACK: a category with no image
// yet, or one whose image fails to load, gets its glyph. Nothing is generated
// at render time.
const ICONS = {
  "caps-beanies": "🧢", "fitted-caps": "🧢", visors: "🧢", perfumes: "🌸", bags: "👜", belts: "🎗️",
  "t-shirts": "👕", hoodies: "🧥", jackets: "🧥", pants: "👖", shorts: "🩳", sneakers: "👟",
  slides: "🩴", "soccer-boots": "⚽", "soccer-jerseys": "👕", tracksuits: "🎽", "ladies-tracksuits": "🎽",
  watches: "⌚", sunglasses: "🕶️", "chains-bracelets": "📿", underwear: "🩲", dresses: "👗",
  suits: "🤵", shirts: "👔", "golf-t-shirts": "👕", "baseball-shirts": "👕", "basketball-vests": "🎽",
  gloves: "🧤", "designer-shoes": "👞", boots: "🥾", "cargo-pants": "👖", "kids-shoes": "👟",
  loafers: "👞", "running-shoes": "👟", jeans: "👖", sweaters: "🧥", packaging: "📦",
};
const iconFor = (k) => ICONS[k] || (String(k || "").startsWith("group:") ? "👟" : "📦");

function CategoryImage({ category, size = 44 }) {
  const [failed, setFailed] = useState(false);
  const url = category?.imageUrl;
  const box = {
    width: size, height: size, borderRadius: Math.round(size * 0.22), flex: `0 0 ${size}px`,
    display: "flex", alignItems: "center", justifyContent: "center", overflow: "hidden",
    background: "rgba(255,255,255,.05)", border: BORDER, fontSize: Math.round(size * 0.5),
  };
  if (!url || failed) return <div style={box} aria-hidden="true">{iconFor(category?.key)}</div>;
  return (
    <div style={box}>
      <img src={url} alt="" loading="lazy" onError={() => setFailed(true)}
        style={{ width: "100%", height: "100%", objectFit: "cover", display: "block" }} />
    </div>
  );
}

// "22 Aug at 12:24" — the stamp's exact wording. Africa/Johannesburg is UTC+2
// year-round, so the offset is a constant.
const SA_OFFSET_MS = 2 * 60 * 60 * 1000;
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const fmtWhen = (ms) => {
  if (!Number.isFinite(ms)) return "";
  const d = new Date(ms + SA_OFFSET_MS);
  return `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]} at ${String(d.getUTCHours()).padStart(2, "0")}:${String(d.getUTCMinutes()).padStart(2, "0")}`;
};

// ── THE ONLY CSS IN THIS FILE, AND WHY IT IS CSS ─────────────────────────────
// Everything else is an inline style, matching the rest of the Stock section.
// These are MEDIA QUERIES and grid tracks an inline style cannot express:
//
//   .ep-stats  the stat block is never more than two columns at phone width
//   .ep-box    ONE BORDERED BOX PER LOCATION, visually separated from the next
//   .ep-cols   the Keep / Minimum / Ask at header row — THE SAME three tracks
//              as .ep-nums, so each label sits over its own input
//   .ep-size   a size row: the size label in a narrow track, the three numbers
//              in the rest — and the header row above uses the same track so
//              the labels stay over the inputs in a run too
//   .ep-loc    the rows panel's row (product | numbers)
const CSS = `
.ep-stats { display:grid; grid-template-columns:repeat(2,minmax(0,1fr)); gap:8px; }
@media (min-width:720px){ .ep-stats { grid-template-columns:repeat(4,minmax(0,1fr)); } }

.ep-box { border:1px solid rgba(255,255,255,.14); border-radius:22px; padding:12px; margin-bottom:12px;
          background:rgba(8,10,15,.78); display:flex; flex-direction:column; gap:8px; }
.ep-box-head { display:flex; align-items:center; gap:8px; min-width:0; flex-wrap:wrap; }
.ep-loc-name { display:flex; align-items:center; gap:8px; min-width:0; flex:1 1 auto; }
.ep-loc-name > span { overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
.ep-box-actions { display:flex; gap:6px; flex-wrap:wrap; margin-left:auto; }

.ep-cols { display:grid; grid-template-columns:repeat(3,minmax(0,1fr)); gap:8px; }
.ep-nums { display:grid; grid-template-columns:repeat(3,minmax(0,1fr)); gap:8px; }
@media (min-width:560px){
  .ep-cols, .ep-nums { grid-template-columns:repeat(3,96px); }
}
.ep-size { display:grid; grid-template-columns:minmax(0,54px) 1fr; gap:8px; align-items:center; }
.ep-size + .ep-size { border-top:1px solid rgba(160,175,200,.16); padding-top:8px; }
.ep-nums, .ep-size { font-variant-numeric:tabular-nums; }
.ep-err { color:#FF8078; font-size:.78rem; line-height:1.4; }

.ep-loc { display:grid; grid-template-columns:minmax(0,1fr); gap:6px 10px; align-items:center;
          padding:12px 0; border-top:1px solid rgba(160,175,200,.16); }
@media (min-width:560px){ .ep-loc { grid-template-columns:minmax(0,1fr) 300px; } .ep-loc .ep-nums { justify-content:end; } }
.ep-num-head { display:grid; grid-template-columns:minmax(0,1fr); gap:6px 10px; }
@media (min-width:560px){ .ep-num-head { grid-template-columns:minmax(0,1fr) 300px; } }

.ep-cat { display:flex; align-items:center; gap:12px; width:100%; text-align:left;
          background:transparent; border:none; color:inherit; font:inherit; padding:0; cursor:pointer; min-width:0; }
.ep-chips { display:flex; flex-wrap:wrap; gap:6px; }
`;

// ═════════════════════════════════════════════════════════════════════════════
// GATE 2b — THE COMPONENT'S OWN CHECK, AND WHY IT HOLDS NO HOOKS
// ═════════════════════════════════════════════════════════════════════════════
// This is the whole default export. It has no useState, no useEffect and opens
// nothing, so a viewer who is refused causes not one read, not one callable
// invocation, and no listener. An early `return` placed after the hooks would
// still have run them, and a hook cannot be moved below a conditional return
// without changing the hook count between renders. The route mount in App.jsx
// checks the same condition independently. Deleting either one must fail
// tests — see scripts/mutation-proof-engine-policy.mjs (M-TILE, M-ROUTE,
// M-COMPONENT).
export default function EnginePolicyCard({ viewer, products, onExit }) {
  if (!enginePolicyVisibleForViewer(viewer)) return <Refused onExit={onExit} />;
  return <EnginePolicyAuthed viewer={viewer} products={products} onExit={onExit} />;
}

function Refused({ onExit }) {
  return (
    <div style={{ minHeight: "100vh", background: "transparent", fontFamily: FONT, color: "#fff", padding: "2rem 1rem" }}>
      <div style={{ ...GLASS, ...sg.card, backdropFilter: "none", WebkitBackdropFilter: "none", maxWidth: 420, margin: "12vh auto", padding: "1.5rem" }}>
        <div style={{ fontSize: "1.05rem", fontWeight: 700 }}>You don't have access to Engine Policy</div>
        {/* The same voice the rest of this folder uses for a refusal — Adjust,
            In Transit and Introduce all say "ask an admin". It names no person:
            two refusals on one card must not speak differently. */}
        <div style={{ fontSize: ".82rem", color: GRAY, marginTop: 6 }}>Ask an admin if you need it.</div>
        <button onClick={onExit} style={{ ...bGhost, marginTop: "1.2rem" }}>Back</button>
      </div>
    </div>
  );
}

// ═════════════════════════════════════════════════════════════════════════════
// Everything below runs ONLY for the owner or a holder of `engine_policy`.
// ═════════════════════════════════════════════════════════════════════════════
function EnginePolicyAuthed({ viewer, products, onExit }) {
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

  return (
    <div style={{ minHeight: "100vh", background: "transparent", fontFamily: FONT, color: "#fff", padding: "1rem 1rem 4rem" }}>
      <style>{CSS}</style>
      <div style={{ maxWidth: 900, margin: "0 auto" }}>

        {note && (
          <div style={{ ...GLASS, ...sg.card, backdropFilter: "none", WebkitBackdropFilter: "none", padding: ".8rem 1rem", marginBottom: "1rem",
            border: `1px solid ${note.kind === "ok" ? "rgba(74,222,128,.45)" : "rgba(248,113,113,.45)"}`,
            color: note.kind === "ok" ? GREEN : RED, fontSize: ".9rem", lineHeight: 1.5 }}>{note.text}</div>
        )}

        {/* ── TABS ────────────────────────────────────────────────────────
            Hidden while a category detail is open: the detail IS the
            categories tab, and a tab strip over it would offer to leave an
            unsaved draft with no warning. */}
        {!open && (
          <div style={{ display: "flex", gap: 8, marginBottom: "1rem" }}>
            <button onClick={() => setTab("categories")} style={{ ...(tab === "categories" ? tabOn : tabOff), minHeight: 44, padding: "8px 16px" }}>Categories</button>
            <button onClick={() => setTab("seating")} style={{ ...(tab === "seating" ? tabOn : tabOff), minHeight: 44, padding: "8px 16px" }}>Seating</button>
            {/* ARMING — the same policy question asked of the whole catalogue at
                once: which products is each hub holding, where do the two
                answers overlap when they must not, and what is armed nowhere.
                It edits through the Seating tab's own rows, inline. */}
            <button onClick={() => setTab("arming")} style={{ ...(tab === "arming" ? tabOn : tabOff), minHeight: 44, padding: "8px 16px" }}>Arming</button>
          </div>
        )}

        {tab === "seating" && !open ? (
          // GATE 2c. EnginePolicyAuthed already only mounts for a verified
          // viewer, and App.jsx gates the tile and the route. This is a
          // fourth, independent check on the tab itself, so that deleting any
          // one of them leaves the others working — mutation-proved, not
          // asserted.
          enginePolicyVisibleForViewer(viewer) ? (
            <>
              <div style={{ display: "flex", alignItems: "flex-start", gap: 12, marginBottom: "1rem" }}>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <h1 style={{ margin: 0, ...TYPE.title2, fontSize: 22 }}>Seating</h1>
                  <div style={{ marginTop: 6, color: T.label3, fontSize: ".8rem" }}>Where a product sits</div>
                </div>
                <button onClick={onExit} style={bGhost}>Back</button>
              </div>
              <SeatingTab products={products} viewer={viewer} flash={flash} />
            </>
          ) : <Refused onExit={onExit} />
        ) : tab === "arming" && !open ? (
          // GATE 2d. The card's fourth independent check, on the Arming tab
          // itself. EnginePolicyAuthed already only mounts for a verified
          // viewer, App.jsx gates the tile and the route, and the Seating tab
          // asks for itself — this asks again, so that deleting any ONE of the
          // four leaves the other three working. Mutation-proved, not asserted.
          enginePolicyVisibleForViewer(viewer) ? (
            <>
              <div style={{ display: "flex", alignItems: "flex-start", gap: 12, marginBottom: "1rem" }}>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <h1 style={{ margin: 0, ...TYPE.title2, fontSize: 22 }}>Arming</h1>
                  <div style={{ marginTop: 6, color: T.label3, fontSize: ".8rem" }}>What each hub is holding</div>
                </div>
                <button onClick={onExit} style={bGhost}>Back</button>
              </div>
              <ArmingTab products={products} viewer={viewer} flash={flash} />
            </>
          ) : <Refused onExit={onExit} />
        ) : open ? (
          <CategoryDetail
            category={open} parent={parent} destinations={destinations} draft={draft} errors={errors}
            census={census} banner={banner} preview={preview} keyNow={keyNow} busy={busy}
            scan={scan} saveable={saveable} panel={panel} rows={rows} rowsMeta={rowsMeta} rowDraft={rowDraft}
            onField={setField} onArm={armStore} onDrop={dropStore} onQuickFill={quickFill} onSetAll={setAllSizes}
            groupable={groupable} onAddMember={addMember} onRemoveMember={removeMember} onToggleArmed={toggleArmed}
            onSwitchShape={switchShape} onPreview={runPreview} onSave={save} onBack={closeCategory}
            onPanel={setPanel} onOpenRows={(loc) => openRows(open.key, loc || null)} onRowField={(id, f, v) =>
              setRowDraft((d) => ({ ...d, [id]: { ...(d[id] || rowSeed(rows, id)), [f]: v } }))}
            onSaveRows={saveRows} onRevert={revert}
            onOpenMember={(m) => { const e = allEntries.find((c) => c.key === m.key); if (e) openCategory(e, open); }}
          />
        ) : (
          <>
            <div style={{ display: "flex", alignItems: "flex-start", gap: 12, marginBottom: "1rem" }}>
              <div style={{ flex: 1, minWidth: 0 }}>
                <h1 style={{ margin: 0, ...TYPE.title2, fontSize: 22 }}>Engine Policy</h1>
                <div style={{ marginTop: 6, color: T.label3, fontSize: ".8rem" }}>
                  {stamp ? `Last changed ${fmtWhen(stamp.at)}` : "No changes recorded yet"}
                </div>
              </div>
              <div style={{ display: "flex", gap: 8 }}>
                <button onClick={() => load(true)} disabled={loading} style={{ ...bGhost, opacity: loading ? .5 : 1 }}>
                  {loading ? "…" : "Refresh"}
                </button>
                <button onClick={onExit} style={bGhost}>Back</button>
              </div>
            </div>

            <div className="ep-stats" style={{ marginBottom: "1.2rem" }}>
              <Tile label="Governed" value={loading ? "…" : `${governed} of ${allCats.length}`} />
              <Tile label="Next scan" value={scan.label} />
              <Tile label="Refills per scan" value={census?.cap ?? "…"} />
              <Tile label="Old rows" value={loading ? "…" : oldRows} />
            </div>

            {loading && <div style={{ color: GRAY, padding: "2rem 0" }}>Reading the policy…</div>}
            {error && (
              // A failed read must not hide the list with no way back except
              // leaving the screen — on a shop network a dropped call is the
              // common case.
              <div style={{ ...GLASS, ...sg.card, backdropFilter: "none", WebkitBackdropFilter: "none", padding: "1rem", border: "1px solid rgba(248,113,113,.45)" }}>
                <div style={{ color: RED, fontSize: ".9rem" }}>Could not read the policy: {error}</div>
                <button onClick={() => load(true)} style={{ ...bGray, marginTop: ".8rem" }}>Try again</button>
              </div>
            )}

            {!loading && !error && census?.concreteDivision && (
              <ConcreteDivisionPanel policy={census.concreteDivision} keeps={census.divisionKeeps} />
            )}

            {!loading && !error && Object.keys(census?.policyFollowAllowed || {}).map((loc) => (
              <PolicyFollowPanel key={loc} location={loc} follows={census?.policyFollow?.[loc] ?? null}
                options={census.policyFollowAllowed[loc] || []} busy={busy}
                onSave={(leader) => savePolicyFollow(loc, leader, census?.policyFollowStored ? (census.policyFollowStored[loc] ?? null) : (census?.policyFollow?.[loc] ?? null))} />
            ))}

            {!loading && !error && !census?.concreteDivision && (census?.centralFedStores || []).map((loc) => (
              <CentralFedPanel key={loc} location={loc} perSize={census?.centralFedClothing?.[loc] ?? null}
                busy={busy} onSave={(n) => saveCentralFed(loc, n)} />
            ))}

            {/* FIND A CATEGORY BY NAME. Forty rows on a phone, the empty ones
                last: typing three letters is how a new category is found. */}
            {!loading && !error && (
              <input type="search" value={find} onChange={(e) => setFind(e.target.value)} placeholder="Find a category…"
                aria-label="Find a category" enterKeyHint="search" autoCapitalize="none" autoCorrect="off"
                style={{ ...input, width: "100%", boxSizing: "border-box", marginBottom: 10, fontSize: 16, padding: "11px 13px" }} />
            )}

            {!loading && !error && shownCategories.map((c) => (
              <CategoryRow key={c.key} category={c}
                onOpen={() => openCategory(c, c.underGroup ? allEntries.find((e) => e.key === c.underGroup) || null : null)} />
            ))}
            {!loading && !error && find.trim() && !shownCategories.length && (
              <div style={{ ...GLASS, ...sg.card, backdropFilter: "none", WebkitBackdropFilter: "none", padding: "1rem", color: GRAY, fontSize: ".85rem" }}>
                No category called “{find.trim()}”. A new category is added in Admin → Categories; it then appears here as “no policy”.
              </div>
            )}

            {!loading && !error && !find.trim() && <OutsideTheList outside={outside} />}

            {!loading && !error && <History entries={census?.history} onRevert={revert} busy={busy} />}
          </>
        )}
      </div>
    </div>
  );
}

const rowSeed = (rows, id) => {
  const r = (rows || []).find((x) => `${x.loc}::${x.pid}::${x.sizeKey}` === id) || {};
  return { target: r.target == null ? "" : String(r.target), minQty: r.minQty == null ? "" : String(r.minQty),
    reorderPoint: r.reorderPoint == null ? "" : String(r.reorderPoint) };
};

// A stat card: label and number. Nothing under it.
function Tile({ label, value }) {
  return (
    <div style={{ ...GLASS, ...sg.card, backdropFilter: "none", WebkitBackdropFilter: "none", padding: "12px 14px", minWidth: 0, borderRadius: 14 }}>
      <div style={{ ...sg.groupLabel, fontSize: 11 }}>{label}</div>
      <div style={{ ...TYPE.title1, fontVariantNumeric: "tabular-nums", marginTop: 4 }}>{value}</div>
    </div>
  );
}

// ── CHIPS ────────────────────────────────────────────────────────────────────
// The whole state of a category in one line of small pills.
function Chip({ tone = "gray", children, onClick, title }) {
  const tones = {
    gray:  { bg: "rgba(140,155,180,.12)", bd: "rgba(160,175,200,.16)", fg: "#D3D8E2" },
    green: { bg: "rgba(74,222,128,.12)",  bd: "rgba(74,222,128,.4)",   fg: GREEN },
    amber: { bg: "rgba(251,191,36,.1)",   bd: "rgba(251,191,36,.35)",  fg: AMBER },
    blue:  { bg: "rgba(211,216,226,.1)",  bd: "rgba(211,216,226,.35)", fg: "#D3D8E2" },
    red:   { bg: "rgba(248,113,113,.1)",  bd: "rgba(248,113,113,.35)", fg: RED },
  }[tone];
  const style = {
    display: "inline-block", background: tones.bg, border: `1px solid ${tones.bd}`, color: tones.fg,
    borderRadius: 999, padding: "3px 9px", fontSize: ".7rem", fontWeight: 700, whiteSpace: "nowrap",
    fontFamily: FONT, lineHeight: 1.5,
  };
  if (!onClick) return <span style={style} title={title}>{children}</span>;
  return <button type="button" title={title} onClick={(e) => { e.stopPropagation(); onClick(); }}
    style={{ ...style, cursor: "pointer", textDecoration: "underline", textUnderlineOffset: 2 }}>{children}</button>;
}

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

// ── SIZES WITH NO NUMBER (enginePolicyCore.policyGaps) ───────────────────────
// Said in one plain sentence per location, on the category's own screen. It
// arms nothing and suggests no number: it names the sizes and where to set
// them, and the owner sets them.
function SizeGaps({ category: c, whose }) {
  const gaps = policyGaps(c);
  const locs = Object.keys(gaps);
  // Only a SIZED category has a size list to add to (a one-size category's
  // stray S/M cells are old rows, a different matter with its own chip).
  const extra = (c.sizeRun || []).length ? (c.sizeRunExtra || []) : [];
  if (!locs.length && !extra.length) return null;
  return (
    <div data-size-gaps style={{ marginBottom: ".9rem", padding: ".7rem .9rem", borderRadius: RADIUS,
      background: "rgba(251,191,36,.07)", border: "1px solid rgba(251,191,36,.35)" }}>
      {locs.length > 0 && <div style={{ color: AMBER, fontWeight: 700, fontSize: ".85rem", marginBottom: 4 }}>Sizes with no number</div>}
      {locs.map((loc) => (
        <div key={loc} style={{ color: "#fde68a", fontSize: ".8rem", lineHeight: 1.5 }}>
          {locLabel(loc)}: {gaps[loc].all ? "none of its sizes has a number" : "no number"} for {gaps[loc].missing.map(sizeLabel).join(", ")} — this policy keeps {gaps[loc].all ? "nothing of this category" : "none of those sizes"} there until {whose ? `they are set on ${whose}` : "they are set below"}. (A product with its own target row is still kept by that row.)
        </div>
      ))}
      {extra.length > 0 && (
        <div style={{ color: "#fde68a", fontSize: ".8rem", lineHeight: 1.5, marginTop: locs.length ? 6 : 0 }}>
          Products here also come in {extra.map(sizeLabel).join(", ")}, which {extra.length === 1 ? "is" : "are"} not in this category's size list — add {extra.length === 1 ? "it" : "them"} to the size list in Admin → Categories and {extra.length === 1 ? "it" : "they"} can be given a number too.
        </div>
      )}
    </div>
  );
}

// ── WHAT THE CATALOGUE HOLDS THAT NO ROW SPEAKS FOR ──────────────────────────
// Products with no category at all, and any category key that is not on the
// list. Read-only: this card arms categories, and these have none to arm. It
// says how many, what they are, and where a category is given.
function OutsideTheList({ outside }) {
  if (!outside || (!outside.noCategory && !outside.unlisted.length)) return null;
  return (
    <div data-outside-list style={{ ...GLASS, ...sg.card, backdropFilter: "none", WebkitBackdropFilter: "none", marginBottom: 8, padding: ".8rem .9rem", border: "1px solid rgba(251,191,36,.3)" }}>
      {outside.noCategory > 0 && (
        <>
          <div style={{ fontWeight: 700, fontSize: "1rem" }}>No category</div>
          <div style={{ color: GRAY, fontSize: ".78rem", marginTop: 2 }}>
            {outside.noCategory} {outside.noCategory === 1 ? "product has" : "products have"} no category, so no policy on this card can reach {outside.noCategory === 1 ? "it" : "them"}.
            Give {outside.noCategory === 1 ? "it" : "them"} a category in Admin → Categories → Assign; {outside.noCategory === 1 ? "it" : "they"} then follow{outside.noCategory === 1 ? "s" : ""} that category's row here.
          </div>
          <div className="ep-chips" style={{ marginTop: 6 }}>
            <Chip tone="gray">no policy</Chip>
            {outside.noCategoryBy.slice(0, 8).map((b) => <Chip key={b.label} tone="gray">{b.products} · {b.label}</Chip>)}
            {outside.noCategoryBy.length > 8 && <Chip tone="gray">+{outside.noCategoryBy.length - 8} more</Chip>}
          </div>
        </>
      )}
      {outside.unlisted.map((u) => (
        <div key={u.key} data-unlisted={u.key} style={{ marginTop: outside.noCategory > 0 ? 12 : 0, padding: "6px 0" }}>
          <div style={{ fontWeight: 700, fontSize: "1rem" }}>{u.key}</div>
          <div style={{ color: GRAY, fontSize: ".78rem", marginTop: 2 }}>
            {u.products} {u.products === 1 ? "product carries" : "products carry"} this category, and it is not in the category list. Add it in Admin → Categories and it appears above, ready to arm.
          </div>
          <div className="ep-chips" style={{ marginTop: 6 }}><Chip tone="gray">no policy</Chip><Chip tone="gray">not in the category list</Chip></div>
        </div>
      ))}
    </div>
  );
}

// ── THE LIST ROW ─────────────────────────────────────────────────────────────
function CategoryRow({ category: c, onOpen }) {
  return (
    <div data-category-row={c.key} data-under-group={c.underGroup || undefined}
      style={{ ...GLASS, ...sg.card, backdropFilter: "none", WebkitBackdropFilter: "none", marginBottom: 8, padding: ".8rem .9rem", ...(c.underGroup ? { marginLeft: 18, borderLeft: "2px solid rgba(232,115,10,.45)" } : null) }}>
      <button type="button" className="ep-cat" onClick={onOpen}
        aria-label={`Open ${c.label}`}>
        <CategoryImage category={c} size={44} />
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ fontWeight: 700, fontSize: "1rem", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
            {c.label}
          </div>
          <div style={{ color: GRAY, fontSize: ".78rem", marginTop: 2 }}>
            {c.products} {c.products === 1 ? "product" : "products"} · {c.units} on hand
          </div>
          <div className="ep-chips" style={{ marginTop: 6 }}>
            {categoryChips(c).map((ch, i) => <Chip key={i} tone={ch.tone}>{ch.text}</Chip>)}
          </div>
        </div>
        <div style={{ color: T.label3, fontSize: "1.2rem", flex: "0 0 auto" }} aria-hidden="true">›</div>
      </button>
    </div>
  );
}

// ═════════════════════════════════════════════════════════════════════════════
// THE DETAIL SCREEN — one screen for a category and for a group
// ═════════════════════════════════════════════════════════════════════════════
function CategoryDetail({
  category: c, parent, destinations, draft, errors, census, banner, preview, keyNow, busy, scan,
  saveable, panel, rows, rowsMeta, rowDraft, onField, onArm, onDrop, onQuickFill, onSetAll, onSwitchShape,
  groupable, onAddMember, onRemoveMember, onToggleArmed,
  onPreview, onSave, onBack, onPanel, onOpenRows, onRowField, onSaveRows, onRevert, onOpenMember,
}) {
  const armed = c.armedEffective || [];
  // The links that are on (policyFollow.js): { "marathon-pine": "trophy" }.
  const linkedTo = census?.policyFollow || null;
  const locRows = editorRows({ entry: c.effectiveEntry || c.entry, carriage: c.carriage, destinations, follows: c.follows });
  const headline = armed.length
    ? armed.map((l) => `${locLabel(l)} ${headlineNumber(c.effectiveEntry?.[l])}`).join(" · ")
    : "No policy";

  return (
    <>
      <div style={{ display: "flex", alignItems: "flex-start", gap: 12, marginBottom: "1rem" }}>
        <CategoryImage category={c} size={64} />
        <div style={{ flex: 1, minWidth: 0 }}>
          <h1 style={{ margin: 0, ...TYPE.title2 }}>{c.label}</h1>
          <div className="ep-chips" style={{ marginTop: 8 }}>
            {categoryChips(c).map((ch, i) => (
              <Chip key={i} tone={ch.tone} onClick={ch.rows ? () => onOpenRows(null) : undefined}
                title={ch.rows ? "Open these rows and edit them" : undefined}>{ch.text}</Chip>
            ))}
          </div>
          <div style={{ marginTop: 8, color: GRAY, fontSize: ".85rem" }}>{headline}</div>
        </div>
        <button onClick={onBack} style={bGhost}>{parent ? `Back to ${parent.label}` : "Back"}</button>
      </div>

      {/* A MEMBER opened from inside its group: one line, because it is the
          one thing about this screen that is not obvious from the numbers. */}
      {!c.isGroup && c.footwearMember && !ownNumbers(c) ? (
        <div style={{ color: "#F0F2F7", fontSize: ".82rem", marginBottom: ".9rem" }}>
          Footwear is set once, on {parent?.label || c.groupLabel || "Footwear"} — change the numbers there.
          {parent && (
            <button type="button" onClick={onBack} data-open-group
              style={{ ...bGray, display: "block", marginTop: 8, padding: "9px 14px", fontSize: ".85rem" }}>
              Open {parent.label} to set {c.label}'s sizes
            </button>
          )}
        </div>
      ) : !c.isGroup && c.memberOfGroup && (
        <div style={{ color: "#F0F2F7", fontSize: ".82rem", marginBottom: ".9rem" }}>
          Saving here gives {c.label} its own numbers — they beat {parent?.label || c.groupLabel || "the group"}'s.
        </div>
      )}

      {!c.isGroup && <SizeGaps category={c} whose={c.policySource === "group" ? (parent?.label || c.groupLabel || "its group") : null} />}

      {(c.footwearDrift || []).length > 0 && (
        <div role="alert" style={{ marginBottom: ".9rem", padding: ".7rem .9rem", borderRadius: RADIUS,
          background: "rgba(248,113,113,.08)", border: "1px solid rgba(248,113,113,.35)" }}>
          <div style={{ color: RED, fontWeight: 700, fontSize: ".85rem", marginBottom: 4 }}>Footwear is not one policy</div>
          {c.footwearDrift.map((d, i) => (
            <div key={i} style={{ color: "#fecaca", fontSize: ".8rem", lineHeight: 1.5 }}>{d.detail}</div>
          ))}
        </div>
      )}

      {c.isGroup && (
        <MemberList group={c} onOpen={onOpenMember} groupable={groupable} busy={busy}
          onAdd={onAddMember} onRemove={onRemoveMember} onToggleArmed={onToggleArmed} />
      )}

      <div className="ep-stats" style={{ marginBottom: "1.2rem" }}>
        <Tile label="On hand" value={c.units} />
        <Tile label="Products" value={c.products} />
        <Tile label="Locations" value={carriedCount(c)} />
        <Tile label="Old rows" value={c.ownRowCells || 0} />
      </div>

      {panel === "rows" ? (
        <RowsPanel category={c} rows={rows} meta={rowsMeta} rowDraft={rowDraft} busy={busy}
          onRowField={onRowField} onSave={onSaveRows} onClose={() => onPanel("")} onNarrow={onOpenRows} />
      ) : panel === "history" ? (
        <div>
          <button onClick={() => onPanel("")} style={{ ...bGhost, marginBottom: ".8rem" }}>Back to the policy</button>
          <History entries={(census?.history || []).filter((h) => c.isGroup
            ? (h.groupKey === c.groupKey || (c.memberCategoryKeys || []).includes(h.categoryKey))
            : (!h.categoryKey || h.categoryKey === c.key))}
            onRevert={onRevert} busy={busy} />
        </div>
      ) : (
        <>
          <LocationBoxes linkedTo={linkedTo}
            category={c} rows={locRows} draft={draft} errors={errors}
            onField={onField} onArm={onArm} onDrop={onDrop}
            onQuickFill={onQuickFill} onSetAll={onSetAll} onSwitchShape={onSwitchShape}
          />

          {banner.length > 0 && (
            <div style={{ marginTop: "1rem", padding: ".8rem 1rem", borderRadius: RADIUS,
              background: "rgba(251,191,36,.08)", border: "1px solid rgba(251,191,36,.35)" }}>
              <div style={{ color: AMBER, fontWeight: 700, fontSize: ".85rem", marginBottom: 6 }}>
                {banner.length} {banner.length === 1 ? "change" : "changes"} not yet saved
              </div>
              {banner.slice(0, 40).map((ch, i) => (
                <div key={i} style={{ fontSize: ".82rem", color: "#F0F2F7", lineHeight: 1.6 }}>
                  <b>{locLabel(ch.loc)}</b> — {ch.text || `${ch.label}: ${ch.from} -> ${ch.to}`}
                </div>
              ))}
              {banner.length > 40 && (
                <div style={{ fontSize: ".8rem", color: "#9ca3af", marginTop: 4 }}>
                  …and {banner.length - 40} more
                </div>
              )}
            </div>
          )}

          <PreviewPanel preview={preview} keyNow={keyNow} cap={census?.cap} busy={busy}
            category={c} errors={errors} onRun={onPreview} />

          <div style={{ display: "flex", flexWrap: "wrap", gap: 8, marginTop: "1rem" }}>
            <button onClick={onSave} disabled={!saveable}
              style={{ ...bGreen, ...sg.primary, minHeight: 44, opacity: saveable ? 1 : .35, cursor: saveable ? "pointer" : "default" }}>
              {busy === "save" ? "Saving…" : "Save policy"}
            </button>
            <button onClick={() => onPanel("history")} style={bGray}>Policy history</button>
          </div>
        </>
      )}
    </>
  );
}

const carriedCount = (c) => Object.values(c.carriage || {}).filter((v) => v?.carries).length;

// ── THE MEMBERS OF A GROUP ───────────────────────────────────────────────────
// Compact and tappable: any member can still be given numbers of its own, and
// the one rule that makes grouping safe is stated in ONE line above the list.
function MemberList({ group: g, onOpen, groupable = [], busy, onAdd, onRemove, onToggleArmed }) {
  const members = g.members || [];
  const [adding, setAdding] = useState(false);
  // ONLY CATEGORIES WHOSE RUN OVERLAPS THE GROUP'S ARE SUGGESTED FIRST. A group
  // is one set of numbers keyed by size; a category sharing not one size with
  // it would be armed by numbers that reach none of its cells. kids-shoes
  // (26-33) inside a 3-13 footwear group is exactly that, and it is why the
  // ones that do not overlap are listed second and marked, rather than hidden:
  // grouping them is legal, occasionally right, and never the default.
  const run = new Set(g.sizeRun || []);
  const overlaps = (c) => !run.size || (c.sizeRun || []).some((s) => run.has(s));
  const candidates = groupable.filter((c) => !(g.memberCategoryKeys || []).includes(c.key));
  const sorted = [...candidates].sort((a, b) => (overlaps(b) - overlaps(a)) || a.label.localeCompare(b.label));
  return (
    <div style={{ ...GLASS, ...sg.card, backdropFilter: "none", WebkitBackdropFilter: "none", padding: ".6rem .9rem", marginBottom: "1.2rem" }}>
      <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap", padding: "2px 0 6px" }}>
        <div style={{ color: GRAY, fontSize: ".78rem", flex: 1, minWidth: 140 }}>
          A category's own numbers beat the group's.
        </div>
        <button onClick={onToggleArmed} disabled={!!busy}
          style={{ ...(g.armed ? bGray : bGreen), background: g.armed ? T.fill2 : T.amberSoft, borderColor: g.armed ? T.separator : "rgba(251,191,36,.6)", color: g.armed ? T.label : T.amberText, minHeight: 44, padding: "8px 16px", fontSize: ".8rem", opacity: busy ? .5 : 1 }}>
          {g.armed ? "Turn off" : "Arm this group"}
        </button>
      </div>
      {members.map((m) => (
        <button key={m.key} type="button" className="ep-cat" onClick={() => onOpen(m)}
          aria-label={`Open member ${m.label}`}
          style={{ padding: "8px 0", minHeight: 44, borderTop: `1px solid ${T.separator}` }}>
          <CategoryImage category={m} size={28} />
          <div style={{ flex: 1, minWidth: 0, display: "flex", alignItems: "center", gap: 8 }}>
            <span style={{ fontWeight: 600, fontSize: ".88rem", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{m.label}</span>
            <span style={{ color: GRAY, fontSize: ".76rem", whiteSpace: "nowrap" }}>
              {m.products} {m.products === 1 ? "product" : "products"} · {m.units} on hand
            </span>
            {m.ownPolicy && <Chip tone="green">own numbers</Chip>}
          </div>
          <div style={{ color: T.label3, fontSize: "1.1rem", flex: "0 0 auto" }} aria-hidden="true">›</div>
        </button>
      ))}
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center", paddingTop: 8 }}>
        {members.map((m) => (
          <button key={`x-${m.key}`} onClick={() => onRemove(m.key)} disabled={!!busy}
            aria-label={`Remove ${m.label} from the group`}
            style={{ ...bGhost, padding: "4px 9px", fontSize: ".72rem", opacity: busy ? .5 : 1 }}>
            {m.label} ✕
          </button>
        ))}
        {!adding && sorted.length > 0 && (
          <button onClick={() => setAdding(true)} disabled={!!busy}
            style={{ ...bGhost, padding: "4px 9px", fontSize: ".72rem", opacity: busy ? .5 : 1 }}>+ Add a category</button>
        )}
      </div>
      {adding && (
        <div style={{ display: "flex", gap: 6, flexWrap: "wrap", paddingTop: 8 }}>
          {sorted.map((c) => (
            <button key={c.key} onClick={() => { setAdding(false); onAdd(c.key); }} disabled={!!busy}
              title={overlaps(c) ? undefined : "shares no size with this group's run"}
              style={{ ...(overlaps(c) ? bGray : bGhost), padding: "4px 9px", fontSize: ".72rem",
                opacity: busy ? .5 : (overlaps(c) ? 1 : .6) }}>
              {c.label} {c.products}{overlaps(c) ? "" : " · different sizes"}
            </button>
          ))}
          <button onClick={() => setAdding(false)} style={{ ...bGhost, padding: "4px 9px", fontSize: ".72rem" }}>Cancel</button>
        </div>
      )}
    </div>
  );
}

// The one number a leg is summarised by in the header. A per-size leg has no
// single number, so it says how many sizes it names rather than inventing one.
function headlineNumber(entry) {
  if (!entry || typeof entry !== "object") return "—";
  if (entry.sizes && typeof entry.sizes === "object") {
    const n = Object.keys(entry.sizes).length;
    return `${n} ${n === 1 ? "size" : "sizes"}`;
  }
  return typeof entry.target === "number" ? String(entry.target) : "—";
}

// ── THE LOCATION BOXES ───────────────────────────────────────────────────────
// ONE BORDERED BOX PER LOCATION, visually separated from the next. Inside every
// box, directly above its three inputs, a three-column header row — Keep,
// Minimum, Ask at — each aligned over its input and coloured to match that
// input's accent border. It repeats in every box; it is never collapsed into a
// legend elsewhere. Validation errors render INSIDE the box they belong to, in
// normal flow below the inputs, so they can never overlap the control below.
const COL_TONE = { target: "#D3D8E2", minQty: AMBER, reorderPoint: GREEN };

function ColumnHeads() {
  return (
    <div className="ep-cols" role="row" aria-label="Keep, Minimum, Ask at">
      {FIELD_ORDER.map((f) => (
        <div key={f} className="ep-col-head" style={{ textAlign: "center", color: COL_TONE[f], fontSize: ".68rem",
          textTransform: "uppercase", letterSpacing: ".05em", fontWeight: 700 }}>{COLUMN_LABELS[f]}</div>
      ))}
    </div>
  );
}

function NumInputs({ row, err, onChange, ariaPrefix, small = false }) {
  return (
    <div className="ep-nums">
      {FIELD_ORDER.map((f) => (
        <input key={f} inputMode="numeric" value={row?.[f] ?? ""}
          onChange={(e) => onChange(f, e.target.value)}
          placeholder={f === "reorderPoint" ? "—" : ""}
          aria-label={`${ariaPrefix} ${COLUMN_LABELS[f]}`}
          style={{ ...input, textAlign: "center", padding: small ? "7px 4px" : "9px 4px", minWidth: 0, width: "100%",
            fontSize: small ? ".85rem" : input.fontSize, minHeight: 44, fontWeight: 700, fontVariantNumeric: "tabular-nums",
            border: err ? "1px solid rgba(248,113,113,.6)" : input.border,
            borderLeft: `3px solid ${COL_TONE[f]}` }} />
      ))}
    </div>
  );
}

function LocationBoxes({ category: c, rows, draft, errors, onField, onArm, onDrop, onQuickFill, onSetAll, onSwitchShape, linkedTo = null }) {
  const sizeRun = c.sizeRun || [];
  // NOT `c.perSize && …`. The stored flag is what made this screen unable to
  // arm soccer jerseys per size at all; the category's own run is the condition
  // that means what it says. See perSizeMode in enginePolicyCore.
  const canPerSize = sizeRun.length > 0;
  const smallBtn = { padding: "8px 12px", fontSize: ".73rem" };
  return (
    <div>
      {rows.map((r) => {
        const row = draft[r.loc];
        const inDraft = !!row;
        const perSize = isPerSizeRow(row);
        return (
          <div key={r.loc} className="ep-box" data-loc={r.loc}>
            <div className="ep-box-head">
              <div className="ep-loc-name">
                <span aria-hidden="true" style={{ fontSize: "1rem" }}>{locIcon(r.loc)}</span>
                <span style={{ fontWeight: 600, fontSize: ".93rem" }}>{locLabel(r.loc)}</span>
                {/* Armed through the policy template: no numbers of its own,
                    so nothing here is saved for it and it keeps following. */}
                {!inDraft && r.follows && (
                  <span data-follows={r.follows} title={linkedTo?.[r.loc] === r.follows
                    ? `${locLabel(r.loc)} follows ${locLabel(r.follows)}: the products ${locLabel(r.loc)} carries keep ${locLabel(r.follows)}'s numbers. Change ${locLabel(r.follows)}'s and ${locLabel(r.loc)} follows.`
                    : `${locLabel(r.loc)} has no numbers of its own for this category, so it uses ${locLabel(r.follows)}'s. Change ${locLabel(r.follows)}'s and it follows. Give it numbers here only if it should differ.`}
                    style={{ fontSize: ".72rem", color: T.label3 }}>
                    follows {locLabel(r.follows)}
                  </span>
                )}
              </div>
              <div className="ep-box-actions">
                {/* Carriage scope. SINCE 30 NOV 2026 EVERY LEG IS CARRIED-ONLY
                    (Junid: a new product is never requested automatically,
                    anywhere — it goes where it is Solved; policy-resolve.cjs
                    carriedOnlyOf). The engine no longer reads the stored flag,
                    so there is nothing to toggle: the chip says what the leg
                    does. */}
                {inDraft && r.armed && (
                  <span data-scope-fixed title="These numbers reach only the products this location already stocks. A new product gets them once it is Solved here."
                    style={{ ...bGray, ...smallBtn, cursor: "default" }}>Carried only</span>
                )}
                {inDraft && !r.armed && (
                  <span title={`Arming sets how many to keep, not where to keep it. These numbers reach the ${r.productsCarried} product${r.productsCarried === 1 ? "" : "s"} ${locLabel(r.loc)} already stocks in this category — including any that have sold out — and no others.`}
                    style={{ ...bGray, ...smallBtn, cursor: "default" }}>
                    Carried only
                  </span>
                )}
                {inDraft && canPerSize && (
                  <button onClick={() => onSwitchShape(r.loc, !perSize, sizeRun)} style={{ ...bGhost, ...smallBtn }}>
                    {perSize ? "One number" : "Size by size"}
                  </button>
                )}
                {inDraft && (
                  <button onClick={() => onDrop(r.loc)} style={{ ...bGhost, ...smallBtn, color: T.redText, borderColor: "rgba(255,69,58,.35)" }}>Stop stocking here</button>
                )}
                {!inDraft && (
                  <button onClick={() => onArm(r.loc, r.carries)} style={{ ...(r.carries ? bGray : bRed), ...smallBtn }}>
                    {r.carries ? "Stock here" : "Arm this store"}
                  </button>
                )}
              </div>
            </div>

            {inDraft && !perSize && (
              <>
                <ColumnHeads />
                <NumInputs row={row} err={!!errors[r.loc]} ariaPrefix={locLabel(r.loc)}
                  onChange={(f, v) => onField(r.loc, f, v)} />
                {errors[r.loc] && <div className="ep-err">{errors[r.loc]}</div>}
              </>
            )}

            {inDraft && perSize && (
              <SizeRows loc={r.loc} row={row} sizeRun={sizeRun} partial={c.sizeRunPartial || []} extra={c.sizeRunExtra || []}
                memberCount={c.sizeRunMembersWithRun ?? (c.memberCategoryKeys || []).length} errors={errors}
                onField={onField} onQuickFill={onQuickFill} onSetAll={onSetAll} />
            )}

            {!inDraft && (
              <>
                <div className="ep-nums">
                  {FIELD_ORDER.map((f) => (
                    <div key={f} style={{ textAlign: "center", color: T.label3, fontSize: "1rem" }}>—</div>
                  ))}
                </div>
                <div style={{ color: r.carries ? T.label3 : AMBER, fontSize: ".76rem" }}>
                  {r.carries ? `${r.productsCarried} carried · ${r.unitsHeld} units` : "not carried here"}
                </div>
              </>
            )}
          </div>
        );
      })}

      {c.sizeRunFromRegistry && (
        // The catalogue holds no products in this category yet, so the run is
        // the registered one. Numbers on a size no product declares resolve
        // nothing until one does — safe to set now, and said out loud rather
        // than presented as live evidence.
        <div style={{ color: GRAY, fontSize: ".76rem", padding: "4px 0" }}>
          No products yet — these are the registered sizes.
        </div>
      )}

      {!sizeRun.length && !c.sizeRunOneSize && (
        // THE STOP. A category the registry calls sized whose run cannot be
        // worked out from live data — nor from the registry — does not get a
        // guessed list of sizes.
        <div style={{ color: AMBER, fontSize: ".8rem", padding: "4px 0" }}>
          No size run can be worked out — size by size is not offered.
        </div>
      )}
    </div>
  );
}

// A location's size run inside its box, one row per size. The column header
// sits above the run in the same tracks, so Keep / Minimum / Ask at stay over
// their inputs. A size only SOME of a group's members carry is marked ◐. The
// quick-fill copies the first size that has a number into every size — as its
// own row, which is the point.
function SizeRows({ loc, row, sizeRun, partial, extra, memberCount, errors, onField, onQuickFill, onSetAll }) {
  const keys = [...new Set([...(sizeRun || []), ...Object.keys(row.sizes || {})])].sort(bySizeRank);
  const anyFilled = Object.values(row.sizes || {}).some((r) => String(r?.target ?? "").trim() !== "");
  const partialSet = new Set(partial || []);
  const anyPartial = keys.some((k) => partialSet.has(k));
  // Held locally: it is a control, not a value the policy carries. Emptying it
  // clears every size back to blank, which is what "every size" has to mean in
  // both directions.
  const [allValue, setAllValue] = useState("");
  return (
    <>
      <div className="ep-size">
        <div />
        <ColumnHeads />
      </div>
      {keys.map((k) => {
        const sr = row.sizes?.[k] || { target: "", minQty: "", reorderPoint: "" };
        const err = errors[`${loc}::${k}`];
        return (
          <React.Fragment key={k}>
            <div className="ep-size">
              <div style={{ color: T.label2, fontSize: ".82rem", fontWeight: 700, whiteSpace: "nowrap" }}>
                {sizeLabel(k)}{partialSet.has(k) && <span title="only some categories carry this size" aria-label="only some categories carry this size"> ◐</span>}
              </div>
              <NumInputs row={sr} err={!!err} small ariaPrefix={`${locLabel(loc)} ${sizeLabel(k)}`}
                onChange={(f, v) => onField(loc, f, v, k)} />
            </div>
            {err && <div className="ep-size"><div /><div className="ep-err">{err}</div></div>}
          </React.Fragment>
        );
      })}
      {errors[loc] && <div className="ep-err">{errors[loc]}</div>}
      <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
        {/* ONE NUMBER INTO EVERY SIZE. Typing a flat run six times is how a
            flat run gets typed wrong, and "Same for every size" only helps once
            a size already has a number in it. This is the entry point. */}
        <label style={{ display: "flex", alignItems: "center", gap: 6, fontSize: ".73rem", color: GRAY }}>
          Every size
          <input inputMode="numeric" value={allValue}
            onChange={(e) => { setAllValue(e.target.value); onSetAll(loc, e.target.value, sizeRun); }}
            aria-label={`${locLabel(loc)} — set every size`}
            style={{ ...input, width: 58, textAlign: "center", padding: "5px 4px", fontSize: ".8rem" }} />
        </label>
        {anyFilled && (
          <button onClick={() => onQuickFill(loc, sizeRun)} style={{ ...bGhost, padding: "5px 10px", fontSize: ".73rem" }}>
            Same for every size
          </button>
        )}
        {anyPartial && (
          <span style={{ color: T.label3, fontSize: ".72rem" }}>{`◐ only some of the ${memberCount} categories carry this size`}</span>
        )}
      </div>
      {/* Sizes OUTSIDE the run cannot be named here and fall through to the
          engine's rules — said once, because "same for every size" does not
          reach them. */}
      {(extra || []).length > 0 && (
        <div style={{ color: T.label3, fontSize: ".72rem" }}>
          {`${extra.length} ${extra.length === 1 ? "size" : "sizes"} outside the run (${extra.slice(0, 6).map(sizeLabel).join(", ")}${extra.length > 6 ? "…" : ""}) not set here — they follow the engine's rules`}
        </div>
      )}
    </>
  );
}

// ── THE PREVIEW ──────────────────────────────────────────────────────────────
// Four numbers, one line and a button. Save stays off until it has run against
// the values currently on screen, and any edit — including one size inside a
// run — invalidates it.
function PreviewPanel({ preview, keyNow, cap, busy, category, errors, onRun }) {
  const stale = preview && preview.key !== keyNow;
  const blocked = !!busy || !!Object.keys(errors || {}).length;
  const RunButton = () => (
    <button onClick={onRun} disabled={blocked} style={{ ...bGray, marginTop: ".8rem", opacity: blocked ? .5 : 1 }}>
      {busy === "preview" ? "Working…" : preview && !stale ? "Preview again" : "Preview"}
    </button>
  );
  if (!preview || stale) {
    return (
      <div style={{ marginTop: "1rem", padding: ".9rem 1rem", borderRadius: RADIUS,
        background: "rgba(255,255,255,.02)", border: BORDER }}>
        <div style={{ fontWeight: 700, fontSize: ".9rem" }}>Next scan</div>
        <div style={{ color: GRAY, fontSize: ".85rem", marginTop: 6 }}>
          {stale ? "Numbers changed — preview again before saving." : busy === "preview" ? "Working it out…" : "Preview before saving."}
        </div>
        <RunButton />
      </div>
    );
  }
  const m = preview.model;
  if (m?.ifArmed) {
    // A GROUP. The model is what arming it would cost; the honest headline for
    // a disarmed group is that the next scan asks for nothing from it.
    return (
      <div style={{ marginTop: "1rem", padding: ".9rem 1rem", borderRadius: RADIUS,
        background: "rgba(232,115,10,.06)", border: "1px solid rgba(232,115,10,.3)" }}>
        <div style={{ fontWeight: 700, fontSize: ".9rem", color: BLUE_L }}>
          {m.armed ? "Next scan" : "Not armed — the next scan asks for nothing from this group"}
        </div>
        <div className="ep-stats" style={{ margin: ".8rem 0" }}>
          <Stat label={m.armed ? "Refills asked for" : "Refills if armed"} value={m.totalRequests} of={cap != null ? `of ${cap} per scan` : ""} warn={cap != null && m.totalRequests > cap} />
          <Stat label="Units wanted" value={m.totalUnits} />
          <Stat label="Categories" value={(m.perMember || []).length} />
          <Stat label="Old rows" value={m.overriddenProducts} warn={m.overriddenProducts > 0} />
        </div>
        <RunButton />
      </div>
    );
  }
  // The verdict's FIRST sentence only — the number that constrains the outcome.
  // Cut WITHOUT a lookbehind: see firstSentence in enginePolicyCore.js. An
  // unsupported lookbehind is a parse-time SyntaxError that takes the whole
  // bundle down on Safari before 16.4, not a broken line.
  const line = firstSentence(previewVerdict(m, { cap }));
  return (
    <div style={{ marginTop: "1rem", padding: ".9rem 1rem", borderRadius: RADIUS,
      background: "rgba(232,115,10,.06)", border: "1px solid rgba(232,115,10,.3)" }}>
      <div style={{ fontWeight: 700, fontSize: ".9rem", color: BLUE_L }}>Next scan</div>
      <div className="ep-stats" style={{ margin: ".8rem 0" }}>
        <Stat label="Refills asked for" value={m.totalRequests} of={cap != null ? `of ${cap} per scan` : ""} warn={cap != null && m.totalRequests > cap} />
        <Stat label="Units wanted" value={m.totalUnits} of={`Central holds ${m.centralOnHand}`} warn={m.totalUnits > m.centralOnHand} />
        <Stat label="Below target, unfillable" value={(m.legs || []).reduce((n, l) => n + (l.parked || 0), 0)} />
        <Stat label="On their own rows" value={m.overriddenProducts} warn={m.overriddenProducts > 0} />
      </div>
      <div style={{ fontSize: ".85rem", color: "#F0F2F7" }}>{line}</div>
      <RunButton />
    </div>
  );
}

function Stat({ label, value, of, warn }) {
  return (
    <div style={{ minWidth: 0 }}>
      <div style={{ ...TYPE.title2, fontVariantNumeric: "tabular-nums", color: warn ? AMBER : "#fff" }}>{value}</div>
      <div style={{ color: GRAY, fontSize: ".74rem" }}>{label}</div>
      {of && <div style={{ color: T.label3, fontSize: ".7rem", lineHeight: 1.35 }}>{of}</div>}
    </div>
  );
}

// ── "N OLD ROWS" ─────────────────────────────────────────────────────────────
// The list the chip opens. Junid's hand-made /stock_targets rows — the source
// of truth for the products that carry them, and the reason a map edit can
// look like it did nothing. They are EDITED IN PLACE here. There is no delete
// control and no "clear them all" button; the server refuses both.
function RowsPanel({ category: c, rows, meta, rowDraft, busy, onRowField, onSave, onClose, onNarrow }) {
  const dirty = Object.keys(rowDraft).length;
  return (
    <div>
      <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap", marginBottom: ".8rem" }}>
        <button onClick={onClose} style={bGhost}>Back to the policy</button>
        <div style={{ flex: 1 }} />
        {dirty > 0 && (
          <button onClick={onSave} disabled={!!busy}
            style={{ ...bGreen, ...sg.primary, opacity: busy ? .5 : 1 }}>
            {busy === "rows-save" ? "Saving…" : `Save ${dirty} ${dirty === 1 ? "row" : "rows"}`}
          </button>
        )}
      </div>

      {/* THE LIST IS CAPPED, AND IT SAYS SO, in one line. t-shirts has 1,870
          rows; a prefix shown silently would be worse than one shown honestly. */}
      {rows && meta?.truncated && (
        <div style={{ ...GLASS, ...sg.card, backdropFilter: "none", WebkitBackdropFilter: "none", padding: ".7rem 1rem", marginBottom: ".8rem",
          border: "1px solid rgba(251,191,36,.35)", color: AMBER, fontSize: ".82rem" }}>
          Showing {rows.length} of {meta.matching} rows{meta.loc ? ` at ${locLabel(meta.loc)}` : ""}{meta.narrowingHelps ? " — narrow to one location for the rest" : ""}
        </div>
      )}
      {rows && (meta?.locations || []).length > 1 && (
        <div className="ep-chips" style={{ marginBottom: ".8rem" }}>
          {/* Every count here is the FULL count for that location, whatever is
              currently narrowed to. */}
          <Chip tone={meta.loc ? "gray" : "blue"} onClick={meta.loc ? () => onNarrow(null) : undefined}>
            All {meta.total != null ? `(${meta.total})` : ""}
          </Chip>
          {meta.locations.map((l) => (
            <Chip key={l} tone={meta.loc === l ? "blue" : "gray"}
              onClick={meta.loc === l ? undefined : () => onNarrow(l)}>
              {locLabel(l)}{meta.byLocation?.[l] != null ? ` (${meta.byLocation[l]})` : ""}
            </Chip>
          ))}
        </div>
      )}

      {!rows && <div style={{ color: GRAY, padding: "1rem 0" }}>Reading the rows…</div>}
      {rows && !rows.length && <div style={{ color: GRAY, padding: "1rem 0" }}>No rows on {c.label}.</div>}

      {rows && rows.length > 0 && (
        <div style={{ ...GLASS, ...sg.card, backdropFilter: "none", WebkitBackdropFilter: "none", padding: ".6rem .9rem" }}>
          <div className="ep-num-head" style={{ padding: "4px 0 6px" }}>
            <div style={{ color: GRAY, fontSize: ".68rem", textTransform: "uppercase", letterSpacing: ".05em" }}>Product</div>
            <ColumnHeads />
          </div>
          {rows.map((r) => {
            const id = `${r.loc}::${r.pid}::${r.sizeKey}`;
            const d = rowDraft[id];
            const v = (f) => (d ? d[f] : (r[f] == null ? "" : String(r[f])));
            return (
              <div key={id} className="ep-loc">
                <div className="ep-loc-name">
                  <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap",
                    fontWeight: 600, fontSize: ".88rem" }}>{r.name || r.pid}</span>
                  <Chip tone="gray">{locLabel(r.loc)}</Chip>
                  <Chip tone="gray">{r.sizeKey === "_" ? "one size" : sizeLabel(r.sizeKey)}</Chip>
                </div>
                <NumInputs row={{ target: v("target"), minQty: v("minQty"), reorderPoint: v("reorderPoint") }} small
                  ariaPrefix={`${r.name || r.pid} ${locLabel(r.loc)}`} onChange={(f, val) => onRowField(id, f, val)} />
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

// The name on a history row. Staff sign in as {username}@marathon.internal, and
// their local part IS their username — "mc" reads correctly. The owner's does
// not: his address is a gmail one whose local part is a string nobody calls him,
// and UserManagement already synthesises "Super Admin" for the same record
// (UserManagement.jsx:268). So he is the one special case, and everyone else is
// their username. Anything unexpected is shown verbatim rather than being cut at
// a character that might not be there. (Round 2 review, PR #469.)
//
// Not a /users lookup keyed on `byUid`: the card makes no such read today, and
// one read per history row to improve a label is not a trade this screen should
// make. The username is what the staff editor lists people by anyway.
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

function History({ entries, onRevert, busy }) {
  const list = (entries || []).slice(0, 20);
  if (!list.length) return null;
  return (
    <div style={{ marginTop: "2rem" }}>
      <div style={{ color: GRAY, fontSize: ".72rem", textTransform: "uppercase", letterSpacing: ".05em", marginBottom: 8 }}>
        Change history
      </div>
      {list.map((h) => (
        <div key={h.id} style={{ ...GLASS, ...sg.card, backdropFilter: "none", WebkitBackdropFilter: "none", padding: ".7rem 1rem", marginBottom: 6, display: "flex", alignItems: "center", gap: 10 }}>
          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={{ fontSize: ".86rem", fontWeight: 600 }}>
              {h.kind === "targets" ? (h.productName || h.pid) : h.kind === "centralFed" ? `${locLabel(h.location)} clothing per size` : h.kind === "policyFollow" ? `${locLabel(h.location)} follows` : (h.categoryKey || h.groupKey || "rows")}
              {h.kind === "group" && <Chip tone="blue">group</Chip>}
              {h.kind === "rows" && <Chip tone="amber">{h.rowCount} rows</Chip>}
              {/* A product override names the shop it was made at: the same
                  product can carry different numbers at four of them, and an
                  entry that did not say which is unrevertable in practice. */}
              {h.kind === "targets" && <Chip tone="green">{locLabel(h.loc)}</Chip>}
              {h.status !== "applied" && (
                <span style={{ color: h.status === "aborted_on_drift" ? AMBER : RED, fontWeight: 700, fontSize: ".72rem", marginLeft: 8 }}>
                  {h.status === "aborted_on_drift" ? "not applied — changed underneath" : h.status}
                </span>
              )}
            </div>
            <div style={{ color: T.label3, fontSize: ".74rem", marginTop: 2, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
              {/* WHO, not just when. One writer needed no byline; two do — and
                  the server has always stamped `by`, so this is the reader
                  catching up with the record. An old entry with no `by` says
                  nothing rather than guessing. (Fable spec review, PR #469.) */}
              {/* Keyed on the LABEL, not on `h.by`: a `by` that is present but
                  yields no label would otherwise print a bare separator with a
                  blank name after it. (CodeRabbit, PR #469.) */}
              {fmtWhen(h.at)}{whoLabel(h.by) ? ` · ${whoLabel(h.by)}` : ""} · {(h.changes || []).slice(0, 3).map((ch) =>
                `${ch.loc || ""}${ch.sizeKey ? `${sizeLabel(ch.sizeKey)}` : ""}${ch.size ? ` ${sizeLabel(ch.size)}` : ""} ${ch.field} ${ch.from ?? "not set"} -> ${ch.to ?? "not set"}`).join(", ") || (h.kind === "group" ? "group" : h.kind === "centralFed" ? `${h.before ?? "off"} -> ${h.after ?? "off"}` : h.kind === "concreteDivision" ? divisionHistoryLine(h) : h.kind === "policyFollow" ? policyFollowHistoryLine(h) : "no field changes")}
              {(h.changes || []).length > 3 && ` +${h.changes.length - 3}`}
            </div>
          </div>
          {h.status === "applied" && h.kind !== "rows" && !divisionRevertRetired(h) && (
            <button onClick={() => onRevert(h)} disabled={!!busy}
              style={{ ...bGhost, padding: "6px 10px", fontSize: ".75rem", opacity: busy ? .5 : 1 }}>Revert</button>
          )}
        </div>
      ))}
    </div>
  );
}

export { defaultMinQty };

// A division history entry in one line. Older entries record the Hub 3 keep
// switch; the 12 Nov 2026 entry and later record the shop keep only.
export function divisionHistoryLine(h) {
  const legs = (p) => (p && typeof p === "object" ? Object.keys(p).sort().join("+") : "off");
  if (h?.after === null && h?.before) return `${legs(h.before)} -> division off`;
  if (h?.before?.hub3Keep || h?.after?.hub3Keep) {
    if (!h?.after?.hub3Keep) return `${legs(h.before)} -> ${legs(h.after)} (Hub 3 keep removed)`;
    return `Hub 3 keep ${h.before?.hub3Keep?.on ? "on" : "off"} -> ${h.after?.hub3Keep?.on ? "on" : "off"}`;
  }
  const shop = (p) => (p?.shopOnly ? `${p.shopOnly.perSize}/${p.shopOnly.oneSize}` : "off");
  return `shop keep ${shop(h?.before)} -> ${shop(h?.after)}`;
}

// A division entry whose revert would write back the retired Hub 3 fields
// (fromHub3 / hub3Keep): the server refuses that shape since 12 Nov 2026, so
// the screen offers no Revert for it rather than a generic error.
export function divisionRevertRetired(h) {
  if (h?.kind !== "concreteDivision") return false;
  const b = h.before;
  return !!(b && typeof b === "object" && ("fromHub3" in b || "hub3Keep" in b));
}

// ── PINE FOLLOWS TROPHY ──────────────────────────────────────────────────────
// The link (policyFollow.js; Junid, 22 Nov 2026). On: every product the shop
// already carries keeps what the other shop's policy says, resolved at each
// scan, so an edit to that shop's numbers needs no second step. Off: the shop
// is back on its own numbers. The history's Revert undoes either in one tap.
export function policyFollowHistoryLine(h) {
  const side = (v) => (v ? `follows ${locLabel(v)}` : "own numbers");
  return `${side(h?.before)} -> ${side(h?.after)}`;
}

const SHORT_LOC = { "marathon-pine": "Pine", concrete: "Concrete" };
export function PolicyFollowPanel({ location, follows, options = [], busy, onSave }) {
  const name = SHORT_LOC[location] || locLabel(location);
  const leader = follows || options[0] || null;
  if (!leader) return null;
  return (
    <div data-policy-follow-panel={location} data-follows={follows || ""} style={{ ...GLASS, ...sg.card, backdropFilter: "none", WebkitBackdropFilter: "none", padding: ".9rem 1rem", marginBottom: "1rem", border: follows ? "1px solid rgba(74,222,128,.4)" : GLASS.border }}>
      <div style={{ fontWeight: 700, color: "#fff", marginBottom: ".3rem" }}>
        {follows ? `${name} follows ${locLabel(follows)}` : `${name} does not follow ${locLabel(leader)}`}
      </div>
      <div style={{ color: GRAY, fontSize: ".85rem", lineHeight: 1.5 }}>
        {follows
          ? <>Every product {name} already carries keeps what {locLabel(follows)}'s policy says for it: the same keep, minimum and ask-at, by category, by size and by product. Change {locLabel(follows)}'s numbers and {name} follows at the next scan. Nothing is added to {name}, a product switched off at {name} stays off, and its stock still comes from Central (sneakers from Hub 3). Where {locLabel(follows)} has no policy for a category, Marathon PE's applies; where neither has one, {name} keeps the Concrete division numbers.{location === "concrete" ? " Perfume is the exception: Concrete keeps every perfume at its own perfume number." : ""}</>
          : <>{name} is on its own numbers. Switch this on and every product {name} already carries keeps what {locLabel(leader)}'s policy says for it.</>}
      </div>
      <div style={{ marginTop: ".6rem" }}>
        {follows
          ? <button data-action="policy-follow-off" disabled={!!busy} onClick={() => onSave(null)} style={{ ...bGhost, ...sg.warn, minHeight: 44, opacity: busy ? .5 : 1 }}>Stop following {locLabel(follows)}</button>
          : <button data-action="policy-follow-on" disabled={!!busy} onClick={() => onSave(leader)} style={{ ...bGray, ...sg.warn, minHeight: 44, opacity: busy ? .5 : 1 }}>Make {name} follow {locLabel(leader)}</button>}
      </div>
    </div>
  );
}

// ── THE CONCRETE DIVISION ────────────────────────────────────────────────────
// Everything that is not footwear at Pine and Concrete: kept in the shop, from
// Central (Junid, 12 Nov 2026). Hub 3 holds footwear only, so it has no row
// here and there is no switch. Read-only: the numbers are Junid's.
export function ConcreteDivisionPanel({ policy, keeps = null }) {
  const shop = policy?.shopOnly || {};
  return (
    <div data-concrete-division-panel style={{ ...GLASS, ...sg.card, backdropFilter: "none", WebkitBackdropFilter: "none", padding: ".9rem 1rem", marginBottom: "1rem" }}>
      <div style={{ fontWeight: 700, color: "#fff", marginBottom: ".3rem" }}>Concrete division — everything except footwear</div>
      <div style={{ color: GRAY, fontSize: ".85rem", marginTop: ".25rem" }}>
        <b style={{ color: "#fff" }}>Kept in the shop, from Central:</b> {shop.perSize ?? "—"} per size, {shop.oneSize ?? "—"} per design with no size. Pine and Concrete. Perfume at Concrete: its own perfume number.
      </div>
      <div data-hub3-footwear-only style={{ color: GRAY, fontSize: ".85rem", marginTop: ".25rem" }}>
        <b style={{ color: "#fff" }}>Hub 3:</b> footwear only. Its sneakers are on the footwear policy.
      </div>
      {keeps && (
        <div data-division-keeps style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(150px, 1fr))", gap: 8, marginTop: ".6rem" }}>
          {[["concrete", "Concrete keeps"], ["marathon-pine", "Pine keeps"]].map(([loc, label]) => (
            <Tile key={loc} label={label} value={`${keeps[loc]?.products ?? 0} product${keeps[loc]?.products === 1 ? "" : "s"} · ${keeps[loc]?.cells ?? 0} sizes`} />
          ))}
        </div>
      )}
    </div>
  );
}

// ── CENTRAL-FED CLOTHING PANEL ───────────────────────────────────────────────
// "Concrete — clothing kept in the shop": N of every size the product has,
// refilled straight from Central (never through Hub 3). Off = Concrete's
// clothing follows the normal route like Pine's.
export function CentralFedPanel({ location, perSize, busy, onSave }) {
  const [draft, setDraft] = useState(perSize === null ? "" : String(perSize));
  useEffect(() => { setDraft(perSize === null ? "" : String(perSize)); }, [perSize]);
  const n = Number(draft);
  const valid = Number.isInteger(n) && n >= 1 && n <= 99;
  const name = location === "concrete" ? "Concrete" : location;
  return (
    <div data-central-fed-panel={location} style={{ ...GLASS, ...sg.card, backdropFilter: "none", WebkitBackdropFilter: "none", padding: ".9rem 1rem", marginBottom: "1rem" }}>
      <div style={{ fontWeight: 700, color: "#fff", marginBottom: ".3rem" }}>{name} — clothing kept in the shop</div>
      <div style={{ color: GRAY, fontSize: ".85rem", marginBottom: ".6rem" }}>
        {perSize === null
          ? `Off — ${name}'s clothing follows the normal route.`
          : `${perSize} of every size, refilled straight from Central. Nothing goes to Hub 3 for ${name} clothing.`}
      </div>
      <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
        <label style={{ color: GRAY, fontSize: ".85rem" }}>
          Per size{" "}
          <input aria-label={`${name} clothing per size`} inputMode="numeric" value={draft}
            onChange={(e) => setDraft(e.target.value.replace(/[^0-9]/g, "").slice(0, 2))}
            style={{ width: 64, minHeight: 44, padding: "7px 8px", textAlign: "center", fontVariantNumeric: "tabular-nums", borderRadius: 12, border: `1px solid ${T.cardRim}`, background: T.fill2, color: "#fff" }} />
        </label>
        <button disabled={!!busy || !valid || n === perSize} onClick={() => onSave(n)} style={{ ...bGray, opacity: !busy && valid && n !== perSize ? 1 : .5 }}>Save</button>
        {perSize !== null && <button disabled={!!busy} onClick={() => onSave(null)} style={{ ...bGhost, ...sg.danger }}>Switch off</button>}
      </div>
    </div>
  );
}
