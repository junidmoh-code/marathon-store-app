// ── THE LOOK CHOOSER: MARATHON | CONCRETE (Junid, 30 Nov 2026) ─────────────────
// Every place a product photo is generated (the Black Friday card, the Shopify Publisher's AI Studio, the New
// Arrivals card) asks which look: Marathon — the house style exactly as it is — or Concrete — the fixed Concrete
// plate (the garment steamed by Gemini on white, then hung on the approved plate by code; clothing only).
// The choice lasts for this session of the app (sessionStorage), shared by all three places: a Concrete choice never
// carries over to another day or another person's tap — the app opens on Marathon.
import { useCallback, useEffect, useState } from "react";

export const LOOK_MARATHON = "marathon";
export const LOOK_CONCRETE = "concrete";
export const LOOKS = Object.freeze([LOOK_MARATHON, LOOK_CONCRETE]);
export const LOOK_LABEL = Object.freeze({ marathon: "Marathon", concrete: "Concrete" });
export const LOOK_HINT = Object.freeze({
  marathon: "Marathon house style, as it is now",
  concrete: "Concrete fixed plate — only the garment changes (clothing only)",
});
export const LOOK_KEY = "marathon_gen_look";
const EVT = "marathon-gen-look";

/** A stored value → a look ("marathon" unless it is exactly "concrete"). Pure. */
export const lookOf = (v) => (v === LOOK_CONCRETE ? LOOK_CONCRETE : LOOK_MARATHON);

// The choice in memory too: with storage off (private mode) the session still keeps it.
let memLook = LOOK_MARATHON;
export function readLook() {
  try { const v = sessionStorage.getItem(LOOK_KEY); return v === null ? memLook : lookOf(v); } catch { return memLook; }
}

/** [look, setLook] — kept for the session and in step across every chooser on screen. */
export function useGenLook() {
  const [look, setState] = useState(readLook);
  useEffect(() => {
    if (typeof window === "undefined" || typeof window.addEventListener !== "function") return undefined;
    const on = () => setState(readLook());
    window.addEventListener(EVT, on);
    window.addEventListener("storage", on);
    return () => { window.removeEventListener(EVT, on); window.removeEventListener("storage", on); };
  }, []);
  const setLook = useCallback((v) => {
    const l = lookOf(v);
    memLook = l;
    try { sessionStorage.setItem(LOOK_KEY, l); } catch { try { sessionStorage.removeItem(LOOK_KEY); } catch { /* storage off: memory only */ } }
    setState(l);
    try { if (typeof window !== "undefined" && typeof window.dispatchEvent === "function") window.dispatchEvent(new Event(EVT)); } catch { /* old browser */ }
  }, []);
  return [look, setLook];
}

/** The `style` field a generate call sends: only Concrete is sent (absent = Marathon, as before). Pure. */
export const styleField = (look) => (lookOf(look) === LOOK_CONCRETE ? { style: LOOK_CONCRETE } : {});
