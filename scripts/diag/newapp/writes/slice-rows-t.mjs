// slice-rows-t (S145T-TEST): a greyed button inside a list row keeps the tap to itself; the row under it must not open. New app only
// (today's app has no such rows), asked for by S145-REDESIGN with the rule in next.css after ".nx-item > :not(.nx-item__tap)".
const hub = { as: "warehouse", role: "warehouse", size: "iphone", store: { warehouseHub: "hub1", "tabState:warehouse": "queue" }, quiet: true };
const TOP = ".nx-tabpane[data-on] .nx-screen[data-pos=top]";

/** An order's row opens a screen (a layby's row only unfolds). Greys the first button that sits inside one, taps it as a finger does, and says whether anything opened. */
async function tapGreyed(p, through) {
  await p.sees("Hub 1");
  const at = await p.evaluate((top, through) => {
    for (const row of document.querySelectorAll(`${top} .nx-item[data-order-card]:has(> .nx-item__tap)`)) for (const b of row.querySelectorAll("button:not(.nx-item__tap)")) {
      if (b.parentElement === row || !b.getClientRects().length) continue;
      b.scrollIntoView({ block: "center" }); b.disabled = true; if (through) for (let e = b; e !== row; e = e.parentElement) e.style.setProperty("pointer-events", "none", "important");
      const r = b.getBoundingClientRect(), x = r.left + r.width / 2, y = r.top + r.height / 2, hit = document.elementFromPoint(x, y);
      return { x, y, name: b.textContent.trim(), own: b === hit || b.contains(hit), row: !!hit?.closest(".nx-item__tap") };
    }
    return null;
  }, TOP, through);
  if (!at) throw new Error("no row that opens and holds a button of its own: nothing was tested");
  const count = () => p.evaluate(() => document.querySelectorAll(".nx-screen, [role=dialog]").length);
  const before = await count(); await p.mouse.click(at.x, at.y); await p.wait(1200);
  return { ...at, opened: (await count()) > before };
}

export const jobs = [
  { ...hub, name: "a greyed button in a row: nothing happens, the row stays shut", old: async () => {},
    new: async (p) => { const t = await tapGreyed(p, false); if (!t.own) throw new Error(`the tap on "${t.name}" did not land on the button${t.row ? " but on the row" : ""}`); if (t.opened) throw new Error(`the tap on the greyed "${t.name}" opened the row`); } },
  // The control: with the tap let through on purpose the row must open, or the job above would prove nothing. Opening an order may read its own data.
  { ...hub, name: "control: the same tap let through does open the row", old: async () => {},
    new: async (p) => { const t = await tapGreyed(p, true); if (!t.row) throw new Error(`the tap on "${t.name}" was not let through to the row: the job above proves nothing`); if (!t.opened) throw new Error("the row did not open: the job above proves nothing"); } },
];
