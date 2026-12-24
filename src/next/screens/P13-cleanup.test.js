// P13-cleanup: the few pieces of old drawing the new screens repeat (pure formatting, and taps wired to the engine's own
// setters, marked "as today") are still, letter for letter, in today's files. If one of these fails, the old screen changed: look at it again and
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
  ["components/stock/DuplicatesTab.jsx", "onMerged={() => { setMerge(null); load(); }} />"],
  ["components/stock/DuplicatesTab.jsx", "const chosen = picked[g.key] || g.survivorId;"],
  ["components/stock/DuplicatesTab.jsx", "onClick={() => setLimit((n) => n + 25)}"],
  ["components/stock/MergeProducts.jsx", "onPick={(p) => { setSurvivor(p); setError(\"\"); }}"],
  ["components/stock/MergeProducts.jsx", "disabled={busy || !allStock || plan === null || plan === PLAN_ERROR} onClick={commit}"],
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
    expect(pkg.more["stock.cleanup"].card).toBe("hub_count");
    // Merge: the same screen through today's two doors, each with its own card.
    expect(pkg.more["stock.duplicates.admerge"].card).toBe("stock_admin");
    expect(pkg.screens["stock.duplicates.admerge"]).toBeTruthy();
  });
  it("drops no option of today: what could not be lifted opens the current app", () => {
    const merge = readFileSync(new URL("./P13-cleanup-merge.jsx", import.meta.url), "utf8");
    expect(merge).toContain("disabled={held} data-act=\"before-after\" onClick={() => leave(P.door || \"stock.duplicates.merge\")}");
    expect(merge).toContain("act=\"show-all\" disabled={held} onClick={() => leave(P.door || \"stock.duplicates.merge\")}");
    expect(merge).toContain("data-act=\"merge-current\" disabled={held} onClick={() => leave(P.door || \"stock.duplicates.merge\")}");
    const shared = readFileSync(new URL("./P13-cleanup-shared.jsx", import.meta.url), "utf8");
    expect(shared).toContain("import { copyText } from \"../../components/shared/IdentityLine.engine.jsx\";");   // tap to copy, as today
  });
  it("the paid label reader is not mounted at all while labelRead is off", () => {
    for (const [f, n] of [["./P13-cleanup-merge.jsx", 1], ["./P13-cleanup-hub.jsx", 3]]) {
      const src = readFileSync(new URL(f, import.meta.url), "utf8");
      expect(src.split("<TongueLabelReader").length - 1, f).toBe(n);
      expect(src.split("{mayWrite(\"labelRead\") ? <TongueLabelReader").length - 1, f).toBe(n);
      expect(src.split("<ReaderOff door=").length - 1, f).toBe(n);
    }
  });
  it("no button that writes is switched on before its same-writes test", () => {
    const shared = readFileSync(new URL("./P13-cleanup-shared.jsx", import.meta.url), "utf8");
    // Only keys whose job passed (with run and review named beside it) are on: notThisOne so far, never labelRead or merge.
    const passed = (shared.match(/export const PASSED = \{([\s\S]*?)\};/) || [])[1];
    expect(passed, "PASSED").toBeDefined();
    expect([...passed.replace(/\/\/.*$/gm, "").matchAll(/(\w+)\s*:\s*true/g)].map((m) => m[1])).toEqual(["notThisOne"]);
    expect(shared).toContain("export const mayWrite = writeSwitch(PASSED);");
    for (const f of ["./P13-cleanup-duplicates.jsx", "./P13-cleanup-merge.jsx"]) {
      const src = readFileSync(new URL(f, import.meta.url), "utf8");
      // every write handler starts with the guard
      for (const job of f.includes("merge") ? ["merge", "labelRead"] : ["notSame", "notThisOne"]) expect(src, `${f} ${job}`).toContain(`if (!mayWrite("${job}")) return;`);
    }
  });
});
