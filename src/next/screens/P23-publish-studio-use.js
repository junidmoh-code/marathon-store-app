// ─── AI STUDIO "USE THIS PHOTO" ON P23: THE SAVE HANDLERS AND THEIR GUARDS (S145-REDESIGN, P23, C322) ───
// Today: MediaStrip.jsx hands AiStudioCard onReplace / onAdd. Those handlers are the old code, lifted word for
// word (makeAiReplace / makeAiAdd in MediaStrip.engine.jsx, lift commit acca1af5). They do not check anything
// themselves; S145L's review (notes/P23-studio-use-guards.txt) lists 9 guards the screen must keep:
//   1 everything from ONE useMediaStripEngine call (M), made while drawing; nothing owned here.
//   2 the upload is the card engine's (useIt): url and meta.sha256 are passed on untouched.
//   3 replace takes the sourceUrl the card hands over (candidate.sourceUrl), never the current selection.
//   4 only canGenerate and a selected photo (not a video): otherwise there are no handlers.
//   5 a second tap is refused at once (holdRef), and while the strip is busy or uploading.
//   6 only the answer true means saved; a throw becomes the strip's error.
//   7 the store is read at save time and must be the one the product was opened from.
//   8 the words before Replace: replaceWarning.
//   9 replace says why when the photo it came from is no longer in the list (today: false, nothing said).
// studio.use stays OFF ("Not tested yet"): with the job off the handlers answer false and touch nothing.
import { makeAiReplace, makeAiAdd } from "../../components/shopify/MediaStrip.engine.jsx";
import { mayWrite } from "./P23-publish.jsx";

const STORE = { marathon: "Marathon", concrete: "Concrete" };
export const GONE = "The photo this was made from is no longer in the list, so nothing was replaced. Add it as another photo instead, or throw it away.";
export const FIRST_VIDEO = "Not replaced: the list would start with a video. Make a photo the primary first.";
export const otherStore = (from) => `This product was opened in the ${STORE[from] || from} online shop. Switch back to ${STORE[from] || from} to save it; nothing was saved.`;

/** The words shown above "Use Instead of This One" (guard 8), or null when there is nothing to warn about. */
export function replaceWarning({ isPrimary, store, live }) {
  const s = [];
  if (isPrimary) s.push(`Replacing the first photo changes the main photo${store === "marathon" ? ", and the product's photo in the app too" : ""}.`);
  if (live) s.push("This product is live: the new photo goes to Shopify at the next sync.");
  return s.length ? s.join(" ") : null;
}

/**
 * The handlers for the StudioCard, made while drawing from this drawing's M (never kept or memoised).
 * storeNow() is read at save time; storeLoaded is the store the product was opened from; aim() points the
 * publish target at this screen's store and answers a refusal text (null when fine); holdRef blocks a second tap.
 */
export function studioSaves({ M, product, storeNow, storeLoaded, aim, holdRef }) {
  const sel = M.selected;
  if (!M.canGenerate || !sel || sel.type !== "photo") return {};   // guard 4
  const once = (fn) => async (...a) => {
    if (!mayWrite("studio.use") || holdRef.current || M.busy || M.uploading) return false;   // guard 5
    const now = storeNow();
    if (now !== storeLoaded) { M.setErr(otherStore(storeLoaded)); return false; }   // guard 7
    const no = aim?.();
    if (no) { M.setErr(no); return false; }
    holdRef.current = true;
    try { return (await fn(...a)) === true; }   // guard 6
    catch (e) { M.setErr(String(e?.message || e)); return false; }
    finally { holdRef.current = false; }
  };
  const replace = makeAiReplace({ write: M.write, items: M.items });
  const add = makeAiAdd({ setBusy: M.setBusy, setErr: M.setErr, commit: M.commit, nodeRef: M.nodeRef, selected: sel, setSel: M.setSel, product });
  return {
    onReplace: once((url, sourceUrl, meta) => {
      const k = M.items.findIndex((m) => m.url === sourceUrl);
      if (k < 0) { M.setErr(GONE); return false; }   // guard 9
      if (k !== 0 && M.items[0]?.type !== "photo") { M.setErr(FIRST_VIDEO); return false; }
      return replace(url, sourceUrl, meta);   // guard 3: the card's sourceUrl
    }),
    onAdd: once((url, meta) => add(url, meta)),
  };
}
