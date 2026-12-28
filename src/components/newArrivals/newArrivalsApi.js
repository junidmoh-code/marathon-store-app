// The card's only door to the data: the callables in
// functions/newArrivals/newArrivals.js. Kept apart from the screen so the
// screen renders in tests with a fake api and no Firebase.
import { httpsCallable } from "../../utils/callable.js";
import { functions, database, auth, app } from "../../firebase";
import { ref, get } from "firebase/database";
import { saveProductPrices } from "../admin/productPriceSave";
import { streamCallable } from "./studioStream";
import { styleField } from "../../utils/genLook";
import { concretePlateStatus } from "../../utils/concretePlateStatus";
import { photoStagesApi } from "../../utils/photoStagesApi";

const call = (name) => async (data) => (await httpsCallable(functions, name)(data)).data;

export const newArrivalsApi = {
  // FIND BOX / UPLOAD BOX (S38-BOXFIX): the same callable as the Black Friday card (functions/boxFinder).
  boxFind: (data) => call("boxFind")(data),
  // The Concrete plates' readiness for the house-style chooser (LookAsk).
  plateStatus: concretePlateStatus,
  // THE STAGE SHEET (StageAsk): is Photoroom connected, and the last toggles and order — { local(), status(), save(config) }.
  stages: photoStagesApi,
  // One page of a tab (New or Done), within one group (Sneakers / Clothing)
  // on New — ordered photo ready → generating → no photo yet by the server:
  // { items, total, nextCursor, tabCounts, groupCounts, stats, defaultMethod }.
  list: (tab, { cursor = null, limit = 30, group = null } = {}) =>
    call("newArrivalsList")({ tab, limit, ...(cursor ? { cursor } : {}), ...(group ? { group } : {}) }),
  // THE PAUSE SWITCHES (Junid only): which = "generation" | "posting". → { ok, which, paused, pause }
  pause: (which, paused) => call("newArrivalsPause")({ which, paused: paused === true }),
  // Approve one item — with `genId`, exactly that photo (the one the card shows).
  approve: (pids, { anyway = false, genId = null } = {}) => call("newArrivalsApprove")({ pids, ...(anyway ? { anyway: true } : {}), ...(genId ? { genId } : {}) }),
  // GENERATE / REGENERATE ONE PHOTO — the streaming photo studio function. It
  // calls Gemini directly and answers while it works: onEvent gets
  // { type: "status" | "thought" | "draft", … }; resolves with
  // { ok, pid, genId, code, seconds, costZar, costEstimated, item }.
  // `pipeline`: the stages switched on, in order ({ v, stages: [{ stage, enabled, options }] } — the stage sheet's
  // value). With none it is Gemini alone, as before. A chain also streams { type: "stage", stage, url } per stage.
  generate: (pid, { method = null, provider = null, onEvent = null, look = null, pipeline = null } = {}) => streamCallable({
    url: `https://europe-west1-${app.options.projectId}.cloudfunctions.net/newArrivalsStudio`,
    data: { pid, ...styleField(look), ...(pipeline ? { pipeline } : {}), ...(method === "full" || method === "split" ? { method } : {}), ...(provider === "openai" || provider === "gemini" ? { provider } : {}) },
    getToken: () => auth.currentUser?.getIdToken(),
    onChunk: onEvent,
  }),
  // "Use current photo": approve with the app's own photo — no generation. → { approved, skipped }
  useCurrent: (pid) => call("newArrivalsUseCurrent")({ pid }),
  // Approved → back to New. → { ok, status, shopifyNote } | { ok: false, why }
  unapprove: (pid) => call("newArrivalsUnapprove")({ pid }),
  // Post all approved: dryRun (default) returns the plan; dryRun:false queues it for the Mac mini.
  postAll: ({ dryRun = true } = {}) => call("newArrivalsPostAll")({ dryRun: dryRun !== false }),
  skip: (pids) => call("newArrivalsSkip")({ pids }),
  restore: (pids) => call("newArrivalsRestore")({ pids }),
  reject: (pid, reason) => call("newArrivalsReject")({ pid, reason }),
  // "Use this one": make generation `genId` the item's main photo (lane kept).
  select: (pid, genId) => call("newArrivalsSelect")({ pid, genId }),
  // ❤ / un-❤ one generation (the learning log's strongest positive). Never
  // moves or approves the item.
  love: (pid, genId, loved) => call("newArrivalsLove")({ pid, genId, loved: loved === true }),
  // "How Gemini did it" for one generation, loaded only when Junid opens it:
  // { code, method, thoughts, thoughtsLabel, drafts: [{ url }], model } or { code, none: true }.
  how: (pid, genId) => call("newArrivalsHow")({ pid, genId }),
  // The per-item choice for the next photo: method "full" | "split" | null and provider
  // "openai" | "gemini" | null (null = the default: Full Gemini).
  method: (pid, method, provider = null) => call("newArrivalsMethod")({ pid, method: method === "full" || method === "split" ? method : null, provider: provider === "openai" || provider === "gemini" ? provider : null }),
  // THE admin price save (admin/productPriceSave.saveProductPrices — the one
  // the product page, the Marketing card and Missing prices use): the product's
  // REAL stockPrice / retailPrice through applyPriceBatch "single_edit", so
  // price history, POS and the Shopify price sync behave as for an admin edit.
  // `drafts` holds only the fields Junid changed. The card's list can be a
  // minute old: the current prices are re-read (two keyed scalars) first, so the
  // audit's `from` is the live value and a field he did not touch is never
  // written. → { ok, count } | { ok: false, error, needsConfirm? }.
  savePrices: async (pid, product, rawDrafts, opts = {}) => {
    // On the card an EMPTY field means "leave it" — never "clear the real price".
    const drafts = Object.fromEntries(Object.entries(rawDrafts || {}).filter(([, v]) => String(v ?? "").trim() !== ""));
    const [stock, retail] = await Promise.all(["stockPrice", "retailPrice"].map((f) => get(ref(database, `products/${pid}/${f}`)).then((s) => s.val())));
    const live = { ...product, id: pid, name: product?.name || "", stockPrice: stock, retailPrice: retail };
    return saveProductPrices(live, drafts, { label: `New Arrivals: ${product?.name || pid}`, ...opts });
  },
};
