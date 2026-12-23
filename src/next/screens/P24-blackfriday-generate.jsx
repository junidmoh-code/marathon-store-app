// ─── P24 BLACK FRIDAY: THE PHOTO STAGES SHEET ASKED AT GENERATE (C320, S145-REDESIGN) ───────────────────────
// Generate, Regenerate, "Generate with this box", the long-press Generate and the bulk Generate all go through the
// old card's engine (useBlackFridayEngine): it asks the old hook useStageAsk, which hands back `lookSheet`, the
// request for the sheet. This file draws that request with the kit; every choice in it is the old sheet's own
// logic (useStageSheetEngine, StageAsk.engine.jsx, lifted by P22). P22's own drawing (P22-photos.jsx StageSheet)
// is not exported, so it is drawn here.
// PAID: the sheet's Generate answers the engine, which then starts the paid photo generation (api.generate /
// api.generateNa / the queue). It stays OFF with "Not tested yet" (tested("generate"), P24-blackfriday-parts.jsx).
// Cancel, the tiles, the house style and the Photoroom key only change this sheet: nothing is saved by them.
import React from "react";
import { LOOKS, LOOK_LABEL, PLATE_LABEL } from "../../utils/genLook";
import { TILE_ORDER, STAGE_LABEL, STAGE_GEMINI, STAGE_IRONING, STAGE_GHOST, PHOTOROOM_STAGES, PHOTOROOM_MODES, MODE_TRIAL, TRIAL_MONTHLY_LIMIT, setMode } from "../../../functions/lib/photo-stages.mjs";
import { useStageSheetEngine } from "../../components/shared/StageAsk.engine.jsx";
import { useRoot } from "../engine";
import { useNav } from "../nav";
import { SCREENS } from "../registry";
import { Button, Group, Row, Segmented, Sheet, Warn } from "../kit";
import { NOT_TESTED, tested } from "./P24-blackfriday-parts.jsx";

// The old sheet's tile words (StageAsk.jsx).
const TILE_LABEL = { [STAGE_IRONING]: "Photoroom Ironing", [STAGE_GHOST]: "Photoroom Ghost", [STAGE_GEMINI]: "Gemini" };

/** The sheet, open while the engine waits for an answer. `req`: the engine's `lookSheet` (null when nothing is asked). */
export function BfStageSheet({ req }) {
  return (
    <Sheet open={!!req} onClose={() => req && req.props.onDone(null)} title="Photo Stages" detent="content" label="Photo stages">
      {req && <StageBody key={req.key} {...req.props} />}
    </Sheet>
  );
}

export function StageBody(props) {
  const S = useStageSheetEngine(props), nav = useNav(), app = useRoot();
  const { name, need, concrete, photoroom, count: batch = 1, onDone } = props;
  const ok = tested("generate");
  // The old sheet's link (#house-styles/concrete): nothing is generated, House Styles opens on Concrete.
  const styles = SCREENS["products.settings.styles"] && app?.access?.canOpen?.("products.settings.styles")
    ? () => { onDone(null); nav.push("products.settings.styles", { house: "concrete" }); } : null;
  const usage = S.usage;
  return (
    <div data-testid="stage-ask">
      {name && <div className="nx-t-sub nx-l2 nx-clip" style={{ padding: "0 var(--m-side) 8px" }}>{name}</div>}
      <div data-testid="stage-tiles" style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: 8, padding: "0 var(--m-side)" }}>
        {TILE_ORDER.map((stage) => {
          const pr = PHOTOROOM_STAGES.includes(stage), locked = pr && (!photoroom || S.connected !== true), n = S.numbers[stage] || null;
          const hint = !pr ? null : !photoroom ? "New Arrivals items only" : S.connected === undefined ? "Checking…" : S.connected ? null : "Not connected";
          return (
            <button key={stage} type="button" className="nx-btn nx-btn--grey" data-testid={`stage-tile-${stage}`} data-number={n || ""} aria-pressed={!!n} disabled={locked}
              aria-label={`${STAGE_LABEL[stage]}${n ? `, step ${n}` : ", off"}${hint ? `, ${hint}` : ""}`}
              onClick={() => { if (photoroom) S.change((c) => S.tapTile(c, stage)); }}
              style={{ height: 92, display: "grid", placeItems: "center", gap: 2, padding: 6, whiteSpace: "normal" }}>
              <span className={n ? "nx-t-t3 nx-amber" : "nx-t-t3 nx-l3"} data-testid={`stage-number-${stage}`}>{n || "–"}</span>
              <span className="nx-t-fn" style={{ fontWeight: 600 }}>{TILE_LABEL[stage]}</span>
              {hint && <span className="nx-t-c1 nx-yellow" data-testid={`stage-hint-${stage}`}>{hint}</span>}
            </button>
          );
        })}
      </div>
      <Group header={`${TILE_LABEL[STAGE_GEMINI]}: House Style`}
        footer={S.noPlates ? <span data-testid="stage-no-plates">Concrete has no approved plate yet. Upload Concrete references first on House Styles.</span> : S.needBlock ? <span data-testid="stage-plate-missing">{S.needBlock}</span> : null}>
        <div style={{ padding: "8px var(--m-side)" }} data-testid="stage-style">
          <Segmented label="House style" options={LOOKS.filter((l) => concrete || l === "marathon").map((l) => [l, LOOK_LABEL[l]])} value={S.style}
            onChange={(l) => { if (!(l === "concrete" && (S.concreteBlocked || S.checkingPlates))) S.setStyle(l); }} />
        </div>
        {styles && (S.noPlates || (S.needBlock && need !== "footwear" && PLATE_LABEL[need])) && <Row title="Open House Styles" button onClick={styles} data-testid="stage-open-styles" />}
      </Group>
      {S.connected === true && (
        <Group header="Photoroom" footer={usage ? <span data-testid="stage-usage">This month: {[S.modes?.trial || usage.trial > 0 ? `${usage.trial.toLocaleString("en-ZA")} of ${(usage.trialLimit || TRIAL_MONTHLY_LIMIT).toLocaleString("en-ZA")} free` : null, S.modes?.live || usage.live > 0 ? `${usage.live.toLocaleString("en-ZA")} paid` : null].filter(Boolean).join(" · ")}</span> : null}>
          {S.modes?.trial && S.modes?.live && <div style={{ padding: "8px var(--m-side)" }} data-testid="stage-mode">
            <Segmented label="Photoroom key" options={PHOTOROOM_MODES.map((m) => [m, m === MODE_TRIAL ? "Free Key" : "Paid Key"])} value={S.mode} onChange={(m) => { if (S.modes?.[m]) S.change((c) => setMode(c, m)); }} />
          </div>}
        </Group>
      )}
      <Group footer={S.trialRun && S.watermarkStays ? <span data-testid="stage-trial-note"><Warn text="Photoroom's free key prints its watermark on the photo. Put Gemini after it and Gemini removes it." /></span> : null}>
        <Row title={S.count ? S.summary : "Tap a tile to turn it on"} data-testid="stage-summary" />
      </Group>
      <div style={{ display: "grid", gridTemplateColumns: "auto 1fr", gap: 8, padding: "4px var(--m-side) 16px" }}>
        <Button kind="grey" onClick={() => onDone(null)} data-testid="stage-cancel">Cancel</Button>
        <Button data-act="generate" data-testid="stage-go" disabled={!ok || !S.canGo} onClick={ok ? S.go : undefined}>
          {S.waiting ? "Checking Photoroom…" : batch > 1 ? `Generate ${batch}` : "Generate"}{ok ? "" : ` (${NOT_TESTED})`}
        </Button>
      </div>
    </div>
  );
}
