// A bottom sheet that a screen draws itself (checkout, transfers, label printing …), on the one drag part
// (sheetDrag.js). The outer box and the panel keep the screen's own look and handlers; the dimming is a layer of its
// own, so it can fade while the panel moves.
//   onDim    — what a tap outside does (null: nothing, and then a drag does not close it either)
//   canClose — false while it saves, or for a sheet that only its own buttons close: a drag gives a little and returns
//   beside   — what the screen draws over its sheet (a photo, a message)
//   first    — the share of the screen it opens at, when there is more to show: a drag up opens it fully
import { useSheetBack } from "./innerBack.js";
import { useRef } from "react";
import { useSheetDrag } from "./sheetDrag.js";

// Never taller than the screen as it is now (the address bar shown or folded away).
const SEEN = "calc(100dvh - env(safe-area-inset-top, 0px) - 14px)";

export default function DragSheet({ onDim = null, canClose = true, sheet = true, first = null, zIndex = 60, dim = undefined, outer = {}, outerStyle = null, panel = {}, panelRef = null, style = null, handle = true, beside = null, children }) {
  const own = useRef(null), ref = panelRef || own, dimRef = useRef(null);
  useSheetBack(() => onDim?.(), canClose && !!onDim);   // Back closes it first; a busy one stays
  useSheetDrag(ref, dimRef, { enabled: sheet, canClose: canClose && !!onDim, onClose: onDim, rest: first ? (el) => el.offsetHeight - first * window.innerHeight : null });
  return (
    <div {...outer} className="sky-dsheetroot" onClick={canClose && onDim ? onDim : undefined}
         style={{ position: "fixed", inset: 0, zIndex, display: "flex", alignItems: sheet ? "flex-end" : "center", justifyContent: "center", ...outerStyle }}>
      <div ref={dimRef} className="sky-dsheetdim" aria-hidden="true" style={dim ? { background: dim } : undefined} />
      <div {...panel} ref={ref} className={sheet ? "sky-dsheet" : "sky-dsheet sky-dsheet--mid"} onClick={(e) => e.stopPropagation()}
           style={{ ...style, ...(sheet ? { maxHeight: first || !style?.maxHeight ? SEEN : `min(${style.maxHeight}, ${SEEN})`, ...(style?.overflow || style?.overflowY ? null : { overflowY: "auto" }) } : null) }}>
        {sheet && handle && <div className="sky-dsheet__handle" data-sheet-grab="" aria-hidden="true"><span /></div>}
        {children}
      </div>
      {beside}
    </div>
  );
}
