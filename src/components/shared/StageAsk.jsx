// ── THE STAGE SHEET, AT THE TAP (Junid, 2 Dec 2026) ───────────────────────────
// Generate / Regenerate opens ONE sheet, on every screen that has one. THREE BIG TAP TILES (3 Dec 2026, no dragging):
// Photoroom Ironing, Photoroom Ghost, Gemini. Tapping a tile turns it on and gives it the next number (1, 2, 3) —
// that number is the run order; tapping again turns it off and the numbers after it close up. Each stage feeds the
// next (functions/lib/photo-stages.mjs — the same pipeline value the server runs). Where the photo service behind
// a Generate runs Gemini alone (photoroom: false) Photoroom's tiles are shown but cannot be turned on, and say why.
//
// The house style lives INSIDE the Gemini row (Marathon | Concrete): it starts on the product's own style as before
// (its last photo's house, else its division), Concrete is offered only for a product that has a Concrete plate and
// is blocked — with what is missing — while that plate is not approved. This sheet replaces the Marathon / Concrete
// chooser (LookAsk.jsx) wherever the pipeline runs.
//
// EVERY sheet opens on Gemini alone (Junid, 3 Dec 2026): Ironing and Ghost are off until tapped, for that one
// Generate; nothing is remembered. (stagesApi is asked only whether Photoroom is connected, and the month's count.)
// Photoroom's rows say "Photoroom not connected" and stay off until its key is set on the server.
//
//   const { ask, sheet } = useStageAsk({ plateStatus, stagesApi });
//   const pick = await ask({ defaultLook, name, need, concrete });   // { look, pipeline } | null (cancelled)
//   … render {sheet} once in the screen.
import React, { useCallback, useEffect, useRef, useState } from "react";
import { LOOKS, LOOK_LABEL, lookOf, concreteBlockFor, PLATE_LABEL } from "../../utils/genLook";
import {
  STARTING_PIPELINE, STAGE_GEMINI, STAGE_LABEL, PHOTOROOM_STAGES, PHOTOROOM_MODES, MODE_TRIAL, MODE_LIVE, TRIAL_MONTHLY_LIMIT,
  normalizePipeline, enabledStages, pipelineSummary, usesPhotoroom, modeOf, setMode,
  setGeminiStyle, tapStage, stageNumbers, TILE_ORDER, STAGE_IRONING, STAGE_GHOST,
} from "../../../functions/lib/photo-stages.mjs";

const BLUE = "#E8730A";
const DIM = "rgba(255,255,255,.646)";
// The tiles' own short names (the summary line and the log keep the full ones).
const TILE_LABEL = { [STAGE_IRONING]: "Photoroom Ironing", [STAGE_GHOST]: "Photoroom Ghost", [STAGE_GEMINI]: "Gemini" };
// Where Photoroom cannot run (a screen whose photo service has no stages): only Gemini.
const GEMINI_ONLY = { v: 1, mode: MODE_TRIAL, stages: [{ stage: STAGE_GEMINI, enabled: true }, { stage: STAGE_IRONING, enabled: false }, { stage: STAGE_GHOST, enabled: false }] };

/** The Photoroom key that will be used: the chosen one when it is set, else the only one that is; null with neither. Pure. */
export function effectiveMode(config, modes) {
  const m = modes || {};
  const want = modeOf(config);
  if (m[want] === true) return want;
  const other = want === MODE_LIVE ? MODE_TRIAL : MODE_LIVE;
  return m[other] === true ? other : null;
}
/** The pipeline that will actually run: Photoroom's stages are off unless a key is set; the key is one that is set. Pure. */
export function effectivePipeline(config, { modes, style }) {
  const n = setGeminiStyle(config, style);
  const mode = effectiveMode(n, modes);
  return mode ? setMode(n, mode) : { ...n, stages: n.stages.map((s) => (PHOTOROOM_STAGES.includes(s.stage) ? { ...s, enabled: false } : s)) };
}

export function StageSheet({ defaultLook, name = null, need = null, concrete = true, photoroom = true, count: batch = 1, plateStatus = null, stagesApi: givenApi = null, onDone }) {
  // photoroom === false: this Generate's photo service runs Gemini alone — Photoroom's tiles are shown, and say so.
  const stagesApi = photoroom ? givenApi : null;
  // EVERY SHEET OPENS ON GEMINI ALONE (Junid, 3 Dec 2026): Ironing and Ghost are off until he taps them, for this
  // one Generate only — nothing is remembered from the last sheet, on this device or on the server.
  const [config, setConfig] = useState(() => normalizePipeline(photoroom ? STARTING_PIPELINE : GEMINI_ONLY));
  // The sheet opens with Gemini already on, so a Photoroom stage tapped on runs BEFORE it (Ironing → Gemini): Gemini
  // finishes the photo, and takes Photoroom's free-key watermark off. Once he has tapped Gemini himself the order is
  // his: each tile then runs after everything already on. (A ref, read inside the updater: the sheet is one modal
  // and its taps are applied in order, so each tap sees what the one before it left.)
  const geminiTapped = useRef(false);
  const tapTile = (c, stage) => {
    if (stage === STAGE_GEMINI) { geminiTapped.current = true; return tapStage(c, stage); }
    const n = tapStage(c, stage);
    const on = n.stages.filter((x) => x.enabled);
    if (geminiTapped.current || on[on.length - 1]?.stage !== stage || !on.some((x) => x.stage === STAGE_GEMINI)) return n;
    const g = n.stages.find((x) => x.stage === STAGE_GEMINI);
    const rest = n.stages.filter((x) => x.stage !== STAGE_GEMINI);
    const at = rest.findIndex((x) => x.stage === stage);
    return { ...n, stages: [...rest.slice(0, at + 1), g, ...rest.slice(at + 1)] };
  };
  const [status, setStatus] = useState(undefined);   // undefined = checking Photoroom; { connected }
  const [plates, setPlates] = useState(undefined);   // undefined = checking, null = unknown
  const [style, setStyle] = useState(concrete ? lookOf(defaultLook) : "marathon");

  useEffect(() => {
    let alive = true;
    const none = { connected: false, modes: { trial: false, live: false }, usage: null };
    if (!stagesApi?.status) { setStatus(none); return undefined; }
    Promise.resolve().then(() => stagesApi.status()).then(
      (s) => {
        if (!alive) return;
        const modes = { trial: s?.modes?.trial === true, live: s?.modes?.live === true };
        setStatus({ connected: modes.trial || modes.live, modes, usage: s?.usage || null });
      },
      () => { if (alive) setStatus(none); },
    );
    return () => { alive = false; };
  }, [stagesApi]);
  useEffect(() => {
    let alive = true;
    if (!concrete || typeof plateStatus !== "function") { setPlates(null); return undefined; }
    Promise.resolve().then(plateStatus).then((p) => { if (alive) setPlates(p || null); }, () => { if (alive) setPlates(null); });
    return () => { alive = false; };
  }, [plateStatus, concrete]);

  // Concrete, exactly as the chooser gated it: no approved plate at all, or not the plate THIS product needs.
  const noPlates = !!plates && plates.ready === false;
  const needBlock = concrete && !noPlates ? concreteBlockFor(plates, need) : null;
  const checkingPlates = concrete && plates === undefined;
  const concreteBlocked = noPlates || !!needBlock;
  useEffect(() => { if (concreteBlocked && style === "concrete") setStyle("marathon"); }, [concreteBlocked, style]);

  const connected = status ? status.connected : undefined;
  // (An updater, so two quick taps each build on the one before — never on the same stale layout.)
  const change = (fn) => setConfig((c) => fn(c));

  // A MODAL sheet for the keyboard too: focus moves in on open and stays in, Escape closes, focus goes back after.
  const panel = useRef(null);
  useEffect(() => {
    const before = typeof document !== "undefined" ? document.activeElement : null;
    try { panel.current?.focus?.(); } catch { /* no focus to move */ }
    return () => { try { before?.focus?.(); } catch { /* it has gone */ } };
  }, []);
  const onKeyDown = (e) => {
    if (e.key === "Escape") { e.stopPropagation(); onDone(null); return; }
    if (e.key !== "Tab" || !panel.current?.querySelectorAll) return;
    const els = [...panel.current.querySelectorAll("button:not([disabled]), a[href]")];
    if (!els.length) { e.preventDefault(); return; }
    const first = els[0], last = els[els.length - 1], at = document.activeElement;
    if (e.shiftKey && (at === first || at === panel.current)) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && at === last) { e.preventDefault(); first.focus(); }
  };
  const rows = config.stages;
  const modes = status ? status.modes : null;
  const run = effectivePipeline(config, { modes, style });
  const mode = effectiveMode(config, modes);
  // A TRIAL run: Photoroom on the sandbox key — watermarked, for judging only.
  const trialRun = usesPhotoroom(run) && mode === MODE_TRIAL;
  const summary = pipelineSummary(run);
  const lastOn = enabledStages(run).slice(-1)[0];
  const watermarkStays = !!lastOn && lastOn.stage !== STAGE_GEMINI;
  // While Photoroom's answer is on its way the tiles show HIS layout (not a run with Photoroom dropped): no number jumps when it lands.
  const numbers = stageNumbers(photoroom && connected === undefined ? config : run);
  const usage = status?.usage || null;
  const count = enabledStages(run).length;
  // Photoroom switched on but its answer not in yet: wait for it rather than silently dropping those stages.
  const waiting = connected === undefined && rows.some((s) => s.enabled && PHOTOROOM_STAGES.includes(s.stage));
  const canGo = count > 0 && !waiting && !(checkingPlates && style === "concrete");

  const go = () => {
    if (!canGo) return;
    // Kept as he left it — HIS toggles and order (not what could run just now: a moment with Photoroom unreachable
    // must not wipe his Photoroom rows). The house style is the product's own each time, so it is not kept.
    onDone({ look: style, pipeline: run });
  };

  return (
    <div data-testid="stage-ask" role="dialog" aria-modal="true" aria-label="Photo stages" onClick={() => onDone(null)} onKeyDown={onKeyDown}
      className="sg-scrim" style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,.62)", display: "flex", alignItems: "flex-end", justifyContent: "center", zIndex: 90 }}>
      <div ref={panel} tabIndex={-1} onClick={(e) => e.stopPropagation()} className="sg-sheet" style={{ outline: "none", background: "#0A0C10", border: "1px solid rgba(255,255,255,.14)", width: "100%", maxWidth: 520, padding: 16, borderRadius: "22px 22px 0 0", paddingBottom: "max(16px, env(safe-area-inset-bottom))", color: "#fff", fontFamily: "inherit" }}>
        <div style={{ display: "flex", alignItems: "baseline", gap: 8 }}>
          <div style={{ fontSize: 17, fontWeight: 800, letterSpacing: "-0.02em", flex: "0 0 auto" }}>Photo stages</div>
          {name && <div style={{ fontSize: 12, color: DIM, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis", minWidth: 0 }}>{name}</div>}
        </div>
        <div data-testid="stage-tiles" style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: 8, marginTop: 10, alignItems: "stretch" }}>
          {TILE_ORDER.map((stage) => {
            const pr = PHOTOROOM_STAGES.includes(stage);
            const locked = pr && (!photoroom || connected !== true);
            const n = numbers[stage] || null;
            const hint = !pr ? null : !photoroom ? "New Arrivals items only" : connected === undefined ? "Checking…" : connected ? null : "Not connected";
            return (
              // The tile: its tap area (number + name), and — in Gemini's — the house style, INSIDE the tile.
              <div key={stage} data-testid={`stage-box-${stage}`} style={{ display: "flex", flexDirection: "column", borderRadius: 14, overflow: "hidden", opacity: locked ? 0.5 : 1,
                border: n ? `2px solid ${BLUE}` : "2px solid rgba(255,255,255,.12)", background: n ? "rgba(232,115,10,.16)" : "rgba(255,255,255,.04)" }}>
                <button type="button" data-testid={`stage-tile-${stage}`} data-on={n ? "1" : "0"} data-number={n || ""} aria-pressed={!!n} disabled={locked}
                  aria-label={`${STAGE_LABEL[stage]}${n ? ` — step ${n}` : " — off"}${hint ? ` — ${hint}` : ""}`}
                  onClick={() => { if (photoroom) change((c) => tapTile(c, stage)); /* Gemini alone here: it stays on — never a sheet with nothing to run */ }}
                  style={{ flex: 1, minHeight: 92, border: "none", background: "transparent", padding: "10px 6px", textAlign: "center", cursor: locked ? "default" : "pointer", fontFamily: "inherit", color: n ? "#fff" : DIM,
                    display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", gap: 6 }}>
                  <span data-testid={`stage-number-${stage}`} style={{ width: 30, height: 30, borderRadius: 15, display: "flex", alignItems: "center", justifyContent: "center", fontSize: 16, fontWeight: 800,
                    background: n ? BLUE : "transparent", border: n ? "none" : "2px dashed rgba(255,255,255,.25)", color: n ? "#160A00" : "#fff" }}>{n || ""}</span>
                  <span style={{ fontSize: 13, fontWeight: 800, lineHeight: 1.15 }}>{TILE_LABEL[stage]}</span>
                  {hint && <span data-testid={`stage-hint-${stage}`} style={{ fontSize: 10.5, color: connected === false || !photoroom ? "#FBBF24" : DIM }}>{hint}</span>}
                </button>
                {stage === STAGE_GEMINI && (
                  <div data-testid="stage-style" role="group" aria-label="House style" style={{ display: "flex", flexDirection: "column", gap: 4, padding: "0 6px 6px", opacity: n ? 1 : 0.45 }}>
                    {LOOKS.filter((l) => concrete || l === "marathon").map((l) => {
                      const blocked = l === "concrete" && (concreteBlocked || checkingPlates);
                      const picked = style === l;
                      return (
                        <button key={l} type="button" data-testid={`stage-style-${l}`} aria-pressed={picked} disabled={blocked} onClick={() => setStyle(l)}
                          style={{ border: picked ? "none" : "1px solid rgba(255,255,255,.16)", borderRadius: 8, height: 30, fontSize: 12, fontWeight: 700, fontFamily: "inherit", cursor: blocked ? "default" : "pointer",
                            background: picked ? (l === "concrete" ? "#E5E5E5" : BLUE) : "transparent", color: blocked ? "rgba(255,255,255,.616)" : picked ? (l === "concrete" ? "#000" : "#160A00") : "#fff" }}>
                          {LOOK_LABEL[l]}
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            );
          })}
        </div>
        {noPlates && (
          <div data-testid="stage-no-plates" style={{ fontSize: 12, color: "#FBBF24", marginTop: 8 }}>
            Concrete has no approved plate yet. <a href="#house-styles/concrete" style={{ color: "#FFC58F" }}>Upload Concrete references first</a> on House Styles.
          </div>
        )}
        {needBlock && (
          <div data-testid="stage-plate-missing" style={{ fontSize: 12, color: "#FBBF24", marginTop: 8 }}>
            {needBlock}{need !== "footwear" && PLATE_LABEL[need] && <> <a href="#house-styles/concrete" style={{ color: "#FFC58F" }}>Open House Styles</a></>}
          </div>
        )}
        {connected === true && (
          <div data-testid="stage-mode-row" style={{ display: "flex", alignItems: "center", gap: 10, marginTop: 10 }}>
            <div style={{ fontSize: 12, color: DIM, flex: "0 0 auto" }}>Photoroom</div>
            {/* The key switch only when there IS a choice (both keys set). No "Trial" wording anywhere (Junid, 3 Dec 2026):
                a photo made on the free key is a photo like any other. */}
            {modes?.trial && modes?.live && <div data-testid="stage-mode" role="group" aria-label="Photoroom key" style={{ display: "flex", flex: "0 0 auto", borderRadius: 9, overflow: "hidden", border: "1px solid rgba(255,255,255,.16)" }}>
              {PHOTOROOM_MODES.map((m) => {
                const off = !modes?.[m];
                const picked = mode === m;
                return (
                  <button key={m} type="button" data-testid={`stage-mode-${m}`} aria-pressed={picked} disabled={off} title={off ? "This key is not set" : undefined} onClick={() => change((c) => setMode(c, m))}
                    style={{ border: "none", padding: "0 12px", height: 30, fontSize: 12, fontWeight: 700, cursor: off ? "default" : "pointer",
                      background: picked ? BLUE : "transparent", color: off ? "rgba(255,255,255,.616)" : picked ? "#160A00" : "#fff" }}>
                    {m === MODE_TRIAL ? "Free key" : "Paid key"}
                  </button>
                );
              })}
            </div>}
            {usage && (
              <div data-testid="stage-usage" style={{ fontSize: 11, color: DIM, minWidth: 0, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
                this month: {[modes?.trial || usage.trial > 0 ? `${usage.trial.toLocaleString("en-ZA")} of ${(usage.trialLimit || TRIAL_MONTHLY_LIMIT).toLocaleString("en-ZA")} free` : null, modes?.live || usage.live > 0 ? `${usage.live.toLocaleString("en-ZA")} paid` : null].filter(Boolean).join(" · ")}
              </div>
            )}
          </div>
        )}
        {/* Said only when it matters: the free key's watermark would be ON the final photo (no Gemini after it). */}
        {trialRun && watermarkStays && (
          <div data-testid="stage-trial-note" style={{ fontSize: 12, color: "#FBBF24", marginTop: 8 }}>
            Photoroom's free key prints its watermark on the photo. Put Gemini after it and Gemini removes it.
          </div>
        )}
        <div data-testid="stage-summary" style={{ fontSize: 13, fontWeight: 700, marginTop: 10, color: count ? "#fff" : "#FBBF24", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
          {count ? summary : "Tap a tile to turn it on"}
        </div>
        <div style={{ display: "flex", gap: 8, marginTop: 10 }}>
          <button type="button" data-testid="stage-cancel" onClick={() => onDone(null)} style={{ flex: "0 0 auto", background: "rgba(140,155,180,.12)", color: "#fff", border: "1px solid rgba(160,175,200,.16)", borderRadius: 14, padding: "0 16px", minHeight: 48, fontWeight: 700, cursor: "pointer" }}>Cancel</button>
          <button type="button" data-testid="stage-go" disabled={!canGo} onClick={go} style={{ flex: 1, minHeight: 48, borderRadius: 14, border: "none", fontSize: 16, fontWeight: 800, cursor: canGo ? "pointer" : "default", background: canGo ? BLUE : "rgba(255,255,255,.08)", color: canGo ? "#160A00" : "rgba(255,255,255,.628)" }}>
            {waiting ? "Checking Photoroom…" : batch > 1 ? `Generate ${batch}` : "Generate"}
          </button>
        </div>
      </div>
    </div>
  );
}

/** { ask, sheet }: ask({ defaultLook, name, need, concrete, photoroom, count }) → Promise<{ look, pipeline } | null>. */
export function useStageAsk({ plateStatus = null, stagesApi = null } = {}) {
  const [req, setReq] = useState(null);
  const reqRef = useRef(null);
  const seq = useRef(0);
  const ask = useCallback((opts = {}) => new Promise((resolve) => {
    if (reqRef.current) reqRef.current.resolve(null); // a second ask replaces the first (the first is cancelled)
    const r = { id: (seq.current += 1), defaultLook: lookOf(opts.defaultLook), name: opts.name || null, need: opts.need || null, concrete: opts.concrete !== false, photoroom: opts.photoroom !== false, count: Number(opts.count) || 1, resolve };
    reqRef.current = r;
    setReq(r);
  }), []);
  const onDone = useCallback((v) => {
    const r = reqRef.current;
    reqRef.current = null;
    setReq(null);
    if (r) r.resolve(v && v.pipeline ? { look: lookOf(v.look), pipeline: normalizePipeline(v.pipeline) } : null);
  }, []);
  // Leaving the screen with the sheet open: nothing is generated.
  useEffect(() => () => { if (reqRef.current) { reqRef.current.resolve(null); reqRef.current = null; } }, []);
  // keyed per request: a request that replaces another opens fresh.
  const sheet = req ? <StageSheet key={req.id} defaultLook={req.defaultLook} name={req.name} need={req.need} concrete={req.concrete} photoroom={req.photoroom} count={req.count} plateStatus={plateStatus} stagesApi={stagesApi} onDone={onDone} /> : null;
  return { ask, sheet };
}
