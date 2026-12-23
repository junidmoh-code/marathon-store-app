// ─── ENGINE of StageAsk.jsx ───
// Moved out of StageAsk.jsx word for word by scripts/diag/newapp/lift.mjs (S145-REDESIGN).
// Made by the lifter: do not edit. The old screen and the new app both run THIS code. The text
// between "@lift" and "@end" is the original; src/engine/lift.test.js proves nothing changed.
// useStageSheetEngine: the photo stages sheet: tiles, house style, Photoroom key, Generate
import { useEffect, useRef, useState } from "react";
import { lookOf, concreteBlockFor } from "../../utils/genLook";
import { STARTING_PIPELINE, STAGE_GEMINI, PHOTOROOM_STAGES, MODE_TRIAL, MODE_LIVE, normalizePipeline, enabledStages, pipelineSummary, usesPhotoroom, modeOf, setMode, setGeminiStyle, tapStage, stageNumbers, STAGE_IRONING, STAGE_GHOST } from "../../../functions/lib/photo-stages.mjs";

/*@lift core1*/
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
}/*@end core1*/

export {
  GEMINI_ONLY,
};

export function useStageSheetEngine({ defaultLook, name = null, need = null, concrete = true, photoroom = true, count: batch = 1, plateStatus = null, stagesApi: givenApi = null, onDone }) {/*@lift useStageSheetEngine*/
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
  };/*@end useStageSheetEngine*/
  return {
    stagesApi, config, setConfig, geminiTapped, tapTile, status, setStatus, plates, setPlates, style, setStyle, noPlates, needBlock, checkingPlates,
    concreteBlocked, connected, change, panel, onKeyDown, rows, modes, run, mode, trialRun, summary, lastOn, watermarkStays, numbers, usage, count,
    waiting, canGo, go,
  };
}
