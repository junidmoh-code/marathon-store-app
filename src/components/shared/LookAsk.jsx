// ── THE HOUSE STYLE CHOOSER, AT THE TAP (Junid, 30 Nov 2026) ──────────────────
// Every Generate / Regenerate opens this small sheet: "Marathon" / "Concrete". It opens on the product's division
// (defaultLookFor) — Junid always picks. A bulk Generate asks once for the batch. Cancel = nothing is generated.
// If the Concrete plates are not made yet, Concrete says "Upload Concrete references first" and links House Styles.
// One product (`need`: concretePlateNeed — "single" | "set" | "bag" | "footwear"): Concrete is blocked when the plate
// it needs is not approved (e.g. a bag with no PLATE-BAG), saying what is missing.
//
//   const { ask, sheet } = useLookAsk({ plateStatus });   // plateStatus(): Promise<{ready,single,set,bag}|null>
//   const look = await ask({ defaultLook, count, need });  // "marathon" | "concrete" | null (cancelled)
//   … render {sheet} once in the screen.
import React, { useCallback, useEffect, useRef, useState } from "react";
import { LOOKS, LOOK_LABEL, LOOK_HINT, lookOf, concreteBlockFor, PLATE_LABEL } from "../../utils/genLook";

export function LookSheet({ defaultLook, count = 1, name = null, need = null, plateStatus = null, onPick }) {
  const [plates, setPlates] = useState(undefined); // undefined = checking, null = unknown
  const [pick, setPick] = useState(lookOf(defaultLook));
  useEffect(() => {
    let alive = true;
    if (typeof plateStatus !== "function") { setPlates(null); return undefined; }
    Promise.resolve().then(plateStatus).then((p) => { if (alive) setPlates(p || null); }, () => { if (alive) setPlates(null); });
    return () => { alive = false; };
  }, [plateStatus]);
  const noPlates = !!plates && plates.ready === false;
  // This product's own plate (one product only): missing → Concrete is blocked with what is missing.
  const needBlock = count <= 1 && !noPlates ? concreteBlockFor(plates, need) : null;
  const concreteBlocked = noPlates || !!needBlock;
  useEffect(() => { if (concreteBlocked && pick === "concrete") setPick("marathon"); }, [concreteBlocked, pick]);
  return (
    <div data-testid="look-ask" role="dialog" aria-label="Choose the house style" onClick={() => onPick(null)}
      className="sg-scrim" style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,.62)", display: "flex", alignItems: "flex-end", justifyContent: "center", zIndex: 90 }}>
      <div onClick={(e) => e.stopPropagation()} className="sg-sheet" style={{ background: "#0A0C10", border: "1px solid rgba(255,255,255,.14)", width: "100%", maxWidth: 520, padding: 16, borderRadius: "22px 22px 0 0", paddingBottom: "max(16px, env(safe-area-inset-bottom))", color: "#fff", fontFamily: "inherit" }}>
        <div style={{ fontSize: 17, fontWeight: 800, letterSpacing: "-0.02em" }}>House style{count > 1 ? ` for ${count} photos` : ""}</div>
        {name && count <= 1 && <div style={{ fontSize: 12, color: "rgba(255,255,255,.6)", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{name}</div>}
        <div style={{ display: "flex", gap: 10, marginTop: 12 }}>
          {LOOKS.map((l) => {
            // Concrete waits for the plate check (undefined = still checking), so a quick tap never skips the no-plate notice.
            const checking = l === "concrete" && plates === undefined;
            const blocked = l === "concrete" && (concreteBlocked || checking);
            const on = pick === l;
            return (
              <button key={l} type="button" data-testid={`look-ask-${l}`} aria-pressed={on} disabled={blocked}
                onClick={() => onPick(l)}
                style={{ flex: 1, minHeight: 64, borderRadius: 14, cursor: blocked ? "default" : "pointer", fontWeight: 800, fontSize: 16,
                  border: on ? "2px solid #E8730A" : "2px solid rgba(255,255,255,.16)",
                  background: blocked ? "rgba(255,255,255,.03)" : on ? (l === "concrete" ? "#E5E5E5" : "#E8730A") : "rgba(255,255,255,.06)",
                  color: blocked ? "rgba(255,255,255,.622)" : on ? (l === "concrete" ? "#000" : "#160A00") : "#fff" }}>
                {LOOK_LABEL[l]}
                <span style={{ display: "block", fontSize: 10.5, fontWeight: 600, opacity: 0.75 }}>{checking ? "Checking the plates…" : blocked ? (needBlock && need === "footwear" ? "No footwear plate" : needBlock ? `${PLATE_LABEL[need]} not approved yet` : "Upload Concrete references first") : LOOK_HINT[l]}</span>
              </button>
            );
          })}
        </div>
        {noPlates && (
          <div data-testid="look-ask-no-plates" style={{ fontSize: 12, color: "#FBBF24", marginTop: 8 }}>
            Concrete has no approved plate yet. <a href="#house-styles/concrete" style={{ color: "#FFC58F" }}>Upload Concrete references first</a> on House Styles.
          </div>
        )}
        {needBlock && (
          <div data-testid="look-ask-plate-missing" style={{ fontSize: 12, color: "#FBBF24", marginTop: 8 }}>
            {needBlock}{need !== "footwear" && <> <a href="#house-styles/concrete" style={{ color: "#FFC58F" }}>Open House Styles</a></>}
          </div>
        )}
        {plates && plates.ready && !needBlock && (!plates.single || !plates.set || !plates.bag) && (
          <div style={{ fontSize: 11.5, color: "rgba(255,255,255,.6)", marginTop: 8 }}>
            {[!plates.single && "PLATE-SINGLE (one-piece items)", !plates.set && "PLATE-SET (two-piece sets)", !plates.bag && "PLATE-BAG (bags, caps, accessories)"].filter(Boolean).join(", ")} not approved yet — those are refused in Concrete.
          </div>
        )}
        <div style={{ fontSize: 11, color: "rgba(255,255,255,.634)", marginTop: 8 }}>Starts on the product's division ({LOOK_LABEL[lookOf(defaultLook)]}). Regenerate always starts from the original photo.</div>
        <button type="button" data-testid="look-ask-cancel" onClick={() => onPick(null)} style={{ marginTop: 12, width: "100%", minHeight: 44, background: "rgba(140,155,180,.12)", color: "#fff", border: "1px solid rgba(160,175,200,.16)", borderRadius: 999, padding: "8px 12px", fontWeight: 700, cursor: "pointer" }}>Cancel</button>
      </div>
    </div>
  );
}

/** { ask, sheet }: ask({ defaultLook, count, name, need }) → Promise<"marathon" | "concrete" | null>. */
export function useLookAsk({ plateStatus = null } = {}) {
  const [req, setReq] = useState(null);
  const reqRef = useRef(null);
  const seq = useRef(0);
  const ask = useCallback((opts = {}) => new Promise((resolve) => {
    if (reqRef.current) reqRef.current.resolve(null); // a second ask replaces the first (the first is cancelled)
    const r = { id: (seq.current += 1), defaultLook: lookOf(opts.defaultLook), count: Number(opts.count) || 1, name: opts.name || null, need: opts.need || null, resolve };
    reqRef.current = r;
    setReq(r);
  }), []);
  const onPick = useCallback((v) => {
    const r = reqRef.current;
    reqRef.current = null;
    setReq(null);
    if (r) r.resolve(v ? lookOf(v) : null);
  }, []);
  // Leaving the screen with the sheet open: nothing is generated.
  useEffect(() => () => { if (reqRef.current) { reqRef.current.resolve(null); reqRef.current = null; } }, []);
  // keyed per request: a request that replaces another opens fresh, on its own default.
  const sheet = req ? <LookSheet key={req.id} defaultLook={req.defaultLook} count={req.count} name={req.name} need={req.need} plateStatus={plateStatus} onPick={onPick} /> : null;
  return { ask, sheet };
}
