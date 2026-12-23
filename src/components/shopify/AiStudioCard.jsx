// ─── AI STUDIO, ON THE SHOPIFY PRODUCT PAGE ──────────────────────────────────
// The photo regenerator that lives in the AI Studio view, brought to the photo
// the reviewer is actually about to publish. Same two presets, same fix chips,
// same free-text instruction, same Cloud Function — the shared vocabulary and
// call-shaping are in aiStudioCore.js so neither surface can drift from the
// other. What is local to this file is the chrome: this page is built from
// stock/ui.js tokens and AI Studio is not.
//
// It REPLACES the "Clean background" action that used to sit in the photo
// strip's chip row. That action was safe and it was honest — the pixel gate
// discarded anything where the model had redrawn the product — but on real
// shop photographs it discarded everything, because a backdrop swap on a
// racked photo IS a re-render and a re-render never survives a pixel
// comparison. A tool that correctly produces nothing is not a tool.
//
// ── THE ONE RULE THIS CARD IS BUILT AROUND ───────────────────────────────────
// Nothing generated is used until Junid has seen it and said so. The function
// writes the new image to its OWN Storage object and records a proposal; it
// never edits the product, never edits the publishing set, never overwrites or
// deletes an original. This card shows the result beside the photo it was made
// from and then waits. Accepting uploads ANOTHER new object into the product's
// publishing folder with `derivedFrom` recording where it came from, and only
// then changes the publishing list. Every original survives in Storage, in the
// product record, and — if the reviewer chooses "Add as another photo" —
// in the publishing set too.
//
// ── THE FREE TEXT NEVER REACHES SHOPIFY ──────────────────────────────────────
// The instruction box feeds the image model's prompt and nothing else. The
// fields that DO travel to Shopify are the alt text (the cleaned listing name,
// which goes through the trigger validator on this same page) and the file
// name (a generated id — `gen_<ts>_<rand>.jpg` — never any typed text). So a
// brand word typed here cannot reach the storefront through this path, and
// aiStudioCore.test.js pins that.
import React, { useEffect, useRef, useState } from "react";
import { httpsCallable } from "firebase/functions";
import { functions } from "../../firebase";
import { FONT, GRAY, RED, AMBER, BLUE_L, GREEN, bBlue, bGray, bGreen, tabOn, tabOff, input as inputStyle } from "../stock/ui";
import { uploadPublishPhoto } from "./photoTools";
import { useStageAsk } from "../shared/StageAsk";
import FindBox, { UploadBox, hasBoxTools, boxKindOf } from "../shared/FindBox";

// FIND BOX / UPLOAD BOX (S38-BOXFIX): the box a sneaker's house photo is made with (functions/boxFinder).
const boxApi = { boxFind: async (data) => (await httpsCallable(functions, "boxFind", { timeout: 30_000 })(data)).data };
import { startLookFor, concreteCapable, MARATHON_ONLY_NOTE, LOOK_LABEL, concretePlateNeed } from "../../utils/genLook";
import { concretePlateStatus } from "../../utils/concretePlateStatus";
import { sha256OfBlob } from "./sha256";
import { APP_STORAGE_PREFIX } from "./shopifyPublishStore";
import { MAX_PUBLISH_PHOTOS } from "./publishShared";
import {
  PHOTO_PRESETS, PHOTO_ENGINES, FIX_PRESETS, NOTE_MAX, STYLE_HOUSE, STYLE_WHITE,
  toggleFix, fixFits, sanitiseNote, buildGenerateRequest, readGenerateResult,
  resolveEngine, priceLabelFor, gradeAdmitsWear,
} from "./aiStudioCore";
/*@engine*/
import {
  useAiStudioCardEngine,
} from "./AiStudioCard.engine.jsx";
/*@engine end*/

const SECTION_LABEL = {
  fontSize: 10.5, letterSpacing: ".14em", textTransform: "uppercase",
  color: GRAY, fontWeight: 700,
};
/*@lifted core1: generateCall, inFlight (AiStudioCard.engine.jsx)*/

/**
 * @param product      the product record (needs `id`; `category`/`productType`
 *                     decide the house template and which engine Auto picks)
 * @param node         the /shopify_publish body — read only for the condition
 *                     grade, so the card can ask for a closer look on the two
 *                     grades that promise the customer visible marks
 * @param sourceUrl    the publishing photo the reviewer has selected — the
 *                     image to re-shoot, and the one the result is compared to
 * @param photoCount   how many photos the publishing set already holds, so
 *                     "Add as another photo" can be refused at the cap rather
 *                     than failing after a paid generation
 * @param busy         the parent strip is mid-write
 * @param onReplace    (newUrl, sourceUrl) => Promise<boolean> — swap this slot
 * @param onAdd        (newUrl) => Promise<boolean> — append, keeping the original
 * @param isPrimary    the selected slot is the PRIMARY photo — replacing it
 *                     also changes the product's photo in the app (26 Sep)
 */
export default function AiStudioCard({ product, node = null, sourceUrl, photoCount = 0, isPrimary = false, busy = false, onReplace, onAdd }) {/*@lifted useAiStudioCardEngine (AiStudioCard.engine.jsx)*/
  const {
    open, setOpen, style, setStyle, lookSheet, lastLook, engine, setEngine, note, setNote, generating, saving, err, msg, candidate, setCandidate, house,
    preset, isClothing, price, showWearCheck, closeCard, generate, useIt,
  } = useAiStudioCardEngine({ product, node, sourceUrl, photoCount, isPrimary, busy, onReplace, onAdd });/*@back*/

  const chip = (label, on, onClick, key) => (
    <button key={key ?? label} type="button" disabled={busy || generating || saving} onClick={onClick}
      style={{ ...(on ? tabOn : tabOff), padding: "5px 11px", fontSize: "0.68rem" }}>
      {on ? "✓ " : ""}{label}
    </button>
  );

  if (!sourceUrl) return null;

  if (!open) {
    return (
      <button type="button" disabled={busy} onClick={() => setOpen(true)}
        style={{ ...tabOff, padding: "4px 9px", fontSize: "0.66rem" }}>
        ✦ AI Studio
      </button>
    );
  }

  return (
    <div style={{ width: "100%", marginTop: 8, border: "1px solid rgba(74,127,255,.28)", borderRadius: 13,
                  background: "rgba(74,127,255,.05)", padding: "13px 13px 14px", fontFamily: FONT }}>
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 11 }}>
        <div>
          <div style={{ fontSize: 10.5, fontWeight: 800, letterSpacing: ".12em", color: BLUE_L }}>✦ AI STUDIO</div>
          <div style={{ fontSize: 10.5, color: GRAY, marginTop: 2 }}>
            Re-shoots the selected photo. Nothing changes until you accept it.
          </div>
        </div>
        <button type="button" onClick={closeCard} aria-label="Close AI Studio"
          style={{ ...tabOff, padding: "3px 10px", fontSize: "0.72rem" }}>×</button>
      </div>

      <div style={{ fontSize: 10.5, color: GRAY, marginBottom: 11, lineHeight: 1.5 }}>
        Regenerate asks Marathon or Concrete. Marathon uses the preset below; Concrete hangs the steamed garment on
        Concrete's approved fixed plate (about R4, clothing only) — the background is never generated. Concrete ignores the
        note and the fix chips below.
      </div>
      <div style={SECTION_LABEL}>Preset</div>
      <div style={{ display: "flex", gap: 6, margin: "6px 0 3px" }}>
        {PHOTO_PRESETS.map((p) => chip(p.label, style === p.key, () => setStyle(p.key), p.key))}
      </div>
      <div style={{ fontSize: 10, color: GRAY, marginBottom: 11 }}>
        {preset.hint} · {price === "billed per token" ? "billed per token on OpenAI (rises with quality)" : `about ${price.replace("~", "")} an image`}
        {house && (
          <> · uses the {isClothing ? "clothing" : "sneaker"} Style Kit references
            {isClothing ? "" : ", plus this product's own box photo if one is saved"}.
            Manage the references in AI Studio.</>
        )}
      </div>

      {product && product.id && hasBoxTools(product) && (
        <div data-testid="aistudio-boxtools" style={{ display: "flex", gap: 6, flexWrap: "wrap", alignItems: "center", margin: "0 0 11px" }}>
          <FindBox key={`fb-${product.id}`} r={{ pid: product.id, name: product.name }} kind={boxKindOf(product)} api={boxApi} disabled={generating || saving} style={{ ...tabOff, padding: "4px 9px", fontSize: "0.7rem" }} />
          <UploadBox key={`ub-${product.id}`} pid={product.id} kind={boxKindOf(product)} api={boxApi} disabled={generating || saving} style={{ ...tabOff, padding: "4px 9px", fontSize: "0.7rem" }} />
        </div>
      )}
      {!house && (
        <>
          <div style={SECTION_LABEL}>Which AI</div>
          <div style={{ display: "flex", gap: 6, margin: "6px 0 11px" }}>
            {PHOTO_ENGINES.map(([val, label, hint]) =>
              chip(`${label} · ${hint}`, engine === val, () => setEngine(val), val))}
          </div>
        </>
      )}

      <div style={SECTION_LABEL}>What needs fixing <span style={{ letterSpacing: 0, textTransform: "none", fontWeight: 500 }}>— tap any</span></div>
      <div style={{ display: "flex", flexWrap: "wrap", gap: 5, margin: "6px 0 11px" }}>
        {/* A chip that will not fit is DIMMED and disabled rather than offered.
            toggleFix refuses to truncate an instruction, so without this the
            tap would silently do nothing and never tick — which reads as a
            broken button, not as "the box is full". */}
        {FIX_PRESETS.map(([label, instr]) => {
          const on = note.includes(instr);
          const fits = fixFits(note, instr);
          return (
            <button key={label} type="button"
              disabled={busy || generating || saving || !fits}
              title={fits ? undefined : `No room left — the instruction is capped at ${NOTE_MAX} characters. Untick one, or shorten what you typed.`}
              onClick={() => setNote((n) => toggleFix(n, instr))}
              style={{ ...(on ? tabOn : tabOff), padding: "5px 11px", fontSize: "0.68rem",
                       opacity: fits ? 1 : 0.4, cursor: fits ? "pointer" : "not-allowed" }}>
              {on ? "✓ " : ""}{label}
            </button>
          );
        })}
      </div>

      <div style={SECTION_LABEL}>Or tell it exactly what you want</div>
      <textarea
        value={note}
        disabled={busy || generating || saving}
        onChange={(e) => setNote(e.target.value.slice(0, NOTE_MAX))}
        maxLength={NOTE_MAX}
        rows={2}
        placeholder="e.g. shoot it straight on, laces tucked in, keep the sole cream"
        style={{ ...inputStyle, width: "100%", boxSizing: "border-box", marginTop: 6,
                 fontSize: "0.8rem", resize: "vertical", fontFamily: FONT,
                 border: note.trim() ? "1px solid rgba(74,127,255,.5)" : inputStyle.border }} />
      <div style={{ fontSize: 9.5, color: GRAY, marginTop: 3 }}>
        {sanitiseNote(note).length}/{NOTE_MAX} · goes to the image model only — never to Shopify
      </div>

      {showWearCheck && (
        <div style={{ marginTop: 11, padding: "9px 11px", borderRadius: 10,
                      background: "rgba(251,191,36,.09)", border: "1px solid rgba(251,191,36,.4)",
                      fontSize: 10.5, color: AMBER, lineHeight: 1.5 }}>
          ⚠ Graded <strong>“{node.condition}”</strong> — the description tells the customer those marks
          are there. The AI is instructed to leave every scuff, scratch and worn edge exactly as
          photographed, but it is an instruction, not a guarantee. Compare the marks against the
          original before accepting.
        </div>
      )}

      <button type="button" disabled={busy || generating || saving} onClick={generate}
        style={{ ...bBlue, padding: "9px 14px", fontSize: "0.76rem", marginTop: 11,
                 opacity: generating ? 0.55 : 1, cursor: generating ? "wait" : "pointer" }}>
        {generating ? `Generating${lastLook ? ` — ${LOOK_LABEL[lastLook]}` : ""}… (this takes a while)` : `✦ Regenerate — Marathon ${preset.label.toLowerCase()} (${price}) or Concrete`}
      </button>

      {lookSheet}

      {candidate && (
        <div style={{ marginTop: 12 }}>
          <div style={{ display: "flex", gap: 8 }}>
            <div style={{ flex: 1, minWidth: 0 }}>
              <div style={{ ...SECTION_LABEL, fontSize: 9.5, marginBottom: 3 }}>The photo now</div>
              <img src={candidate.sourceUrl} alt="" style={{ width: "100%", borderRadius: 9, background: "rgba(255,255,255,.08)" }} />
            </div>
            <div style={{ flex: 1, minWidth: 0 }}>
              <div style={{ ...SECTION_LABEL, fontSize: 9.5, marginBottom: 3, color: BLUE_L }}>Generated{candidate.houseStyle ? <span data-testid="candidate-house"> · {LOOK_LABEL[candidate.houseStyle]}</span> : null}</div>
              <img src={candidate.proposedUrl} alt="" style={{ width: "100%", borderRadius: 9, background: "rgba(255,255,255,.08)" }} />
            </div>
          </div>
          {candidate.blurred && <div data-testid="candidate-blurred" style={{ background: "#F59E0B", color: "#000", borderRadius: 8, padding: "6px 9px", fontSize: 11, fontWeight: 700, marginTop: 6 }}>Blurred bottom: look at the bottom of this photo before you use it.</div>}
          <div style={{ fontSize: 10, color: GRAY, marginTop: 6, lineHeight: 1.45 }}>
            Check the product itself, not the background: the item a customer receives has to be the
            item in this picture. If a logo, a colour, a shape or a design detail has changed, throw it
            away. Wear is part of the item, not a fault in the photo: if a scuff, scratch or worn edge
            has been tidied away, that is a reason to reject it too — on either preset, and whatever
            the grade says.
          </div>
          <div style={{ display: "flex", flexWrap: "wrap", gap: 6, marginTop: 7 }}>
            <button type="button" disabled={saving} onClick={() => setCandidate(null)}
              style={{ ...bGray, padding: "7px 11px", fontSize: "0.72rem" }}>Throw away</button>
            <button type="button" disabled={saving} onClick={() => useIt("add")}
              style={{ ...bGreen, padding: "7px 11px", fontSize: "0.72rem" }}>
              {saving ? "Saving…" : "Add as another photo"}
            </button>
            <button type="button" disabled={saving} onClick={() => useIt("replace")}
              style={{ ...bBlue, padding: "7px 11px", fontSize: "0.72rem" }}>
              {saving ? "Saving…" : "Use instead of this one"}
            </button>
          </div>
        </div>
      )}

      {msg && <div style={{ fontSize: 10.5, color: candidate ? BLUE_L : GREEN, marginTop: 8, fontWeight: 600 }}>{msg}</div>}
      {err && <div style={{ fontSize: 11, color: RED, fontWeight: 700, marginTop: 8 }}>{err}</div>}
    </div>
  );
}
