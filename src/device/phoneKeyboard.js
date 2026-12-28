// ─── ON A PHONE, THE PHONE'S OWN KEYBOARD (Junid, 25 Dec 2026) ───────────────
// "Remove the keyboard so we can use the phone keyboard." The sign-in screen's own on-screen keyboard is for wall
// tablets, TV boxes and shop terminals, but its test (touch, no mouse) is true of every phone too. This file says which
// touch devices are phones. It lives beside OnScreenKeyboard.jsx because that file is shared, word for word, with the POS.
//
// A PHONE IS: touch only, and
//   • an iPhone or iPod, however it is held, also when Safari asks for the desktop site; or
//   • an Android device that calls itself "Mobile", is not a TV, and whose SHORT side is phone-sized: under 460 points,
//     or under 500 when the screen is long and thin (1.9 : 1 or more), as only phones are.
// The short side is the same upright and sideways. TV boxes (480 or 540 on the short side, 16:9), tablets and iPads
// (600 and up) and anything that is not iPhone or Android fall outside, and keep the app's keyboard as before.
export function isPhone(w = typeof window === "undefined" ? null : window) {
  if (!w?.navigator || !w.screen) return false;
  const ua = w.navigator.userAgent || "", a = w.screen.width || 0, b = w.screen.height || 0;
  const short = Math.min(a, b), long = Math.max(a, b);
  if (/iPhone|iPod/.test(ua)) return true;
  if (/Macintosh/.test(ua) && w.navigator.maxTouchPoints > 1) return short > 0 && short < 500;   // an iPhone asking for the desktop site; every iPad is wider
  if (!/Android/.test(ua) || !/\bMobile\b/.test(ua) || /\bTV\b|SMART-TV|SmartTV|GoogleTV|BRAVIA|\bAFT[A-Z]|CrKey/i.test(ua)) return false;
  return short > 0 && (short < 460 || (short < 500 && long / short >= 1.9));
}

const SETTLE_MS = 2500;
const TYPES = /^(text|search|tel|url|email|password|number|)$/;
export const isTextBox = (el) => !!el && ((el.tagName === "INPUT" && TYPES.test(el.getAttribute?.("type") || "")) || el.tagName === "TEXTAREA");

/** How far a box must move up (+) or down (−) to be clear of the header above and the keyboard below. 0: leave it. */
export function moveFor({ top, bottom }, { from, to }, gap = 12) {
  if (bottom > to - gap) return Math.min(bottom - (to - gap), top - (from + gap));   // never so far that its own top goes
  if (top < from + gap && bottom < to - gap) return Math.max(top - (from + gap), bottom - (to - gap));
  return 0;
}

const headerBottom = (el) => {
  const h = document.querySelector(".sky-shellbar, .ap-top, .id-head");
  if (!h || h.contains(el) || el.closest("[role=dialog], .sky-ovl")) return 0;
  const r = h.getBoundingClientRect();
  return /sticky|fixed/.test(getComputedStyle(h).position) ? Math.max(0, r.bottom) : 0;
};
const scrollerOf = (el) => {
  for (let e = el.parentElement; e && e !== document.body; e = e.parentElement) {
    if (e.scrollHeight > e.clientHeight + 1 && /auto|scroll/.test(getComputedStyle(e).overflowY)) return e;
  }
  return null;
};

/** Phones only: once the phone's keyboard is up, the box being typed in is brought into the part still on view. */
export function keepBoxInView() {
  if (typeof window === "undefined" || typeof document === "undefined" || !window.visualViewport || !isPhone()) return;
  const v = window.visualViewport; let timer = 0;
  const settle = () => {
    const el = document.activeElement;
    if (!isTextBox(el) || v.scale > 1.01) return;
    const r = el.getBoundingClientRect(), by = Math.round(moveFor(r, { from: Math.max(v.offsetTop, headerBottom(el)), to: v.offsetTop + v.height }));
    if (!by) return;
    const pane = scrollerOf(el);
    if (pane) { const was = pane.scrollTop; pane.scrollTop += by; if (pane.scrollTop !== was) return; }
    window.scrollBy(0, by);
  };
  // After the keyboard has finished sliding, and only for a box that was just tapped: never while someone reads or types.
  // Safari scrolls to the box as well, so it is looked at again after every scroll until the box is settled in view;
  // the moment a finger scrolls, the page is the finger's.
  const soon = () => { clearTimeout(timer); timer = setTimeout(settle, 120); };
  let until = 0;
  const again = () => { if (Date.now() < until) soon(); };
  document.addEventListener("focusin", (e) => { if (isTextBox(e.target)) { until = Date.now() + SETTLE_MS; soon(); } });
  // A letter typed into a one-line box that the phone itself scrolled away brings the box back (a tall box follows its own caret).
  document.addEventListener("input", (e) => { if (isTextBox(e.target) && e.target.tagName === "INPUT") { until = Math.max(until, Date.now() + 600); soon(); } }, true);
  document.addEventListener("touchmove", () => { until = 0; clearTimeout(timer); }, { passive: true });
  v.addEventListener("resize", again); v.addEventListener("scroll", again); window.addEventListener("scroll", again, { passive: true, capture: true });
}
