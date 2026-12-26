// ─── CHIP ROW EDGE FADE — which side has more to scroll ──────────────────────
// Every chip / tab row is one line that scrolls sideways (src/styles/sky-chips.css).
// Its edge fades ONLY on a side where there is more to see: this keeps
// data-fade = "l" | "r" | "lr" (or nothing) on each row. Presentation only.
// One passive capture-phase scroll listener, a resize listener, and a
// MutationObserver on #root (additions and removals only; the fade itself on a
// 400ms trailing debounce) for rows that mount later. While the sky is off (the
// TV board) no fade is worked out, and the mark has no style.

export const CHIP_ROW_SELECTOR = [
  "[data-chip-row]",
  '[role="tablist"]:not(.wht-tiles)',
  "#root [data-chip-auto]",
  ".id-row--scroll",      // chips and pickers in one sliding row (Barcodes, the tabs of a screen)
  ".sky-brandstrip",      // the brands on the Order screen
  ".mx-routes",           // the pick lists on Stock, Excess
].join(",");

// A legacy row that looks like a chip row: it wraps, and all it holds are buttons (a count may sit between them), at least
// one of them a pill. Marked with data-chip-auto when it, or something in it, is added or taken away: before the next paint,
// so nothing is seen to move. The stylesheet used to find these itself with :has(), at a cost on every style change.
const WRAPS = '[style*="flex-wrap: wrap"]';
const PILL = ["999px", "20px", "99px", "100px"].map((r) => `button[style*="border-radius: ${r}"]`).join(",");
export function looksLikeChipRow(el) {
  if (!el.matches(WRAPS)) return false;
  const kids = [...el.children];
  return kids.every((k) => k.matches("button,[data-chip-count]")) && kids.some((k) => k.matches(PILL));
}
export function markChipRows(node) {
  if (!node || node.nodeType !== 1) return;
  const one = (el) => { if (looksLikeChipRow(el)) { if (!el.hasAttribute("data-chip-auto")) el.setAttribute("data-chip-auto", ""); } else if (el.hasAttribute("data-chip-auto")) el.removeAttribute("data-chip-auto"); };
  if (node.matches(`${WRAPS},[data-chip-auto]`)) one(node);
  node.querySelectorAll(WRAPS).forEach(one);
}

export function fadeFor(row) {
  const max = row.scrollWidth - row.clientWidth;
  if (max <= 12) return "";   // only the empty edge of the row hangs over: every chip stands in view, so none is dimmed
  return `${row.scrollLeft > 2 ? "l" : ""}${row.scrollLeft < max - 2 ? "r" : ""}`;
}

function apply(row) {
  const v = fadeFor(row);
  if ((row.dataset.fade || "") === v) return;
  if (v) row.dataset.fade = v; else delete row.dataset.fade;
}

let started = false;
export function startChipRowFade(doc = typeof document !== "undefined" ? document : null) {
  if (started || !doc || typeof window === "undefined") return;
  started = true;
  const all = () => {
    if (doc.documentElement.getAttribute("data-sky") !== "on") return;
    let rows;
    try { rows = doc.querySelectorAll(CHIP_ROW_SELECTOR); } catch { rows = doc.querySelectorAll("[data-chip-row], [role=tablist]"); }   // no :has()
    rows.forEach(apply);
  };
  let timer = 0;
  const queue = () => { clearTimeout(timer); timer = setTimeout(all, 400); };
  doc.addEventListener("scroll", (e) => {
    const t = e.target;
    if (t && t.nodeType === 1 && t.matches) { try { if (t.matches(CHIP_ROW_SELECTOR)) apply(t); } catch { /* old engine */ } }
  }, { capture: true, passive: true });
  window.addEventListener("resize", queue, { passive: true });
  if (typeof MutationObserver === "function") {
    const root = doc.getElementById("root") || doc.body;
    markChipRows(root);
    new MutationObserver((muts) => {
      let added = false;
      const parents = new Set();
      for (const m of muts) { parents.add(m.target); for (const n of m.addedNodes) if (n.nodeType === 1) { added = true; if (n.isConnected) markChipRows(n); } }
      parents.forEach((el) => { if (el.nodeType === 1 && el.matches(`${WRAPS},[data-chip-auto]`)) markChipRows(el); });
      if (added) queue();
    }).observe(root, { childList: true, subtree: true });
  }
  queue();
}
