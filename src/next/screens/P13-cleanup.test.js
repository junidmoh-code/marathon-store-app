// P13-cleanup: the few pieces of old drawing glue the new screens repeat (marked "as today" in their files) are
// still, letter for letter, in today's files. If one of these fails, the old screen changed: look at it again and
// change the new screen to match, never the other way round.
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { wholeSource } from "../../engine/appSource.js";
import pkg from "../packages/P13-cleanup.js";
import { SCREENS } from "../registry";

const COPIES = [
  ["components/stock/DuplicatesReview.jsx", "if (merge && productById.get(merge.loser) && productById.get(merge.keeper)) {"],
  ["components/stock/DuplicatesReview.jsx", "const nameOf = (pid) => productById.get(pid)?.name || group.products?.[pid]?.name || pid;"],
  ["components/stock/DuplicatesReview.jsx", "const code = formatStyleCodeForDisplay(meta.code || p?.styleCodeNormalised || p?.styleCode || \"\");"],
  ["components/stock/DuplicatesReview.jsx", "onClick={() => setLimit((n) => n + PAGE_SIZE)}"],
  ["components/stock/DuplicatesTab.jsx", "const when = (ms) => (ms ? new Date(ms).toLocaleDateString(\"en-ZA\", { day: \"numeric\", month: \"short\", year: \"2-digit\" }) : \"never\");"],
  ["components/stock/DuplicatesTab.jsx", "onEnsureStock={async () => { const s = await loadAllStock(locs); setAllStock(s); return s; }}"],
  ["components/stock/DuplicatesTab.jsx", "onMerged={() => { setMerge(null); load(); }} />"],
  ["components/stock/DuplicatesTab.jsx", "const chosen = picked[g.key] || g.survivorId;"],
  ["components/stock/DuplicatesTab.jsx", "onClick={() => setLimit((n) => n + 25)}"],
  ["components/stock/MergeProducts.jsx", "const pool = (products || []).filter(offerable);\n                  const shownIds = new Set(suggest.rows.map((r) => r.product.id));\n                  const rest = pool.filter((p) => !shownIds.has(p.id))\n                    .map((p) => ({ product: p, code: p.styleCodeNormalised || null, field: null, reasons: [\"everything else in the catalogue\"] }));"],
  ["components/stock/MergeProducts.jsx", "onClick={() => setAllLimit((n) => n + 40)}"],
  ["components/stock/MergeProducts.jsx", "onPick={(p) => { setSurvivor(p); setError(\"\"); }}"],
  ["components/stock/MergeProducts.jsx", "const after = before + row.transferQty;"],
  ["components/stock/MergeProducts.jsx", "disabled={busy || !allStock || plan === null || plan === PLAN_ERROR} onClick={commit}"],
  // Hub Clean-up (stock.cleanup, drawn in src/next/screens/P13-cleanup-hub.jsx): the old glue its drawing repeats
  ["components/stock/HubCleanup.jsx", "onSubmit={(e) => { e.preventDefault(); const v = manual.trim(); setManual(\"\"); if (v) handleCode(v); }}"],
  ["components/stock/HubCleanup.jsx", "onClick={() => { setPanel(registerPanelFor(product)); ensureAllStock().catch(() => {}); }}"],
  ["components/stock/HubCleanup.jsx", "onClick={() => { setPanel(countPanelFor(p)); setQuery(\"\"); }}"],
  ["components/stock/HubCleanup.jsx", "onScan={(code) => { setCameraOpen(false); handleCode(code); }}"],
  ["components/stock/HubCleanup.jsx", "onRetryOffShelf={() => loadOffShelf(hub)}"],
  ["components/stock/HubCleanup.jsx", "onMerge={(loser, other) => setMerge({ loser, other })}"],
  ["components/stock/HubCleanup.jsx", "initialLoser={merge.loser} initialSurvivor={merge.other}"],
  ["components/stock/HubCleanup.jsx", "onEnsureStock={ensureAllStock}"],
  ["components/stock/HubCleanup.jsx", "onScanLookup={lookupBarcode}"],
  ["components/stock/HubCleanup.jsx", "onMerged={refreshAfterMerge} />"],
  // the choose panel's four answers
  ["components/stock/HubCleanup.jsx", "                         const chosen = normaliseStyleCode(panel.code);\n                         recordLabelCodes({\n                           productId: p.id, chosenCode: chosen,\n                           otherCodes: panel.allCodes.filter((c) => normaliseStyleCode(c) !== chosen),\n                         }).catch(() => {});"],
  ["components/stock/HubCleanup.jsx", "if (tab === \"count\") { setPanel(countPanelFor(p)); }"],
  ["components/stock/HubCleanup.jsx", "else { setPanel(registerPanelFor(p)); ensureAllStock().catch(() => {}); }"],
  ["components/stock/HubCleanup.jsx", "const label = `${panel.code} (new colourway)`;"],
  ["components/stock/HubCleanup.jsx", "const noted = await recordUnresolvedScan({ hub, code: label, context: tab }).catch((e) => ({ ok: false, message: String(e?.message || e) }));"],
  ["components/stock/HubCleanup.jsx", "flash(\"err\", `Couldn't save the new-colourway sighting (${noted?.message || \"write failed\"}) — try again.`);"],
  ["components/stock/HubCleanup.jsx", "[unresolvedScanKey(label)]: { code: label, context: tab },"],
  ["components/stock/HubCleanup.jsx", "flash(\"warn\", `Noted — “${panel.code}” on a colourway we don't have. Register it in Admin → Add Sneaker; the code will attach as a sibling.`);"],
  ["components/stock/HubCleanup.jsx", "setMerge({ loser: panel.claimants[0], other: panel.claimants[1] || null });"],
  ["components/stock/HubCleanup.jsx", "mode: \"link\", kind: \"code\", everything: true,"],
  ["components/stock/HubCleanup.jsx", "display: (panel.link && panel.link.display) || panel.code,"],
  ["components/stock/HubCleanup.jsx", "normalised: (panel.link && panel.link.normalised) || normaliseStyleCode(panel.code),"],
  ["components/stock/HubCleanup.jsx", "owners: (panel.link && panel.link.owners) || null,"],
  // "is this the shoe?"
  ["components/stock/HubCleanup.jsx", "addLabelAlias({ productId: cand.id, tokens }).catch(() => {});"],
  ["components/stock/HubCleanup.jsx", "if (next < aliasConfirm.candidates.length) setAliasConfirm({ ...aliasConfirm, index: next });"],
  ["components/stock/HubCleanup.jsx", "preview: `reading (${tokens.length} tokens): ${tokens.slice(0, 5).join(\" \")}`,"],
  ["components/stock/HubCleanup.jsx", "excludeIds: candidates.map((p) => p.id) });"],
  // the register panel's colourway answers and buttons
  ["components/stock/HubCleanup.jsx", "action: \"differentColourway\", code: chosenNormalised,"],
  ["components/stock/HubCleanup.jsx", "setSiblingErr(`Couldn't record that (${err?.message || err}) — try again.`);"],
  ["components/stock/HubCleanup.jsx", "action: \"sameShoe\", code: chosenNormalised,"],
  ["components/stock/HubCleanup.jsx", "productId: product.id, otherId: conflictOwners[0].id,"],
  ["components/stock/HubCleanup.jsx", "onClick={() => onRegister({ product, size, qty, styleCode: styleCodePayload, store: dispStore })}"],
  ["components/stock/HubCleanup.jsx", "onClick={() => onRegister({ product, size, qty: existing.qty || 1, styleCode: styleCodePayload, store: dispStore })}"],
  ["components/stock/HubCleanup.jsx", "onClick={() => onExtra({ product, size, store: dispStore })}"],
  ["components/stock/HubCleanup.jsx", "disabled={busy || qty <= 1} onClick={() => setQty((q) => Math.max(1, q - 1))}"],
  ["components/stock/HubCleanup.jsx", "onClick={() => { setChosenCode(null); setCodeSource(null); setSiblingErr(null); }}"],
  // the count panel's buttons
  ["components/stock/HubCleanup.jsx", "onPick={(label) => { setSizeKey(keyByLabel[label]); setActual(\"\"); }}"],
  ["components/stock/HubCleanup.jsx", "onClick={() => record_({ actualCount: shelfExpected })}"],
  ["components/stock/HubCleanup.jsx", "onClick={() => record_({ actualCount: Number(actual) })}"],
  ["components/stock/HubCleanup.jsx", "onChange={(e) => setActual(e.target.value.replace(/\\D/g, \"\"))}"],
  ["components/stock/HubCleanup.jsx", "{shelfRaw >= 0 && ("],
];

describe("P13-cleanup", () => {
  it.each(COPIES)("%s still has the piece the new screen repeats", (file, text) => {
    expect(wholeSource(file)).toContain(text);
  });
  it("names only screens that are in the registry, with today's cards", () => {
    for (const k of Object.keys(pkg.screens)) expect(SCREENS[k] || pkg.more[k], k).toBeTruthy();
    expect(SCREENS["stock.duplicates"].card).toBe("stock_admin");
    expect(pkg.more["stock.duplicates.review"].card).toBe("hub_count");
    expect(pkg.more["stock.duplicates.merge"].card).toBe("hub_count");
  });
  it("no button that writes is switched on before its same-writes test", () => {
    const shared = readFileSync(new URL("./P13-cleanup-shared.jsx", import.meta.url), "utf8");
    expect(shared).not.toMatch(/^\s+\w+: true,/m);
  });
});
