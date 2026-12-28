// One observer per scrolling area, shared by every photo in it: a lazy <img> is
// told to load when it is within one screen of being seen. The browser's own
// loading="lazy" stays as the base (it still works with no observer), but inside
// a scrolling panel some engines start it only once the picture is in view.
const MARGIN = "100% 0px";
const areas = new Map();          // scroller (null = the page) → { io, n }
const areaOf = new WeakMap();     // watched element → scroller
let waiting = new Set();
let frame = 0;

function scrollerOf(el, known) {
  const path = [];
  let node = el.parentElement, found = null;
  for (; node && node !== document.body && node !== document.documentElement; node = node.parentElement) {
    if (known.has(node)) { found = known.get(node); break; }
    path.push(node);
    if (node.scrollHeight > node.clientHeight + 1 && /auto|scroll/.test(getComputedStyle(node).overflowY)) { found = node; break; }
  }
  for (const n of path) known.set(n, found);
  return found;
}

function start(el) { unwatchNear(el); el.loading = "eager"; }

// All layout is read in one go, once per frame, whatever number of cards mounted.
function flush() {
  frame = 0;
  const known = new Map(), els = [...waiting].filter((el) => el.isConnected);
  waiting = new Set();
  const roots = els.map((el) => scrollerOf(el, known));
  els.forEach((el, i) => {
    const root = roots[i];
    let a = areas.get(root);
    if (!a) {
      a = { n: 0, io: new IntersectionObserver((es) => { for (const e of es) if (e.isIntersecting) start(e.target); }, { root, rootMargin: MARGIN }) };
      areas.set(root, a);
    }
    a.n += 1; areaOf.set(el, root); a.io.observe(el);
  });
}

export function watchNear(el) {
  if (typeof IntersectionObserver === "undefined") return;
  waiting.add(el);
  if (!frame) frame = requestAnimationFrame(flush);
}
export function unwatchNear(el) {
  waiting.delete(el);
  if (!areaOf.has(el)) return;
  const root = areaOf.get(el), a = areas.get(root);
  areaOf.delete(el);
  if (!a) return;
  a.io.unobserve(el);
  if (--a.n === 0) { a.io.disconnect(); areas.delete(root); }
}
export function _nearStateForTests() { return { areas: areas.size, waiting: waiting.size }; }
