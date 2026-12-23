// ─── THE CAMERA, FULL SCREEN (S145-REDESIGN) ─────────────────────────────────
// The reading is today's own: CameraScanner (barcodes and QR) and TongueLabelReader
// (the printed label). They are drawn inside this cover and only their clothes are
// changed, in parts.css; not a line of their work is copied here. Closing takes the
// reader away at once, which turns the camera off.
import React, { Suspense, createContext, lazy, useContext, useEffect, useRef, useState } from "react";
import "./parts.css";
import { Cover, Icon } from "../kit";

const CodeReader = lazy(() => import("../../components/stock/CameraScanner"));
const LabelReader = lazy(() => import("../../components/stock/TongueLabelReader").then((m) => ({ default: m.TongueLabelReader })));
const OpenCtx = createContext(false);          // the cover keeps its last content while it slides away; this tells the camera to stop now

/** The light of whatever camera is running inside `box`. null: this camera has none. */
function useTorch(box, live) {
  const [on, setOn] = useState(null);
  useEffect(() => {
    if (!live) { setOn(null); return undefined; }
    const t = setInterval(() => { const track = box.current?.querySelector("video")?.srcObject?.getVideoTracks?.()[0]; const can = track?.readyState === "live" && !!track.getCapabilities?.().torch; setOn((x) => (can ? x ?? false : null)); }, 500);
    return () => clearInterval(t);
  }, [box, live]);
  const flip = async () => { const track = box.current?.querySelector("video")?.srcObject?.getVideoTracks?.()[0]; try { await track.applyConstraints({ advanced: [{ torch: !on }] }); setOn(!on); } catch { setOn(null); } };
  return [on, flip];
}
function Body({ reader, hint, onRead, onTokens, onType, typeText, many, children }) {
  const open = useContext(OpenCtx), box = useRef(null), [turn, setTurn] = useState(0), [last, setLast] = useState(null), [torch, flip] = useTorch(box, open); const own = !!children;
  useEffect(() => { if (open) setLast(null); }, [open]);
  const read = (text, meta) => { onRead?.(text, meta); if (many) { setLast(text); setTurn((x) => x + 1); } };
  // The label reader starts with a button: the person already asked for the camera, so it is pressed for them.
  useEffect(() => { if (!open || own || reader !== "label") return undefined; const t = setInterval(() => { const b = box.current?.querySelector(".nx-cam__pic button"); if (b) { clearInterval(t); b.click(); } }, 60); return () => clearInterval(t); }, [open, own, reader]);
  return (
    <div className="nx-cam" ref={box} data-reader={own ? "own" : reader}>
      <div className="nx-cam__pic">
        {open && <Suspense fallback={<div className="nx-state"><span className="nx-spin" role="status" aria-label="Starting the camera" /></div>}>
          {own ? children : reader === "label" ? <LabelReader big typed={false} onCode={read} onTokens={onTokens} /> : <CodeReader key={turn} title="" hint="" onScan={read} onClose={() => {}} />}
        </Suspense>}
        {(reader === "code" || own) && <div className="nx-cam__win" aria-hidden="true"><i /><i /><i /><i /></div>}
      </div>
      <div className="nx-cam__f">
        <div className="nx-t-sub nx-cam__h" role="status">{last ? <><Icon name="check" size={18} className="nx-green" /><span className="nx-clip nx-num">{last}</span></> : hint}</div>
        <div className="nx-cam__b"><button type="button" className="nx-cam__t" aria-label="Light" aria-pressed={!!torch} data-hide={torch == null ? "" : undefined} onClick={flip}><Icon name="bolt" size={24} /></button>{onType && <button type="button" className="nx-btn nx-btn--grey nx-cam__type" onClick={onType}>{typeText}</button>}<span style={{ width: 50 }} /></div>
      </div>
    </div>
  );
}
/** reader: "code" (barcodes, QR; gives the text) or "label" (tongue label; gives the style number and what else was read, as TongueLabelReader's
 *  onCode, and onTokens). children: a reader of your own instead; it draws a <video> and gets the light and the window. many: keep scanning after
 *  a read. onType: "Type It Instead", usually closes this and puts the cursor in your field. */
export function CameraCover({ open, onClose, title = "Scan", reader = "code", hint = reader === "label" ? "Fold the tongue forward and fill the picture with the label" : "Hold the barcode inside the frame", typeText = "Type It Instead", children, ...rest }) {
  return <OpenCtx.Provider value={open}><Cover open={open} onClose={onClose} title={title}><Body reader={reader} hint={hint} typeText={typeText} {...rest}>{children}</Body></Cover></OpenCtx.Provider>;
}
