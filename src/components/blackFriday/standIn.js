// WHILE THE PAGE GOES BACK TO THE KEPT PLACE (New Arrivals opened again far down; Junid, 27 Dec 2026: never a blank list). An iPhone
// draws a far away place only after the page is there: 22 of 22 films showed the bare photo for 53 to 174 ms, cards and header gone.
// A layer that does not scroll stays. So what is on the screen anyway while it opens, the header and the quiet card shapes, stands on
// such a layer until the page under it is still, at his card, with its photos. Then the whole cards are there, once.
// The shapes take the taps (a button nobody sees yet is never pressed); the header's go through to the real one, in the same place.
import { GRAY } from "../stock/ui";

const MIN_MS = 220;    // since the page last moved: before this it may not be drawn yet
const PHOTOS_MS = 600; // a photo that is slow is not waited for longer than this
export const LAST_MS = 2000;

/** The quiet card shapes he sees while the list opens, the same drawing on the page and on the layer. Drawn, not a picture: on an iPhone
 *  the picture came up to 0.23 s late (27 Dec 2026). Same places and sizes as the picture that fills the room further down. */
export const SHAPES = `<div class="nar-shape">${"<i></i>".repeat(6)}</div>`.repeat(7);

/** Puts the layer up, before the first picture. box: an element of the screen. → { moved(), ready(), drop() }, or null */
export function standIn(box, doc = globalThis.document) {
  try {
    const screen = box && box.closest && box.closest(".nar"), host = screen && screen.parentElement;
    if (!host || !doc || !doc.createElement) return null;
    const el = (css, name = "") => { const d = doc.createElement("div"); d.style.cssText = css; d.className = name; return d; };
    const layer = el("position:fixed;top:0;left:0;right:0;height:100vh;height:100lvh;z-index:60;overflow:hidden;pointer-events:none;transform:translateZ(0)", "nar-standin");
    layer.setAttribute("aria-hidden", "true");
    const front = el("position:absolute;inset:0;overflow:hidden;z-index:1");
    const inner = screen.firstElementChild, nar = screen.cloneNode(false), mid = inner.cloneNode(false), room = el("height:100vh;overflow:hidden"), says = el(`color:${GRAY};margin-bottom:10px`);
    says.textContent = "Loading…"; room.innerHTML = SHAPES; nar.style.pointerEvents = "auto";
    const top = inner.querySelector(".nar-top"); if (top) mid.append(top.cloneNode(true));
    mid.append(says, room); nar.append(mid);
    const head = host.querySelector(".sky-shellbar"), copies = head && !screen.contains(head) ? [head.cloneNode(true), nar] : [nar];
    // (the app is drawn into #root: that one is never copied, only what stands in it)
    if (host.id === "root") front.append(...copies); else { const h = host.cloneNode(false); h.append(...copies); front.append(h); }
    for (const x of front.querySelectorAll("[id]")) x.removeAttribute("id"); // (data-testid stays: some looks hang on it, the Refresh button's too)
    layer.append(el("position:absolute;inset:0;z-index:0", "sky-bg"), front);
    (host.id === "root" ? host : host.parentElement).append(layer);
    const up = Date.now(); let last = up, gone = false;
    const drop = () => { if (!gone) { gone = true; clearTimeout(timer); layer.remove(); } };
    const timer = setTimeout(drop, LAST_MS);
    return {
      up: () => !gone,
      moved() { last = Date.now(); },
      /** The page under it stands still for long enough, and the photos on the screen are there; with a finger on it no photo is waited for. */
      ready(hand = false) {
        const t = Date.now();
        if (gone) return true;
        if (t - last < MIN_MS) return false;
        if (hand || t - up > PHOTOS_MS) return true;
        const vh = globalThis.innerHeight || 800;
        return ![...screen.querySelectorAll("[data-row-pid] img")].some((i) => { if (i.complete) return false; const r = i.getBoundingClientRect(); return r.bottom > 0 && r.top < vh; });
      },
      drop,
    };
  } catch { return null; }
}
