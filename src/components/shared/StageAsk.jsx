// ── THE STAGE SHEET, AT THE TAP (Junid, 2 Dec 2026) ───────────────────────────
// Generate / Regenerate opens ONE compact sheet: three rows — Gemini, Photoroom Ironing, Photoroom Ghost Mannequin —
// each with a switch, its name and a drag handle (and up/down arrows), one line saying the order that will run
// ("Ironing → Gemini → Ghost") and one Generate button. Whatever is on runs in the order shown, each stage feeding
// the next (functions/lib/photo-stages.mjs — the same pipeline value the server runs).
//
// The house style lives INSIDE the Gemini row (Marathon | Concrete): it starts on the product's own style as before
// (its last photo's house, else its division), Concrete is offered only for a product that has a Concrete plate and
// is blocked — with what is missing — while that plate is not approved. This sheet replaces the Marathon / Concrete
// chooser (LookAsk.jsx) wherever the pipeline runs.
//
// It opens as he left it: his last toggles and order (stagesApi — this device at once, the server behind it).
// Photoroom's rows say "Photoroom not connected" and stay off until its key is set on the server.
//
//   const { ask, sheet } = useStageAsk({ plateStatus, stagesApi });
//   const pick = await ask({ defaultLook, name, need, concrete });   // { look, pipeline } | null (cancelled)
//   … render {sheet} once in the screen.
import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { LOOKS, LOOK_LABEL, lookOf, concreteBlockFor, PLATE_LABEL } from "../../utils/genLook";
import {
  STARTING_PIPELINE, STAGE_GEMINI, STAGE_LABEL, PHOTOROOM_STAGES, PHOTOROOM_MODES, MODE_LABEL, MODE_TRIAL, MODE_LIVE, TRIAL_MONTHLY_LIMIT,
  normalizePipeline, enabledStages, pipelineSummary, usesPhotoroom, modeOf, setMode,
  moveStage, setStageEnabled, setGeminiStyle,
} from "../../../functions/lib/photo-stages.mjs";

const BLUE = "#4A7FFF";
const DIM = "rgba(255,255,255,.55)";
const ROW_H = 56;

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

function Switch({ on, disabled, onChange, label, testid }) {
  return (
    <button type="button" role="switch" aria-checked={on} aria-label={label} data-testid={testid} disabled={disabled} onClick={() => onChange(!on)}
      style={{ flex: "0 0 auto", width: 44, height: 26, borderRadius: 13, border: "none", padding: 0, position: "relative", cursor: disabled ? "default" : "pointer",
        background: on ? BLUE : "rgba(255,255,255,.16)", opacity: disabled ? 0.45 : 1, transition: "background .15s" }}>
      <span style={{ position: "absolute", top: 3, left: on ? 21 : 3, width: 20, height: 20, borderRadius: 10, background: "#fff", transition: "left .15s" }} />
    </button>
  );
}

const arrow = (disabled) => ({ width: 30, height: 30, borderRadius: 8, border: "1px solid rgba(255,255,255,.14)", background: "transparent", color: disabled ? "rgba(255,255,255,.2)" : "#fff", fontSize: 12, padding: 0, cursor: disabled ? "default" : "pointer" });

export function StageSheet({ defaultLook, name = null, need = null, concrete = true, plateStatus = null, stagesApi = null, onDone }) {
  // His last pipeline on this device (else the starting layout: Ironing → Gemini, Ghost off, Trial); the server's copy fills in a new device.
  const local = useMemo(() => { try { return stagesApi?.local?.() || null; } catch { return null; } }, [stagesApi]);
  const [config, setConfig] = useState(() => normalizePipeline(local || STARTING_PIPELINE));
  const touched = useRef(false);
  const [status, setStatus] = useState(undefined);   // undefined = checking Photoroom; { connected }
  const [plates, setPlates] = useState(undefined);   // undefined = checking, null = unknown
  const [style, setStyle] = useState(concrete ? lookOf(defaultLook) : "marathon");
  const [dragging, setDragging] = useState(null);
  const rowEls = useRef({});

  useEffect(() => {
    let alive = true;
    const none = { connected: false, modes: { trial: false, live: false }, usage: null };
    if (!stagesApi?.status) { setStatus(none); return undefined; }
    Promise.resolve().then(() => stagesApi.status()).then(
      (s) => {
        if (!alive) return;
        const modes = { trial: s?.modes?.trial === true, live: s?.modes?.live === true };
        setStatus({ connected: modes.trial || modes.live, modes, usage: s?.usage || null });
        if (!local && !touched.current && s?.config) setConfig(normalizePipeline(s.config));
      },
      () => { if (alive) setStatus(none); },
    );
    return () => { alive = false; };
  }, [stagesApi, local]);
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
  // A new device (nothing kept here yet): his saved layout is on its way — the rows wait for it rather than let a
  // tap on the starting layout overwrite what he saved.
  const loadingPrefs = !local && status === undefined;
  const change = (next) => { if (loadingPrefs) return; touched.current = true; setConfig(next); };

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
  const isOn = (s) => s.enabled && (!PHOTOROOM_STAGES.includes(s.stage) || connected === true);
  const modes = status ? status.modes : null;
  const run = effectivePipeline(config, { modes, style });
  const mode = effectiveMode(config, modes);
  // A TRIAL run: Photoroom on the sandbox key — watermarked, for judging only.
  const trialRun = usesPhotoroom(run) && mode === MODE_TRIAL;
  const summary = pipelineSummary(run);
  const usage = status?.usage || null;
  const count = enabledStages(run).length;
  // Photoroom switched on but its answer not in yet: wait for it rather than silently dropping those stages.
  const waiting = connected === undefined && rows.some((s) => s.enabled && PHOTOROOM_STAGES.includes(s.stage));
  const canGo = count > 0 && !waiting && !loadingPrefs && !(checkingPlates && style === "concrete");

  const go = () => {
    if (!canGo) return;
    // Kept as he left it — HIS toggles and order (not what could run just now: a moment with Photoroom unreachable
    // must not wipe his Photoroom rows). The house style is the product's own each time, so it is not kept.
    try { stagesApi?.save?.(config); } catch { /* keeping it never blocks the photo */ }
    onDone({ look: style, pipeline: run });
  };

  // Drag a row by its handle: it takes the place of the row the finger is over.
  const onDragMove = (e) => {
    if (!dragging) return;
    const from = rows.findIndex((s) => s.stage === dragging);
    const to = rows.findIndex((s) => { const el = rowEls.current[s.stage]; const b = el?.getBoundingClientRect?.(); return !!b && e.clientY >= b.top && e.clientY < b.bottom; });
    if (from >= 0 && to >= 0 && to !== from) change(moveStage(config, from, to));
  };
  const endDrag = () => setDragging(null);

  return (
    <div data-testid="stage-ask" role="dialog" aria-modal="true" aria-label="Photo stages" onClick={() => onDone(null)} onKeyDown={onKeyDown}
      style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,.6)", display: "flex", alignItems: "flex-end", justifyContent: "center", zIndex: 90 }}>
      <div ref={panel} tabIndex={-1} onClick={(e) => e.stopPropagation()} style={{ outline: "none", background: "#151924", border: "1px solid rgba(255,255,255,.12)", width: "100%", maxWidth: 520, padding: 16, borderRadius: "16px 16px 0 0", paddingBottom: "max(16px, env(safe-area-inset-bottom))", color: "#fff", fontFamily: "inherit" }}>
        <div style={{ display: "flex", alignItems: "baseline", gap: 8 }}>
          <div style={{ fontSize: 15, fontWeight: 800, flex: "0 0 auto" }}>Photo stages</div>
          {name && <div style={{ fontSize: 12, color: DIM, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis", minWidth: 0 }}>{name}</div>}
        </div>
        <div style={{ marginTop: 10, borderRadius: 12, border: "1px solid rgba(255,255,255,.1)", overflow: "hidden" }}>
          {rows.map((s, i) => {
            const pr = PHOTOROOM_STAGES.includes(s.stage);
            const locked = pr && connected !== true;
            const on = isOn(s);
            const hint = pr ? (connected === undefined ? "Checking Photoroom…" : connected ? null : "Photoroom not connected") : null;
            return (
              <div key={s.stage} data-testid={`stage-row-${s.stage}`} data-on={on ? "1" : "0"} ref={(el) => { rowEls.current[s.stage] = el; }}
                style={{ display: "flex", alignItems: "center", gap: 10, minHeight: ROW_H, padding: "0 8px 0 12px", borderTop: i ? "1px solid rgba(255,255,255,.08)" : "none",
                  background: dragging === s.stage ? "rgba(74,127,255,.14)" : "transparent" }}>
                <Switch on={on} disabled={locked} label={STAGE_LABEL[s.stage]} testid={`stage-toggle-${s.stage}`} onChange={(v) => change(setStageEnabled(config, s.stage, v))} />
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ fontSize: 14, fontWeight: 700, color: on ? "#fff" : DIM, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{STAGE_LABEL[s.stage]}</div>
                  {hint && <div data-testid={`stage-hint-${s.stage}`} style={{ fontSize: 11, color: connected === false ? "#FBBF24" : DIM }}>{hint}</div>}
                </div>
                {s.stage === STAGE_GEMINI && (
                  <div data-testid="stage-style" role="group" aria-label="House style" style={{ display: "flex", flex: "0 0 auto", borderRadius: 9, overflow: "hidden", border: "1px solid rgba(255,255,255,.16)", opacity: on ? 1 : 0.45 }}>
                    {LOOKS.filter((l) => concrete || l === "marathon").map((l) => {
                      const blocked = l === "concrete" && (concreteBlocked || checkingPlates);
                      const picked = style === l;
                      return (
                        <button key={l} type="button" data-testid={`stage-style-${l}`} aria-pressed={picked} disabled={blocked} onClick={() => setStyle(l)}
                          style={{ border: "none", padding: "0 10px", height: 30, fontSize: 12, fontWeight: 700, cursor: blocked ? "default" : "pointer",
                            background: picked ? (l === "concrete" ? "#E5E5E5" : BLUE) : "transparent", color: blocked ? "rgba(255,255,255,.3)" : picked ? (l === "concrete" ? "#000" : "#fff") : "#fff" }}>
                          {LOOK_LABEL[l]}
                        </button>
                      );
                    })}
                  </div>
                )}
                <div style={{ display: "flex", gap: 4, flex: "0 0 auto" }}>
                  <button type="button" data-testid={`stage-up-${s.stage}`} aria-label={`Move ${STAGE_LABEL[s.stage]} up`} disabled={i === 0} onClick={() => change(moveStage(config, i, i - 1))} style={arrow(i === 0)}>▲</button>
                  <button type="button" data-testid={`stage-down-${s.stage}`} aria-label={`Move ${STAGE_LABEL[s.stage]} down`} disabled={i === rows.length - 1} onClick={() => change(moveStage(config, i, i + 1))} style={arrow(i === rows.length - 1)}>▼</button>
                </div>
                <div data-testid={`stage-handle-${s.stage}`} aria-hidden="true"
                  onPointerDown={(e) => { e.currentTarget.setPointerCapture?.(e.pointerId); setDragging(s.stage); }}
                  onPointerMove={onDragMove} onPointerUp={endDrag} onPointerCancel={endDrag}
                  style={{ flex: "0 0 auto", width: 28, height: ROW_H, display: "flex", alignItems: "center", justifyContent: "center", color: DIM, fontSize: 18, cursor: "grab", touchAction: "none", userSelect: "none" }}>⠿</div>
              </div>
            );
          })}
        </div>
        {noPlates && (
          <div data-testid="stage-no-plates" style={{ fontSize: 12, color: "#FBBF24", marginTop: 8 }}>
            Concrete has no approved plate yet. <a href="#house-styles/concrete" style={{ color: "#8FB0FF" }}>Upload Concrete references first</a> on House Styles.
          </div>
        )}
        {needBlock && (
          <div data-testid="stage-plate-missing" style={{ fontSize: 12, color: "#FBBF24", marginTop: 8 }}>
            {needBlock}{need !== "footwear" && PLATE_LABEL[need] && <> <a href="#house-styles/concrete" style={{ color: "#8FB0FF" }}>Open House Styles</a></>}
          </div>
        )}
        {connected === true && (
          <div data-testid="stage-mode-row" style={{ display: "flex", alignItems: "center", gap: 10, marginTop: 10 }}>
            <div style={{ fontSize: 12, color: DIM, flex: "0 0 auto" }}>Photoroom</div>
            <div data-testid="stage-mode" role="group" aria-label="Photoroom key" style={{ display: "flex", flex: "0 0 auto", borderRadius: 9, overflow: "hidden", border: "1px solid rgba(255,255,255,.16)" }}>
              {PHOTOROOM_MODES.map((m) => {
                const off = !modes?.[m];
                const picked = mode === m;
                return (
                  <button key={m} type="button" data-testid={`stage-mode-${m}`} aria-pressed={picked} disabled={off} title={off ? `${MODE_LABEL[m]} key not set` : undefined} onClick={() => change(setMode(config, m))}
                    style={{ border: "none", padding: "0 12px", height: 30, fontSize: 12, fontWeight: 700, cursor: off ? "default" : "pointer",
                      background: picked ? (m === MODE_TRIAL ? "#FBBF24" : BLUE) : "transparent", color: off ? "rgba(255,255,255,.3)" : picked ? (m === MODE_TRIAL ? "#000" : "#fff") : "#fff" }}>
                    {MODE_LABEL[m]}
                  </button>
                );
              })}
            </div>
            {usage && (
              <div data-testid="stage-usage" style={{ fontSize: 11, color: DIM, minWidth: 0, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
                This month: Trial {usage.trial.toLocaleString("en-ZA")} / {(usage.trialLimit || TRIAL_MONTHLY_LIMIT).toLocaleString("en-ZA")} · Live {usage.live.toLocaleString("en-ZA")}
              </div>
            )}
          </div>
        )}
        {trialRun && (
          <div data-testid="stage-trial-note" style={{ fontSize: 12, color: "#FBBF24", marginTop: 8 }}>
            Trial — for judging only. Photoroom's watermark is on its photos; the result can't be used on a product.
          </div>
        )}
        <div data-testid="stage-summary" style={{ fontSize: 13, fontWeight: 700, marginTop: 10, color: count ? "#fff" : "#FBBF24", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
          {count ? `${summary}${trialRun ? " · TRIAL" : ""}` : "Turn on at least one stage"}
        </div>
        <div style={{ display: "flex", gap: 8, marginTop: 10 }}>
          <button type="button" data-testid="stage-cancel" onClick={() => onDone(null)} style={{ flex: "0 0 auto", background: "transparent", color: "rgba(255,255,255,.7)", border: "1px solid rgba(255,255,255,.14)", borderRadius: 12, padding: "0 16px", minHeight: 48, fontWeight: 700, cursor: "pointer" }}>Cancel</button>
          <button type="button" data-testid="stage-go" disabled={!canGo} onClick={go} style={{ flex: 1, minHeight: 48, borderRadius: 12, border: "none", fontSize: 16, fontWeight: 800, cursor: canGo ? "pointer" : "default", background: canGo ? BLUE : "rgba(255,255,255,.08)", color: canGo ? "#fff" : "rgba(255,255,255,.4)" }}>
            {waiting || loadingPrefs ? "Checking Photoroom…" : "Generate"}
          </button>
        </div>
      </div>
    </div>
  );
}

/** { ask, sheet }: ask({ defaultLook, name, need, concrete }) → Promise<{ look, pipeline } | null>. */
export function useStageAsk({ plateStatus = null, stagesApi = null } = {}) {
  const [req, setReq] = useState(null);
  const reqRef = useRef(null);
  const seq = useRef(0);
  const ask = useCallback((opts = {}) => new Promise((resolve) => {
    if (reqRef.current) reqRef.current.resolve(null); // a second ask replaces the first (the first is cancelled)
    const r = { id: (seq.current += 1), defaultLook: lookOf(opts.defaultLook), name: opts.name || null, need: opts.need || null, concrete: opts.concrete !== false, resolve };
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
  const sheet = req ? <StageSheet key={req.id} defaultLook={req.defaultLook} name={req.name} need={req.need} concrete={req.concrete} plateStatus={plateStatus} stagesApi={stagesApi} onDone={onDone} /> : null;
  return { ask, sheet };
}
