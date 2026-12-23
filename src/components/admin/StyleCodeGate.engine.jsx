// ─── ENGINE of StyleCodeGate.jsx ───
// Moved out of StyleCodeGate.jsx word for word by scripts/diag/newapp/lift.mjs (S145-REDESIGN).
// Made by the lifter: do not edit. The old screen and the new app both run THIS code. The text
// between "@lift" and "@end" is the original; src/engine/lift.test.js proves nothing changed.
// useStyleCodeGateEngine: the style code gate: read or type the code, look it up, and decide add stock or a new product
// makeBypassConfirm: Add Product: a shoe added without a style code, its exemption recorded
// makeNewColourway: Add Product: a new colourway of a style code another product holds
import { useState } from "react";
import { httpsCallable } from "firebase/functions";
import { functions } from "../../firebase";
import { normaliseStyleCode, formatStyleCodeForDisplay, isKnownStyleCodeFormat } from "../../utils/styleCode";
import { STYLE_CODE_LOOKUP_ENABLED } from "../../config/styleCode";
import { serverNowMs } from "../../utils/serverTime";
import { auth } from "../../firebase";
import { classifyLookupOutcome, labelPhotoEvidence } from "./styleCodeGateLogic";
import { buildLinkSuggestions } from "../../utils/linkSuggestions";

/*@lift core1*/

const resolveStyleCodeFn = httpsCallable(functions, "resolveStyleCode");
// Read-only any-token ownership — the pre-duplicate step's server half
// (review, PR #354): alias-only owners never stamp a product row, so the
// local ranking alone cannot see them.
const labelAliasFn = httpsCallable(functions, "labelAlias");/*@end core1*/

export {
  resolveStyleCodeFn, labelAliasFn,
};

export function useStyleCodeGateEngine({ onCancel, onProceed, onAddStock, products }) {/*@lift useStyleCodeGateEngine*/
  // step: "enter" → "resolving" → "found" | "existing" | "unknown"
  const [step, setStep] = useState("enter");
  const [typed, setTyped] = useState("");
  const [busy, setBusy] = useState(null);       // "reading" | "resolving" | null
  const [error, setError] = useState(null);
  const [result, setResult] = useState(null);   // the resolveStyleCode payload
  const [labelPhoto, setLabelPhoto] = useState(null); // { dataUrl, base64, blob }
  // WHICH CODE THIS PHOTO ACTUALLY PRODUCED. The photo is EVIDENCE for one
  // specific code; if the operator then edits the field or picks a different
  // candidate, that photo is evidence for a different shoe's label and must not
  // follow the new code. Without this, styleCodeLabelPhoto could end up
  // pointing at the wrong label — defeating the entire purpose of the field —
  // and confusableRetry would stay on for a hand-typed code, which the comment
  // in lookup() explicitly says it must not. (CodeRabbit, PR #312.)
  const [photoForCode, setPhotoForCode] = useState(null); // normalised code
  // Everything ELSE the label offered — colourway line, UPC, model name —
  // extracted by the same read that produced the code. Evidence from the same
  // photo, so it follows the photo's binding: cleared on retake, carried only
  // while the photo still matches the code. The UPC is NON-AUTHORITATIVE by
  // design (this stock reuses one UPC across a size run) — stored, never keyed.
  const [labelExtras, setLabelExtras] = useState(null); // { colorway, upc, modelName }
  // EVERY code-shaped token this label printed (multi-token labels — the
  // Diesel Big D case, owner spec 2026-08-08). Whichever token becomes the
  // canonical code, the others ride into the save as labelOtherCodes and are
  // filed as identities of the same product; evidence-bound to the photo like
  // everything else read off it.
  const [labelAllCodes, setLabelAllCodes] = useState(null);
  // The bypass panel. Deliberately NOT a step in the main flow — it is opened
  // from a subordinate link, and closing it returns to the style code.
  const [bypassOpen, setBypassOpen] = useState(false);
  const [readNote, setReadNote] = useState(null);
  // The pre-form duplicate question (capture-only mode): the payload held back
  // while the operator answers "is it one of these?", plus the ranked matches.
  const [similarStep, setSimilarStep] = useState(null); // { payload, suggestions }

  const normalised = normaliseStyleCode(typed);
  const canSubmit = !!normalised && !busy;
  // The photo counts as evidence ONLY while the code still matches the one it
  // was read from. Everything downstream keys off this, not off labelPhoto.
  const evidencePhoto = labelPhotoEvidence({ labelPhoto, photoForCode, normalised });
  const photoMatchesCode = !!evidencePhoto;
  // Which product the operator tapped, when a code resolves to more than one.
  // Null until they choose — there is deliberately no default.
  const [selectedProductId, setSelectedProductId] = useState(null);

  // ── Tier 1–2: photograph the label — THE SHARED READER ───────────────────
  // This gate used to own a second capture implementation: one file-input
  // photo, no burst, no QR step, and a "Found N possible codes — tap the right
  // one" question. It is now a consumer of the ONE reader every other surface
  // uses (stock/TongueLabelReader.jsx: three-frame burst, ≤1024px downscale,
  // image-hash OCR cache, deterministic head-of-set — never a question). What
  // stays here is what is THIS surface's job: binding the read to the photo as
  // evidence, and keeping the code field the operator can still edit by hand.
  function clearLabelEvidence() {
    // CLEAR THE BINDING FIRST. A retake that fails must not leave the NEW photo
    // paired with the PREVIOUS code — nothing is evidence again until a read
    // succeeds.
    setLabelPhoto(null); setPhotoForCode(null); setLabelExtras(null); setLabelAllCodes(null);
  }
  function takeLabelExtras(meta) {
    const tokens = Array.isArray(meta && meta.tokens) && meta.tokens.length ? meta.tokens : null;
    const colorway = (meta && meta.colorway) || null;
    const upc = (meta && meta.upc) || null;
    const modelName = (meta && meta.modelName) || null;
    // Whatever else this label printed. Server-validated; null means the
    // label simply doesn't print it (most don't). The label's stable word set
    // (owner spec 2026-08-13) feeds the pre-duplicate ranking's name tier.
    setLabelExtras(colorway || upc || modelName || tokens ? { colorway, upc, modelName, tokens } : null);
  }
  function takeLabelRead(code, meta = {}) {
    setError(null); setReadNote(null);
    if (meta.source !== "label") {
      // The reader's own typed escape is hidden here (typed={false}); a
      // non-label source can only be a programmatic caller — treat as typed.
      setTyped(formatStyleCodeForDisplay(code)); clearLabelEvidence();
      return;
    }
    clearLabelEvidence();
    const normalisedCode = normaliseStyleCode(code);
    // VALIDATE BEFORE USE — the reader already did, this is the gate's own
    // guard so a bad deploy on either side cannot put prose in the field.
    if (!normalisedCode || !isKnownStyleCodeFormat(normalisedCode)) {
      setReadNote({ tone: "warn", text: "That photo produced something that isn't a style code. Type it instead." });
      return;
    }
    setLabelPhoto(meta.labelPhoto || null);
    takeLabelExtras(meta);
    const all = Array.isArray(meta.allCodes) && meta.allCodes.length > 1 ? meta.allCodes : null;
    setLabelAllCodes(all);
    setTyped(formatStyleCodeForDisplay(normalisedCode));
    setPhotoForCode(normalisedCode); // this photo IS the evidence for this code
    // ONE line here; the reader above already shows the override chips for a
    // multi-code label, so this note never repeats that question's wording.
    const others = all ? all.length - 1 : 0;
    setReadNote({
      tone: "good",
      text: others > 0
        ? `Read from the label: ${formatStyleCodeForDisplay(normalisedCode)} — and ${others} other number${others === 1 ? "" : "s"} on it ${others === 1 ? "is" : "are"} saved with it. Check it matches the shoe, then continue.`
        : `Read from the label: ${formatStyleCodeForDisplay(normalisedCode)}. Check it matches the shoe, then continue.`,
    });
  }
  // A label with NO code-shaped token but readable wording (≥2 tokens seen in
  // two of three frames). The gate cannot pass on wording alone — the style
  // code is the point of this step — so it keeps the wording as evidence and
  // says plainly what the ways forward are (type the code, or the bypass).
  function takeLabelTokens(tokens, meta = {}) {
    setError(null);
    clearLabelEvidence();
    setLabelPhoto(meta.labelPhoto || null);
    takeLabelExtras({ ...meta, tokens });
    setReadNote({
      tone: "warn",
      text: `No style code on that label — its wording (${tokens.slice(0, 6).join(" ")}) was read. If the label prints a code, type it below; if this shoe has none, use “This shoe has no readable style number”.`,
    });
  }

  // Server half of the pre-duplicate question (review, PR #354): alias-only
  // owners never stamp a product row, so the local ranking cannot see them.
  // Mutates the given suggestion list in place; a failed call leaves it
  // standing. Shared by the capture-only and enforced roads.
  async function addServerOwners(list) {
    try {
      const { data } = await labelAliasFn({
        action: "resolveAnyCode",
        codes: [normalised, ...((photoMatchesCode && labelAllCodes) || [])],
      });
      for (const o of (data && Array.isArray(data.owners) ? data.owners : [])) {
        const p = products.find((x) => x && x.id === o.productId);
        if (p && !list.some((s) => s.product.id === p.id)) {
          list.unshift({
            product: p, code: normaliseStyleCode(o.code) || null, field: "confirmed",
            tier: "exact", score: 105,
            reasons: ["a number on this label already identifies this product"],
          });
        }
      }
    } catch { /* the local ranking still stands */ }
    return list;
  }

  // ── Look the code up ──────────────────────────────────────────────────────
  async function lookup() {
    if (!normalised) return;

    // ── CAPTURE-ONLY MODE ────────────────────────────────────────────────────
    // No round trip, no confirm screen, no comparison. The code goes straight
    // onto the form. There is nothing to look it up against — no product carries
    // a code yet — and the vendor route we call 403s regardless, so the only
    // thing the lookup can produce today is a screen between staff and their
    // job. See config/styleCode.js for why this is off and what turns it on.
    //
    // Uniqueness is unaffected: the create-once claim on /style_code_index still
    // runs at SAVE time and still refuses a code that already belongs to another
    // product. This skips the preview, not the guard.
    if (!STYLE_CODE_LOOKUP_ENABLED) {
      const payload = {
        styleCode: formatStyleCodeForDisplay(normalised),
        styleCodeNormalised: normalised,
        styleCodeSource: "manual",
        styleCodeFetchedAt: serverNowMs(),
        labelPhoto: evidencePhoto,
        // Multi-token label: the other tokens ride along (photo-evidence-bound)
        // so the save can file them as identities of this same product.
        labelOtherCodes: (photoMatchesCode && labelAllCodes
          && labelAllCodes.filter((c) => normaliseStyleCode(c) !== normalised)) || null,
        suggestedName: "", suggestedBrand: null, suggestedImageUrl: null, model: null,
      };
      // ── DUPLICATE CHECK BEFORE THE FORM OPENS (owner spec 2026-08-13) ──────
      // Capture-only mode skips the lookup entirely, so until now the FIRST
      // exact-owner check was the create-once claim at SAVE time — and a
      // per-size sibling, a one-character misread or a truncated read of an
      // existing product's code was never checked at all. That is exactly how
      // one shoe becomes two records. The same ranking the count's link panel
      // runs (linkSuggestions.js — in-memory catalogue, zero reads) asks
      // FIRST; the operator decides. Nothing blocks: "it's a new shoe" is one
      // tap away, and the save-time claim still guards uniqueness.
      // weak rows (shared prefix / shared substring — browsing evidence, see
      // linkSuggestions.js) are dropped HERE: this step BLOCKS with a question,
      // and prefix-cousins would trip it on almost every registration. The
      // loose colourCode tier is NOT weak and does reach it — that is the
      // 745SFA/745SMA label that used to sail into the create form. The count
      // panel keeps the weak rows; only this gate filters.
      const similar = buildLinkSuggestions({
        kind: "code", normalised, includeExact: true,
        modelName: (photoMatchesCode && labelExtras && labelExtras.modelName) || null,
        // EVERY token the label printed asks the duplicate question too (owner
        // spec 2026-08-13): the shoe may be registered under its production
        // line while the operator holds the article code. Photo-evidence-bound
        // like everything read off the label.
        allCodes: (photoMatchesCode && labelAllCodes) || null,
        tokens: (photoMatchesCode && labelExtras && labelExtras.tokens) || null,
        products,
      }).filter((s) => !s.weak);
      // ── ALIAS-ONLY OWNERSHIP IS INVISIBLE TO THE LOCAL SCAN (review,
      // PR #354) ── the count flow files code aliases that never stamp a
      // product row, so the in-memory ranking above cannot see them. One
      // any-token round trip asks the server; a known owner blocks HERE,
      // photo-first, instead of surfacing post-hoc as a duplicate pair after
      // the record exists. Runs on BOTH roads (capture-only and enforced —
      // architect review: fixing only one would re-open the gap the day the
      // lookup flag flips). Best-effort: a failed call leaves the local
      // ranking standing.
      await addServerOwners(similar);
      if (similar.length) {
        setSimilarStep({ payload, suggestions: similar });
        setStep("similar");
        return;
      }
      onProceed(payload);
      return;
    }

    setError(null); setBusy("resolving");
    // The near-match ranking runs on the ENFORCED path too (owner spec
    // 2026-08-13): a Lacoste per-size sibling label is a code the resolver has
    // never seen — the external catalogue may even confirm it as its own SKU —
    // and both roads led straight to the create form. The list renders inside
    // the "unknown" and "found" steps; the resolver's own outcome still rules.
    setSimilarStep({
      payload: null,
      // Same weak-row filter as the capture path — this list renders inside
      // the resolver's own steps and must carry the same meaning there.
      // addServerOwners runs here too (architect review, PR #354): the
      // alias-only gap must not re-open the day the lookup flag flips on.
      suggestions: await addServerOwners(buildLinkSuggestions({
        kind: "code", normalised, includeExact: true,
        modelName: (photoMatchesCode && labelExtras && labelExtras.modelName) || null,
        // Same pooling as the capture path — the list must carry the same
        // meaning on both roads (owner spec 2026-08-13).
        allCodes: (photoMatchesCode && labelAllCodes) || null,
        tokens: (photoMatchesCode && labelExtras && labelExtras.tokens) || null,
        products,
      }).filter((s) => !s.weak)),
    });
    try {
      // confusableRetry is on ONLY when the code came off a photo — a human who
      // typed it did not misread a glyph, so manual entry never pays for the
      // variant lookups.
      const res = await resolveStyleCodeFn({ code: typed, confusableRetry: !!evidencePhoto });
      const data = (res && res.data) || {};
      setResult(data);
      setSelectedProductId(null); // a new lookup invalidates any prior choice
      // ONE place decides what the outcome means, so "the lookup broke" and
      // "the catalogue has nothing" can never be conflated. See
      // classifyLookupOutcome — an error is not an absence.
      setStep(classifyLookupOutcome({ data }));
    } catch (err) {
      setError((err && (err.message || err.code)) || "The lookup could not be completed.");
      setSelectedProductId(null);
      // The callable never answered, so we know NOTHING. Record that as a real
      // failure — a result without `errors` would render as "not in the
      // catalogue", a claim we have not earned, and would offer the create-new
      // path that produces the duplicate this feature exists to prevent.
      setResult({
        normalised,
        displayCode: formatStyleCodeForDisplay(normalised),
        found: false,
        existingProducts: [],
        errors: [{ provider: "client", message: (err && (err.message || err.code)) || "lookup failed" }],
      });
      setStep(classifyLookupOutcome({ threw: true }));
    } finally {
      setBusy(null);
    }
  }

  // The style code + provenance every downstream path carries.
  function provenance(source) {
    return {
      styleCode: result?.displayCode || formatStyleCodeForDisplay(normalised),
      styleCodeNormalised: result?.normalised || normalised,
      styleCodeSource: source,           // enum: cache | api | websearch | manual
      // SERVER-CORRECTED CLOCK, not the device's. The live rule validates
      // fetchedAt <= now + 86400000 against the SERVER clock, so a tablet
      // running fast produces a write that is silently REJECTED — the operator
      // sees a save that appears to work and a field that never lands. This
      // repo already carries a server-time anchor precisely because a till with
      // a wrong clock once corrupted the order counter. (CodeRabbit #312.)
      styleCodeFetchedAt: serverNowMs(),
      // Only when this photo is still evidence for THIS code (see photoForCode).
      labelPhoto: evidencePhoto,
      // The label's own extras follow the same evidence rule: they came off the
      // photo, so they travel only while the photo still matches the code.
      labelColorway: (photoMatchesCode && labelExtras && labelExtras.colorway) || null,
      labelUpc: (photoMatchesCode && labelExtras && labelExtras.upc) || null,
      labelModelName: (photoMatchesCode && labelExtras && labelExtras.modelName) || null,
      // The label's OTHER code-shaped tokens (multi-token labels). The save
      // files every one as an identity of the new product — whichever token
      // was picked can no longer split one shoe into two records (owner spec
      // 2026-08-08). Same evidence rule as everything read off the photo.
      labelOtherCodes: (photoMatchesCode && labelAllCodes
        && labelAllCodes.filter((c) => normaliseStyleCode(c) !== (result?.normalised || normalised))) || null,
    };
  }

  // Confirm the fetched identity → prefill. Category is NOT taken from here.
  function confirmFetched() {
    const m = result.model || {};
    onProceed({
      ...provenance(result.source === "cache" ? "cache" : result.source === "web-search" ? "websearch" : "api"),
      // PREFER THE VENDOR'S OWN FULL NAME. On the StockX route `model` already
      // contains the brand ("Jordan 4 Retro"), so composing brand + model reads
      // "Jordan Jordan 4 Retro". `name` is the complete title
      // ("Jordan 4 Retro Red Thunder"). The composed form stays as the fallback
      // for cached rows written by the old endpoint, which carry no `name`.
      suggestedName: m.name
        || [m.brand, m.model, m.colorwayName].filter(Boolean).join(" ").trim()
        || m.model || "",
      suggestedBrand: m.brand || null,
      suggestedImageUrl: m.imageUrl || null,
      model: m,
    });
  }

  // Reject the fetched identity → manual entry, code retained.
  function rejectFetched() {
    onProceed({ ...provenance("manual"), suggestedName: "", suggestedBrand: null, suggestedImageUrl: null, model: null });
  }

  const productById = (id) => (products || []).find((p) => p && p.id === id) || null;
  const existing = result ? (result.existingProducts || []) : [];
  const claimedProduct = result && result.claim ? productById(result.claim.productId) : null;/*@end useStyleCodeGateEngine*/
  return {
    step, setStep, typed, setTyped, busy, setBusy, error, setError, result, setResult, labelPhoto, setLabelPhoto, photoForCode, setPhotoForCode,
    labelExtras, setLabelExtras, labelAllCodes, setLabelAllCodes, bypassOpen, setBypassOpen, readNote, setReadNote, similarStep, setSimilarStep,
    normalised, canSubmit, evidencePhoto, photoMatchesCode, selectedProductId, setSelectedProductId, clearLabelEvidence, takeLabelExtras, takeLabelRead,
    takeLabelTokens, addServerOwners, lookup, provenance, confirmFetched, rejectFetched, productById, existing, claimedProduct,
  };
}

export function makeBypassConfirm({ onProceed }) {
  return /*@lift makeBypassConfirm*/({ name, reason }) => onProceed({
                styleCode: "", styleCodeNormalised: "", styleCodeSource: "manual",
                styleCodeFetchedAt: serverNowMs(), labelPhoto: null,
                // The exemption, recorded so the bypass rate is countable.
                exempt: { reason, by: auth.currentUser?.uid ?? null, at: serverNowMs() },
                suggestedName: name, suggestedBrand: null, suggestedImageUrl: null, model: null,
              })/*@end makeBypassConfirm*/;
}

export function makeNewColourway({ onProceed, provenance, result, labelExtras, photoMatchesCode }) {
  return /*@lift makeNewColourway*/() => onProceed({
                  ...provenance("manual"),
                  sibling: { primaryId: result.claim.productId },
                  suggestedName: [
                    (labelExtras && photoMatchesCode && labelExtras.modelName) || "",
                    (labelExtras && photoMatchesCode && labelExtras.colorway) || "",
                  ].filter(Boolean).join(" ").trim(),
                  suggestedBrand: null, suggestedImageUrl: null, model: null,
                })/*@end makeNewColourway*/;
}
