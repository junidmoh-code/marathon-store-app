// ─── ENGINE of AiStudioCard.jsx ───
// Moved out of AiStudioCard.jsx word for word by scripts/diag/newapp/lift.mjs (S145-REDESIGN).
// Made by the lifter: do not edit. The old screen and the new app both run THIS code. The text
// between "@lift" and "@end" is the original; src/engine/lift.test.js proves nothing changed.
// useAiStudioCardEngine: making, checking and using one AI photo of a product
import { useEffect, useRef, useState } from "react";
import { httpsCallable } from "firebase/functions";
import { functions } from "../../firebase";
import { uploadPublishPhoto } from "./photoTools";
import { useStageAsk } from "../shared/StageAsk";
import { startLookFor, concreteCapable, MARATHON_ONLY_NOTE, LOOK_LABEL, concretePlateNeed } from "../../utils/genLook";
import { concretePlateStatus } from "../../utils/concretePlateStatus";
import { sha256OfBlob } from "./sha256";
import { APP_STORAGE_PREFIX } from "./shopifyPublishStore";
import { MAX_PUBLISH_PHOTOS } from "./publishShared";
import { PHOTO_PRESETS, STYLE_HOUSE, buildGenerateRequest, readGenerateResult, resolveEngine, priceLabelFor, gradeAdmitsWear } from "./aiStudioCore";

/*@lift core1*/

const generateCall = httpsCallable(functions, "generateProductPhotos");

// ── IN-FLIGHT GENERATIONS, HELD OUTSIDE THE COMPONENT ────────────────────────
// A ref guards a double TAP, but not a double MOUNT. This card lives inside
// `sel !== null && photos[sel] && …` on the product page, and tapping the
// already-selected thumbnail sets `sel` to null — so a reviewer who starts a
// 60-second house-style generation (~$0.13) and then taps the photo to look at
// it unmounts the card, resets its refs, and can start the identical
// generation again. Two charges, and the second result overwrites the first.
// Keyed by product id because that, not the component, is what is being paid
// for. A module-level Set survives the unmount; the entry is always removed in
// a finally.
const inFlight = new Set();/*@end core1*/

export {
  generateCall, inFlight,
};

export function useAiStudioCardEngine({ product, node = null, sourceUrl, photoCount = 0, isPrimary = false, busy = false, onReplace, onAdd }) {/*@lift useAiStudioCardEngine*/
  const [open, setOpen] = useState(false);
  const [style, setStyle] = useState(PHOTO_PRESETS[0].key);
  // THE HOUSE STYLE, ASKED AT THE TAP (Junid, 30 Nov 2026): Marathon (the presets below) or Concrete (the fixed plate).
  const { ask: askStages, sheet: lookSheet } = useStageAsk({ plateStatus: concretePlateStatus });
  // THE STAGE SHEET here too (3 Dec 2026): this Generate's photo service runs Gemini alone, so Photoroom's tiles say so.
  const askLook = async (o) => (await askStages({ ...o, photoroom: false }))?.look || null;
  const [lastLook, setLastLook] = useState(null);
  // The last house belongs to THIS product: a card reused for another product starts fresh.
  useEffect(() => { setLastLook(null); }, [product?.id]);
  const [engine, setEngine] = useState("auto");
  const [note, setNote] = useState("");
  const [generating, setGenerating] = useState(false);
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState(null);
  const [msg, setMsg] = useState(null);
  // { proposedUrl, sourceUrl, engine, costUSD } — held in component state, not
  // written anywhere. The image itself is already a permanent Storage object
  // (and is listed in AI Studio's own review lane), so navigating away loses
  // the side-by-side, never the picture.
  const [candidate, setCandidate] = useState(null);

  const house = style === STYLE_HOUSE;
  const preset = PHOTO_PRESETS.find((p) => p.key === style) || PHOTO_PRESETS[0];
  const isClothing = product?.category === "Clothing" || product?.productType === "clothing";
  // Which provider will actually be billed, and what may honestly be claimed
  // about it. A flat "$0.067" on a button that is about to call OpenAI's
  // token-priced model is a made-up number.
  const resolved = resolveEngine({ style, engine, product });
  const price = priceLabelFor(resolved);

  // ── A BACKSTOP, NOT AN ALARM ─────────────────────────────────────────────
  // This warning used to be routine, and it was right to be: the Normal prompt
  // asked the model, in one breath, to "clean off dust, smudges, fingerprints,
  // scuffs, scratches, lint, stray threads and creases" — transient dirt and
  // actual wear on one list. Junid ruled on 2026-08-20 that the prompt was
  // what was wrong, not the tool: dirt goes, wear stays, and every generation
  // now carries a condition rule that overrides anything typed into the note
  // (CONDITION_CLAUSE, functions/lib/photo-prompt.cjs).
  //
  // So the instruction to erase wear is gone, and this should now be RARE
  // rather than routine. It stays because the rule is a prompt, and a prompt
  // is a request: an image model can still quietly tidy a scuff, and on a
  // product graded as marked or worn that is the one error a reviewer must
  // not skim past. It names the grade so the check is specific, and it does
  // not claim a contradiction that no longer exists.
  // Tested in aiStudioCore — the inline version fired on all three grades,
  // including "Excellent — no visible wear".
  //
  // NOT gated on the preset any more. The old gate was `!house`, justified by
  // "House does not carry that instruction". That justification is gone: the
  // condition rule now rides on every generation, and House is the heavier
  // transform of the two — Nano Banana Pro re-renders the product into a
  // synthetic scene at 2K, and the house path skips the white pipeline
  // entirely. If the reviewer needs prompting anywhere, it is there.
  const showWearCheck = gradeAdmitsWear(node?.condition);

  // A candidate belongs to ONE source photo. If the selection moves under an
  // open candidate, drop it — accepting a re-shoot of photo A into photo B's
  // slot is exactly the mix-up the side-by-side exists to prevent.
  useEffect(() => {
    setCandidate((cur) => {
      if (!cur || cur.sourceUrl === sourceUrl) return cur;
      // The message and the error described THAT photo. Left standing, the
      // success line ("Generated on gemini — about $0.0670") renders GREEN
      // once the candidate is gone, so it reads as a confirmation for an
      // image that is no longer on screen and was never accepted.
      setMsg(null);
      setErr(null);
      return null;
    });
  }, [sourceUrl]);

  // Don't leave a stale error or a spent candidate behind a closed card.
  const closeCard = () => { setOpen(false); setCandidate(null); setErr(null); setMsg(null); };

  // Synchronous guard: a second tap lands before React re-renders the disabled
  // state, and a double generation is a double charge. `inFlight` covers the
  // same product across an unmount/remount; the ref covers this instance.
  const runningRef = useRef(false);
  // Same discipline on the accept: `saving` is state and lags a fast second
  // click, which would upload the image twice (the second list write is then
  // refused on its basis check, leaving an orphan object and a misleading
  // "the photo set changed in another session").
  const savingRef = useRef(false);

  const generate = async () => {
    if (runningRef.current || generating || busy || !product?.id || !sourceUrl) return;
    if (inFlight.has(product.id)) {
      setErr("A re-shoot for this product is already running — wait for it rather than paying for a second one.");
      return;
    }
    const clothing = concreteCapable(product);
    const look = await askLook({ defaultLook: clothing ? startLookFor(lastLook ? { ...product, houseStyle: lastLook } : product) : "marathon", name: product.name, need: concretePlateNeed(product), concrete: clothing });
    if (!clothing) setMsg(`${MARATHON_ONLY_NOTE}.`);
    if (!look || runningRef.current || inFlight.has(product.id)) return;
    setLastLook(look);
    runningRef.current = true;
    inFlight.add(product.id);
    setGenerating(true); setErr(null); setMsg(null);
    try {
      const res = await generateCall(buildGenerateRequest({
        productId: product.id, style, engine, note, sourceUrl, look,
      }));
      const out = readGenerateResult(res?.data, product.id);
      if (!out.ok) { setErr(out.problem); return; }
      // ── THE SIDE-BY-SIDE MUST NOT LIE ────────────────────────────────────
      // `sourceUrl` is a new argument, and the function echoes back the image
      // it ACTUALLY read. A deployed build older than the argument ignores it,
      // re-shoots the product record's hero, and echoes nothing — and this
      // card would then put the SELECTED photo beside a generation made from a
      // DIFFERENT one, which is exactly the comparison the accept step rests
      // on. Refuse rather than show it. This holds whichever order the deploys
      // go out in, and after a rollback.
      if (out.usedSourceUrl !== sourceUrl) {
        setErr(out.usedSourceUrl
          ? "The server re-shot a different photo from the one selected, so there is nothing honest to compare here."
          : "This deployed build of generateProductPhotos is older than the app: it ignores which photo was picked and re-shot the product's main photo instead. Nothing here has changed. Deploy functions:generateProductPhotos, then try again.");
        return;
      }
      setCandidate({ proposedUrl: out.proposedUrl, sourceUrl, engine: out.engine, costUSD: out.costUSD, houseStyle: look, blurred: out.blurred === true });
      setMsg(`${LOOK_LABEL[look]} · Generated${out.engine ? ` on ${out.engine}` : ""} — about $${out.costUSD.toFixed(4)}${out.costLine}. Nothing has changed yet.`);
    } catch (e) {
      const m = String(e?.message || e);
      setErr(/internal|not-found/i.test(m)
        ? `${m} — is generateProductPhotos deployed?`
        : m);
    } finally {
      setGenerating(false);
      runningRef.current = false;
      inFlight.delete(product.id);
    }
  };

  // Copy the generated image into the product's PUBLISHING folder and hand the
  // URL to the list. The copy is deliberate: it records `derivedFrom` in the
  // object's metadata and keeps the publishing set inside the one Storage
  // prefix media.mjs allows, instead of pointing the storefront at the
  // proposal object the Studio's own review lane is also holding.
  const useIt = async (mode) => {
    if (!candidate || saving || savingRef.current) return;
    if (mode === "add" && photoCount >= MAX_PUBLISH_PHOTOS) {
      setErr(`Shopify takes at most ${MAX_PUBLISH_PHOTOS} photos and videos per product — replace one instead.`);
      return;
    }
    savingRef.current = true;
    setSaving(true); setErr(null); setMsg(null);
    try {
      // WHERE THIS URL POINTS IS NOT TAKEN ON TRUST. It arrived in a server
      // response, and the next two lines fetch it and put its bytes into the
      // product's publishing folder — from where the reconciler pushes them to
      // Shopify. The server already refuses a foreign bucket on the way in
      // (photo-scope.cjs); refusing one on the way out costs one comparison and
      // means a compromised or simply changed response cannot make this browser
      // fetch an arbitrary host and launder the result into the catalogue.
      if (!String(candidate.proposedUrl).startsWith(APP_STORAGE_PREFIX)) {
        setErr("The server returned an image from somewhere other than this shop's own storage. Nothing has been saved. This should not happen — tell Junid before using AI Studio again.");
        return;
      }
      const res = await fetch(candidate.proposedUrl);
      if (!res.ok) throw new Error(`could not read the generated image back (HTTP ${res.status})`);
      const blob = await res.blob();
      const url = await uploadPublishPhoto(product.id, blob, { kind: "gen", derivedFrom: candidate.sourceUrl });
      // Hashed like every other publishing photo, so the same generated image
      // can't be added to this product twice.
      const sha256 = await sha256OfBlob(blob);
      // Only a COMMITTED list write consumes the candidate — a refused write
      // shows its error and keeps the side-by-side up for another go.
      const committed = mode === "add" ? await onAdd(url, { sha256 }) : await onReplace(url, candidate.sourceUrl, { sha256 });
      if (committed) {
        setCandidate(null);
        setMsg(mode === "add"
          ? "Added to the publishing set. The photo it came from is still there."
          : isPrimary
            ? "The primary photo is now the new one — on Shopify and as the product's photo in the app. The original is kept in Storage."
            : "This slot now uses the new photo. The original is untouched in Storage and on the product record.");
      }
    } catch (e) {
      setErr(String(e?.message || e));
    } finally {
      setSaving(false);
      savingRef.current = false;
    }
  };/*@end useAiStudioCardEngine*/
  return {
    open, setOpen, style, setStyle, askStages, lookSheet, askLook, lastLook, setLastLook, engine, setEngine, note, setNote, generating, setGenerating,
    saving, setSaving, err, setErr, msg, setMsg, candidate, setCandidate, house, preset, isClothing, resolved, price, showWearCheck, closeCard,
    runningRef, savingRef, generate, useIt,
  };
}
