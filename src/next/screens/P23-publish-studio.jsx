// ─── AI STUDIO ON ONE PUBLISHING PHOTO (S145-REDESIGN, P23 page, lines C321/C322 from P22) ───
// Today: AiStudioCard, opened under the selected photo in MediaStrip (MediaStrip.jsx, "✦ AI Studio").
// Its state, the paid call and the save are the old code, lifted word for word (useAiStudioCardEngine in
// src/components/shopify/AiStudioCard.engine.jsx, lift commit 70cee11c); this file only draws it.
// Two write jobs, both OFF with "Not tested yet", and every handler that reaches them is guarded:
//   studio.generate  PAID (generateProductPhotos): on the NEVER_ON list, so it stays off in every build.
//   studio.use       uploads the result and hands it to onReplace / onAdd.
// Find Box / Upload Box (C322): today's card draws FindBox and UploadBox for a product that has box tools
// (hasBoxTools), with the boxFind callable. Here they are P19's panels (P19-catalogue-box.jsx) with P19's own
// keys, box.find, box.generate (PAID), box.use, box.upload: off with "Not tested yet" until P19's PASSED names
// them. The callable is engine/core's productBoxApi: the same boxFind call, same timeout, as today's card's boxApi.
// Marathon or Concrete (C322): today the engine's look sheet (lookSheet) opens at the Regenerate tap and is drawn
// under the button. It is drawn the same way here, with P22's StageSheet; its Generate is the paid
// studio.generate (NEVER_ON), so the sheet can only open once Generate does: until then an off row says so.
import React from "react";
import { PHOTO_PRESETS, PHOTO_ENGINES, FIX_PRESETS, NOTE_MAX, toggleFix, fixFits, sanitiseNote } from "../../components/shopify/aiStudioCore";
import { LOOK_LABEL } from "../../utils/genLook";
import { useAiStudioCardEngine } from "../../components/shopify/AiStudioCard.engine.jsx";
import { productBoxApi } from "../../engine/core";
import { FindBoxPanel, UploadBoxPanel, hasBoxTools, boxKindOf } from "./P19-catalogue-box.jsx";
import { StageSheet } from "./P22-photos.jsx";
import { Group, Photo, Row, Warn } from "../kit";
import { TextArea } from "../parts";
import { NOT_TESTED, mayWrite } from "./P23-publish.jsx";

/** Jobs that never switch on, whatever PASSED or the build says: they start a paid generation. */
export const NEVER_ON = Object.freeze(["studio.generate"]);
export const mayStudio = (k) => !NEVER_ON.includes(k) && mayWrite(k);
const guard = (k, fn) => (...a) => { if (!mayStudio(k)) return undefined; return fn(...a); };
const untested = (k) => (mayStudio(k) ? undefined : NOT_TESTED);

/** props as today's AiStudioCard: product, node, sourceUrl, photoCount, isPrimary, busy, onReplace, onAdd;
 *  and replaceWarn: the words shown before Replace (P23-publish-studio-use.js, replaceWarning). */
export function StudioCard(props) {
  const { sourceUrl, busy = false, onReplace, onAdd } = props;
  const S = useAiStudioCardEngine(props);
  if (!sourceUrl) return null;
  const off = busy || S.generating || S.saving;
  if (!S.open) return <Row icon="sparkle" title="AI Studio" sub="Re-shoots the selected photo. Nothing changes until you accept it." chevron data-act="ai-studio" disabled={busy} onClick={() => S.setOpen(true)} />;
  const p = S.preset, price = S.price;
  const presetLine = `${p.hint} · ${price === "billed per token" ? "billed per token on OpenAI (rises with quality)" : `about ${String(price).replace("~", "")} an image`}`
    + (S.house ? ` · uses the ${S.isClothing ? "clothing" : "sneaker"} Style Kit references${S.isClothing ? "" : ", plus this product's own box photo if one is saved"}. Manage the references in AI Studio.` : "");
  const c = S.candidate, canUse = mayStudio("studio.use") && (c ? true : false);
  return (
    <>
      <Group header="AI Studio" footer="Regenerate asks Marathon or Concrete. Marathon uses the preset below; Concrete hangs the steamed garment on Concrete's approved fixed plate (about R4, clothing only): the background is never generated. Concrete ignores the note and the fix chips below.">
        <Row title="Close AI Studio" button data-act="ai-studio-close" onClick={S.closeCard} />
      </Group>
      <Group header="Preset" footer={presetLine}>
        {PHOTO_PRESETS.map((x) => <Row key={x.key} title={x.label} check={S.style === x.key} disabled={off} onClick={() => S.setStyle(x.key)} />)}
      </Group>
      {props.product?.id && hasBoxTools(props.product) && (
        <>
          <FindBoxPanel key={`fb-${props.product.id}`} r={{ pid: props.product.id, name: props.product.name }} kind={boxKindOf(props.product)} api={productBoxApi} disabled={S.generating || S.saving} header="Box Photo" />
          <Group><UploadBoxPanel key={`ub-${props.product.id}`} pid={props.product.id} kind={boxKindOf(props.product)} api={productBoxApi} disabled={S.generating || S.saving} /></Group>
        </>
      )}
      {!S.house && (
        <Group header="Which AI">
          {PHOTO_ENGINES.map(([v, label, hint]) => <Row key={v} title={label} sub={hint} check={S.engine === v} disabled={off} onClick={() => S.setEngine(v)} />)}
        </Group>
      )}
      {/* Today's fix chips, one kit Row each (a check when on). A chip that will not fit is off and says why, as today's title does. */}
      <Group header="What Needs Fixing? Tap Any">
        {FIX_PRESETS.map(([label, instr]) => {
          const on = S.note.includes(instr), fits = fixFits(S.note, instr);
          return <Row key={label} title={label} check={on} aria-pressed={on} data-act="ai-fix" disabled={off || !fits}
            sub={fits ? undefined : `No room left: the instruction is capped at ${NOTE_MAX} characters. Untick one, or shorten what you typed.`}
            onClick={() => S.setNote((n) => toggleFix(n, instr))} />;
        })}
      </Group>
      <Group footer={`${sanitiseNote(S.note).length}/${NOTE_MAX} · goes to the image model only, never to Shopify`}>
        <TextArea label="Or tell it exactly what you want" value={S.note} disabled={off} max={NOTE_MAX} rows={2}
          placeholder="e.g. shoot it straight on, laces tucked in, keep the sole cream" onChange={(t) => S.setNote(t.slice(0, NOTE_MAX))} />
      </Group>
      {S.showWearCheck && <Group><Row icon={null} title={<Warn text={`Graded “${props.node?.condition}”. The description tells the customer those marks are there. The AI is instructed to leave every scuff, scratch and worn edge exactly as photographed, but it is an instruction, not a guarantee. Compare the marks against the original before accepting.`} />} /></Group>}
      {/* The card's message (msg / err) is this group's footer, where Generate's result lands. */}
      <Group footer={S.err ? <span role="status" className="nx-red">{S.err}</span> : S.msg ? <span role="status" className="nx-green">{S.msg}</span> : null}>
        <Row title="Marathon or Concrete" sub="Asked when you Generate: off until Generate is tested" disabled />
        <Row icon="sparkle" button data-act="ai-generate" disabled={off || !mayStudio("studio.generate")} onClick={guard("studio.generate", S.generate)}
          title={S.generating ? `Generating${S.lastLook ? `: ${LOOK_LABEL[S.lastLook]}` : ""}… (this takes a while)` : `Regenerate: Marathon ${p.label.toLowerCase()} (${price}) or Concrete`}
          sub={untested("studio.generate")} />
      </Group>
      <StageSheet req={S.lookSheet} job="studio.generate" />
      {c && (
        <Group header="Compare" footer="Check the product itself, not the background: the item a customer receives has to be the item in this picture. If a logo, a colour, a shape or a design detail has changed, throw it away. Wear is part of the item, not a fault in the photo: if a scuff, scratch or worn edge has been tidied away, that is a reason to reject it too, on either preset, and whatever the grade says.">
          <Row icon={null} title="The photo now" right={<Photo src={c.sourceUrl} size={120} icon="photos" />} />
          <Row icon={null} title={`Generated${c.houseStyle ? ` · ${LOOK_LABEL[c.houseStyle]}` : ""}`} right={<Photo src={c.proposedUrl} size={120} icon="photos" />} />
          {c.blurred && <Row icon={null} title={<Warn text="Blurred bottom. Look at the bottom of this photo before you use it." />} />}
          <Row title="Throw Away" button disabled={S.saving} data-act="ai-throw" onClick={() => S.setCandidate(null)} />
          <Row title={S.saving ? "Saving…" : "Add as Another Photo"} button sub={untested("studio.use")} data-act="ai-add" disabled={S.saving || !canUse || !onAdd} onClick={guard("studio.use", () => S.useIt("add"))} />
          {props.replaceWarn && <Row icon={null} data-act="ai-replace-warn" title={<Warn text={props.replaceWarn} />} />}
          <Row title={S.saving ? "Saving…" : "Use Instead of This One"} button sub={untested("studio.use")} data-act="ai-replace" disabled={S.saving || !canUse || !onReplace} onClick={guard("studio.use", () => S.useIt("replace"))} />
        </Group>
      )}
    </>
  );
}
