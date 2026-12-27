// WHAT HE SEES WHILE THE PAGE GOES BACK TO THE KEPT PLACE (New Arrivals opened again far down; Junid, 27 Dec 2026: cards the moment
// the screen opens). An iPhone draws a far away place only after the page is there: 22 of 22 films showed the bare photo for 53 to
// 174 ms, cards and header gone. A layer that does not scroll stays. So in the frame of the jump a copy of the screen, already at the
// kept card, stands on such a layer until the page under it is drawn. It takes no touch: a tap goes to the real page.
const MIN_MS = 250;   // before this the page under it may not be drawn yet, also when a finger comes
const REST_MS = 450;
const LAST_MS = 1500; // whatever happens it is gone by then
const NOT_TWICE = ["id", "data-row-pid", "data-still", "data-testid"]; // a copy is never found in place of the real row

/** Puts the copy up. anchor: { pid, top }, the kept card and where it stood. → { drop(now) }, or null when it cannot be made */
export function standIn(anchor, doc = globalThis.document) {
  try {
    if (!anchor || !doc || !doc.querySelector || !doc.createElement) return null;
    const row = doc.querySelector(`[data-row-pid="${String(anchor.pid).replace(/"/g, "")}"]`);
    const screen = row && row.closest(".nar"), host = screen && screen.parentElement;
    if (!host || !host.parentElement) return null;
    const layer = doc.createElement("div"), scroller = doc.createElement("div"), photo = doc.createElement("div");
    layer.className = "nar-standin"; layer.setAttribute("aria-hidden", "true"); layer.inert = true;
    layer.style.cssText = "position:fixed;top:0;left:0;right:0;height:100vh;height:100lvh;z-index:60;overflow:hidden;pointer-events:none;transform:translateZ(0)";
    photo.className = "sky-bg"; photo.style.cssText = "position:absolute;inset:0;z-index:0";
    scroller.style.cssText = "position:absolute;inset:0;overflow:hidden;z-index:1";
    const at = [...host.querySelectorAll("[data-row-pid]")].indexOf(row);
    // #root itself is never copied (the app is drawn into it): then its children, side by side as they stand.
    const copy = host.id === "root" ? doc.createDocumentFragment() : host.cloneNode(true);
    if (host.id === "root") for (const c of host.children) if (!c.classList.contains("nar-standin")) copy.appendChild(c.cloneNode(true));
    scroller.appendChild(copy); layer.append(photo, scroller);
    const mine = scroller.querySelectorAll("[data-row-pid]")[at];
    for (const n of NOT_TWICE) for (const el of scroller.querySelectorAll(`[${n}]`)) el.removeAttribute(n);
    for (const img of scroller.querySelectorAll("img")) img.decoding = "sync";
    (host.id === "root" ? host : host.parentElement).appendChild(layer);
    scroller.scrollTop += mine.getBoundingClientRect().top - Number(anchor.top || 0);
    // The rows held under the header look as they do on a page that has been scrolled.
    scroller.querySelector(".sky-shellbar")?.setAttribute("data-stuck", "true");
    const held = scroller.querySelector(".nar-top[data-pills] > .sky-pinned");
    if (held) { held.setAttribute("data-held", ""); scroller.querySelector(".sky-shellbar")?.setAttribute("data-row", ""); }
    const up = Date.now(); let timer = setTimeout(() => layer.remove(), LAST_MS), quick = false;
    return {
      /** Take it away once the page under it is drawn; now: the screen closes, at once. hand: a finger came, as soon as may be. */
      drop({ now = false, hand = false } = {}) {
        if (now) { clearTimeout(timer); layer.remove(); return; }
        if (quick) return;
        quick = hand;
        clearTimeout(timer);
        timer = setTimeout(() => layer.remove(), Math.max(0, (hand ? MIN_MS : REST_MS) - (Date.now() - up)));
      },
    };
  } catch { return null; }
}
