// S145-REDESIGN: what can lie under ANY point of Retry, at any scroll position, on each screen size? Made-up data only.
// It looks only: nothing is tapped on Retry. "WRITES" = a button that writes an order or a layby.
// On build 2f2d7741 (24 Dec 2026): on phones Out, Sent and Reject of another order can lie under it; on tablet and
// desktop only the filter bar. The fix for the key "retry" has to make this list free of WRITES on every phone size.
// usage: node scripts/diag/newapp/retry-under.mjs <build dir> <size> [<size> ...]   (sizes: signal-studio/drive.mjs)
import { openPage } from "./writes.mjs";
import { launch, serve } from "../signal-studio/drive.mjs";
process.env.TZ = "Africa/Johannesburg";
const S = await serve(process.argv[2]), B = await launch(), no = "001";
for (const size of process.argv.slice(3)) for (const where of ["queue", "order"]) {
  const p = await openPage(B, S.url, "/new.html", { as: "warehouse", role: "warehouse", size, store: { warehouseHub: "hub1", "tabState:warehouse": "queue" } });
  try {
    const was = await p.evaluate((no) => window.__qa.get(`orders/${no}`), no);
    await p.tap(`[data-order-card^="${no}"] [data-act=sent]`);
    await p.evaluate((no, was) => window.__qa.set(`orders/${no}`, was), no, was);
    if (where === "order") await p.tap(`[data-order-card^="011"] .nx-item__tap`);
    await p.wait(15500); await p.sees(`#${no} did not save`);
    const r = await p.evaluate(() => {
      const q = [...document.querySelectorAll(".nx-toast__a")].find((x) => x.textContent.trim() === "Retry").getBoundingClientRect(), hits = {};
      const pts = []; for (let x = q.left + 1; x < q.right; x += 7) for (let y = q.top + 1; y < q.bottom; y += 6) pts.push([x, y]);
      const look = (at) => { for (const [x, y] of pts) {
        const e = document.elementsFromPoint(x, y).find((z) => !z.closest(".nx-toast")), b = e?.closest("button, a, [role=button]"); if (!b) continue;
        const k = b.dataset.act ? `WRITES data-act=${b.dataset.act}` : `${b.className || b.tagName} "${(b.getAttribute("aria-label") || b.textContent).trim().slice(0, 24)}"`; const h = (hits[k] ||= { points: 0, from: at }); h.points++; } };
      const boxes = [...document.querySelectorAll("*")].filter((s) => s.scrollHeight > s.clientHeight + 5 && /auto|scroll/.test(getComputedStyle(s).overflowY) && s.clientHeight > 200);
      if (!boxes.length) boxes.push(document.scrollingElement);
      let steps = 0; for (const s of boxes) { const max = s.scrollHeight - s.clientHeight; for (let t = 0; t <= max; t += 8) { s.scrollTop = t; look(t); steps++; } s.scrollTop = 0; }
      if (!steps) look(0);
      return { box: [q.left, q.top, q.right, q.bottom].map(Math.round), win: [innerWidth, innerHeight], points: pts.length, steps, hits };
    });
    console.log(`\n${size} ${where}: window ${r.win.join("x")}, Retry ${r.box.join(",")}, ${r.points} points, ${r.steps} scroll steps`);
    const e = Object.entries(r.hits).sort((a, b) => b[0].startsWith("WRITES") - a[0].startsWith("WRITES") || b[1].points - a[1].points);
    if (!e.length) console.log("    no button under Retry"); for (const [k, h] of e.slice(0, 14)) console.log(`    ${k}: ${h.points} hits, first at scroll ${h.from}`);
  } catch (e) { console.log(`\n${size} ${where}: STOPPED ${e.message}`); } finally { await p.done(); }
}
await B.close(); S.close(); process.exit(0);
