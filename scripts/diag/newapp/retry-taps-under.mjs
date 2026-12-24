// S145-REDESIGN: the worst case for Retry. The list is scrolled so that ANOTHER order's Sent or Out button lies right
// under a part of Retry. Two real mouse clicks on that spot, with a pause between them: which orders are written, and
// as what? Made-up data only, iPhone size. Right = only order 001, at every pause.
// On build 2f2d7741 (24 Dec 2026): right at 0, 120, 250 and 440 ms; at 600 and 1000 ms order 005 is ALSO marked out of
// stock (../../../src/next/doubletap.js stops a second tap for 450 ms only). So the key "retry" stays off.
// usage: node scripts/diag/newapp/retry-taps-under.mjs <build dir> <pause ms> [<pause ms> ...]
import { openPage } from "./writes.mjs";
import { launch, serve } from "../signal-studio/drive.mjs";
process.env.TZ = "Africa/Johannesburg";
const S = await serve(process.argv[2]), B = await launch(), no = "001";
const hub = { as: "warehouse", role: "warehouse", size: "iphone", store: { warehouseHub: "hub1", "tabState:warehouse": "queue" } };
for (const pause of process.argv.slice(3).map(Number)) {
  const p = await openPage(B, S.url, "/new.html", hub);
  try {
    const was = await p.evaluate((no) => window.__qa.get(`orders/${no}`), no);
    await p.tap(`[data-order-card^="${no}"] [data-act=sent]`);
    await p.evaluate((no, was) => window.__qa.set(`orders/${no}`, was), no, was);
    await p.wait(15500); await p.sees(`#${no} did not save`);
    // A spot on Retry that is also inside a Sent or Out button of another order once the list is scrolled.
    const spot = await p.evaluate((no) => {
      const r = [...document.querySelectorAll(".nx-toast__a")].find((x) => x.textContent.trim() === "Retry").getBoundingClientRect();
      const tried = [];
      for (const b of document.querySelectorAll("[data-order-card] [data-act=sent], [data-order-card] [data-act=out]")) {
        const card = b.closest("[data-order-card]").dataset.orderCard; if (card.startsWith(no)) continue;
        const q0 = b.getBoundingClientRect(), left = Math.max(r.left, q0.left) + 3, right = Math.min(r.right, q0.right) - 3;
        if (left >= right) { tried.push(`${card} ${b.dataset.act} x ${Math.round(q0.left)}-${Math.round(q0.right)}`); continue; }
        const x = (left + right) / 2;
        let s = b.parentElement; while (s && !(s.scrollHeight > s.clientHeight + 5 && /auto|scroll/.test(getComputedStyle(s).overflowY))) s = s.parentElement;
        s = s || document.scrollingElement;
        for (let y = r.top + 2; y < r.bottom - 1; y += 3) {   // every height on Retry, not its middle only
          const q = b.getBoundingClientRect(); s.scrollTop += q.top + q.height / 2 - y;
          const seen = document.elementsFromPoint(x, y).filter((e) => !e.closest(".nx-toast"));
          if (seen[0] && b.contains(seen[0])) return { x, y, card, act: b.dataset.act, at: `${Math.round(y - r.top)} of ${Math.round(r.height)} px down Retry` };
        }
        tried.push(`${card} ${b.dataset.act} always covered`);
      }
      return { none: `Retry x ${Math.round(r.left)}-${Math.round(r.right)} y ${Math.round(r.top)}-${Math.round(r.bottom)}; ${tried.slice(0, 6).join("; ")}` };
    }, no);
    if (spot.none) { console.log(`pause ${pause} ms: no other order's button can lie under Retry. ${spot.none}`); continue; }
    await p.wait(300);
    const at = () => p.evaluate(([x, y]) => { const e = document.elementFromPoint(x, y), b = e?.closest("button"); return `${b ? `button "${(b.getAttribute("aria-label") || b.textContent).trim().slice(0, 40)}"` : e?.tagName} in card ${e?.closest("[data-order-card]")?.dataset.orderCard || "none"}`; }, [spot.x, spot.y]);
    const first = await at(), from = await p.evaluate(() => window.__log.length);
    await p.mouse.click(spot.x, spot.y); const t = Date.now(); if (pause) await p.wait(pause);
    const hit = await at(); await p.mouse.click(spot.x, spot.y); const real = Date.now() - t; await p.settle(); await p.wait(1000);
    const sent = await p.evaluate((from) => window.__log.slice(from).filter((e) => e.k === "write" && /^orders\/[^/]+$/.test(e.path)).map((e) => `${e.path} ${e.value?.status}`), from);
    console.log(`pause ${pause} ms (really ${real}): under Retry lies ${spot.act} of ${spot.card}, ${spot.at}; first tap on ${first}; second tap on ${hit}; order writes: ${sent.join(", ") || "none"}`);
  } catch (e) { console.log(`pause ${pause} ms: STOPPED ${e.message}`); } finally { await p.done(); }
}
await B.close(); S.close(); process.exit(0);
