// ─── ENGINE: the Regenerate options of one photo: AI, fixes, comment, box photo, keep first ───
// Moved out of App.jsx word for word by scripts/diag/newapp/lift.mjs (S145-REDESIGN,
// 23 Dec 2026). The old screens and the new app both run THIS code. The text
// between "@lift" and "@end" is the original; lift.test.js proves nothing changed.
import { useState, useRef } from "react";
import { PHOTO_ENGINES, toggleFix } from "../components/shopify/aiStudioCore";
import {
  uploadBoxPhoto,
} from "./core";

export function useRegenerateEngine({ row, quality, house = false, product = null, extraCount = 0, onClose, onSubmit }) {/*@lift useRegenerateEngine*/
  const [engine, setEngine] = useState("gemini"); // default to Gemini for regenerates
  const [note, setNote] = useState("");
  const [keepFirst, setKeepFirst] = useState(true); // keep the current photo before re-shooting (no extra cost)
  // Box-photo slot state (house + sneaker only). boxUrl mirrors the product's
  // photoBoxUrl and updates optimistically after an upload. Mirror the backend's
  // clothing test EXACTLY (category === "Clothing" || productType === "clothing")
  // so we never show a box slot for something the function treats as clothing —
  // otherwise the uploaded box would be silently ignored in house generation.
  const isSneaker = !((product?.category || row.category) === "Clothing" || (product?.productType || row.productType) === "clothing");
  const [boxUrl, setBoxUrl] = useState(product?.photoBoxUrl || null);
  const [boxBusy, setBoxBusy] = useState(false);
  const [boxErr, setBoxErr] = useState(null);
  const boxFileRef = useRef(null);
  const handleBoxFile = async (e) => {
    const file = e.target.files[0];
    e.target.value = "";
    if (!file || !product?.id) return;
    setBoxBusy(true); setBoxErr(null);
    try { setBoxUrl(await uploadBoxPhoto(product.id, file)); }
    catch (err) { setBoxErr(String(err?.message || err)); }
    finally { setBoxBusy(false); }
  };
  // The SHARED toggle — this modal used to carry a byte-equivalent copy with
  // the 240 cap hardcoded. Two copies of one rule is how the two surfaces
  // start disagreeing, which is the whole reason aiStudioCore exists.
  const toggle = (instr) => setNote(n => toggleFix(n, instr));
  const lbl = { fontSize:11, fontWeight:700, color:"rgba(255,255,255,.5)", marginBottom:7, letterSpacing:.4 };
  const ENGINES = PHOTO_ENGINES;/*@end useRegenerateEngine*/
  return {
    engine, setEngine, note, setNote, keepFirst, setKeepFirst, isSneaker, boxUrl, setBoxUrl, boxBusy, setBoxBusy, boxErr, setBoxErr, boxFileRef,
    handleBoxFile, toggle, lbl, ENGINES,
  };
}
