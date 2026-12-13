// The S76 replay on a tiny made-up cache: one failed line on a stale single unit (prevented), one good sale
// from a fresh shelf of 3 (kept), and the S74 list overriding the cache's verdict.
import { describe, it, expect } from "vitest";
import { execFileSync } from "child_process";
import { mkdtempSync, writeFileSync, readFileSync } from "fs";
import { tmpdir } from "os";
import { join, dirname } from "path";
import { fileURLToPath } from "url";

const HERE = dirname(fileURLToPath(import.meta.url));
const DAY = 864e5;
const T0 = Date.parse("2026-12-01T10:00:00Z");
const iso = (t) => new Date(t).toISOString();

function cache() {
  const dir = mkdtempSync(join(tmpdir(), "s76-replay-"));
  const w = (f, v) => writeFileSync(join(dir, f), JSON.stringify(v));
  w("online_orders.json", {
    oA: { orderNumber: 1900, createdAt: iso(T0), status: "packed", pack: { at: iso(T0 + DAY) } },
    oB: { orderNumber: 1901, createdAt: iso(T0 + 2 * DAY), status: "packed", pack: { at: iso(T0 + 3 * DAY) } },
  });
  w("online_order_refs.json", { AAA: { orderId: "oA:0:0:0" }, BBB: { orderId: "oB:0:0:0" } });
  w("hub_orders.json", {
    AAA: { onlineOrderId: "oA", onlineLineIndex: 0, productId: "pStale", size: "9", hub: "hub3", status: "out_of_stock", outOfStockAt: iso(T0 + 3600e3), productName: "Stale shoe" },
    BBB: { onlineOrderId: "oB", onlineLineIndex: 0, productId: "pFresh", size: "8", hub: "hub3", status: "ready", readyAt: iso(T0 + 2 * DAY + 3600e3), productName: "Fresh shoe" },
  });
  w("display_checks.json", {});
  // pStale: one unit at hub3, last moved 60 days before. pFresh: 3 at hub3, moved 2 days before its order.
  w("movements.json", {
    m1: { productId: "pStale", size: "9", ts: iso(T0 - 60 * DAY), to: "hub3", before: { hub3: 0 }, after: { hub3: 1 } },
    m2: { productId: "pFresh", size: "8", ts: iso(T0), to: "hub3", before: { hub3: 0 }, after: { hub3: 3 } },
  });
  w("stock_now.json", { stock: { pStale: { hub3: { 9: { qty: 1 } } }, pFresh: { hub3: { 8: { qty: 2 } } } } });
  return dir;
}
const run = (dir, extra = []) => {
  const out = join(dir, "out");
  execFileSync(process.execPath, [join(HERE, "replay-sellable.mjs"), dir, out, "--since", "2026-11-25", ...extra], { stdio: "pipe" });
  return JSON.parse(readFileSync(join(out, "replay-sellable.json"), "utf8"));
};

describe("replay-sellable", () => {
  it("prevents the stale single unit's failure and keeps the fresh good sale", () => {
    const { summary } = run(cache());
    const def = summary.grid.find((g) => g.setting === "stale 30d, central 14d");
    expect(def).toMatchObject({ failed: 1, prevented: 1, preventedPct: 100, picked: 1, hidden: 0 });
    const none = summary.grid.find((g) => g.setting.startsWith("none"));
    expect(none).toMatchObject({ prevented: 0, hidden: 0 });
    expect(summary.reachesFifty).toBe(true);
  });
  it("the S74 list decides what failed, and unmatched rows are listed", () => {
    const dir = cache();
    writeFileSync(join(dir, "s74.csv"), "order,productId,size\n#1901,pFresh,8\n1999,pX,7\n");
    const { summary } = run(dir, ["--failures", join(dir, "s74.csv")]);
    expect(summary.s74).toMatchObject({ rows: 2, matched: 1 });
    expect(summary.s74.unmatched).toEqual(["1999|pX|7"]);
    expect(summary.failedLines).toBe(2);
  });
});
