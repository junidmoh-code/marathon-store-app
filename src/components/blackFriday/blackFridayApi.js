// The Black Friday card's only door to the data: the callables in
// functions/blackFriday/ (Junid only). Kept apart from the screen so the
// screen renders in tests with a fake api and no Firebase.
import { httpsCallable } from "../../utils/callable.js";
import { ref, get, query, orderByKey, limitToFirst } from "firebase/database";
import { functions, auth, app, database } from "../../firebase";
import { totalUnits, createTotalsStore } from "./stockTotal";
import { ONLINE_EXCLUDED_LOCATIONS } from "../../utils/onlinePool";
import { onIdentityChange } from "../../utils/identityChange";
import { createPhotoStore } from "./photoStore";
import { streamCallable } from "../newArrivals/studioStream";
import { photoStagesApi } from "../../utils/photoStagesApi";
import { styleField } from "../../utils/genLook";
import { concretePlateStatus } from "../../utils/concretePlateStatus";

const call = (name, opts) => async (data) => (await httpsCallable(functions, name, opts)(data)).data;
// A full-resolution photo over a phone connection, or a web search: up to 3 minutes.
const source = call("bfPhotoSource", { timeout: 180_000 });
const set = call("bfCampaignSet");

// The stock locations (the ~10-row registry), read once per visit.
let locsP = null;
const stockLocs = () => (locsP ||= get(query(ref(database, "locations"), orderByKey(), limitToFirst(100)))
  .then((s) => Object.keys(s.val() || {}))
  .catch((e) => { locsP = null; throw e; }));
let totalsKept = null, dropTotals = null;
const val = async (path) => (await get(ref(database, path))).val();

const THUMB_HOST = "firebasestorage.googleapis.com";
const thumbFn = () => `https://europe-west1-${app.options.projectId}.cloudfunctions.net/bfThumb`;
// The opened photos, downloaded ahead and kept on the phone (photoStore.js). One for the whole app.
const photos = createPhotoStore({
  resolve: async (url, signal) => {
    const res = await fetch(`${thumbFn()}?w=1280&json=1&u=${encodeURIComponent(url)}`, { signal });
    if (!res.ok) throw new Error(`photo ${res.status}`);
    return (await res.json()).url;
  },
});
export const blackFridayApi = {
  photos,
  // The Concrete plates' readiness for the house-style chooser (LookAsk).
  plateStatus: concretePlateStatus,
  // THE STAGE SHEET (StageAsk): is Photoroom connected, the month's count, and his last tiles.
  stages: photoStagesApi,
  // The list's small photo (bfThumb: a 360 px WebP made once and kept); the full photo only when opened.
  // Anything that is not a product photo in the app's storage is shown as it is.
  thumb: (url) => {
    try {
      const u = new URL(String(url));
      if (u.hostname !== THUMB_HOST || !/\/o\/products%2F/.test(u.pathname)) return url;
      return `${thumbFn()}?u=${encodeURIComponent(url)}`;
    } catch { return url; }
  },
  // TOTAL STOCK (Junid, 6 Dec 2026): { pid: units across every location | null }, keyed reads per product
  // (stock/{loc}/{pid} + products/{pid}/sizes), only for the rows on screen.
  stockTotals: async (pids) => {
    // In Transit and the dead stockroom never count (stockTotal.js), so they are not read either.
    const locs = (await stockLocs()).filter((l) => !ONLINE_EXCLUDED_LOCATIONS.includes(l));
    const out = {};
    await Promise.all((pids || []).map(async (pid) => {
      try {
        const [sizes, ...cells] = await Promise.all([val(`products/${pid}/sizes`), ...locs.map((l) => val(`stock/${l}/${pid}`))]);
        const byLoc = {};
        locs.forEach((l, i) => { if (cells[i]) byLoc[l] = cells[i]; });
        out[pid] = totalUnits(byLoc, Array.isArray(sizes) ? sizes : (sizes && typeof sizes === "object" ? Object.values(sizes) : null));
      } catch { out[pid] = null; }
    }));
    return out;
  },
  // The numbers already read, kept while the person moves between screens (S161 round three): coming back shows them
  // at once and only one older than three minutes is read again. A number on a row, nothing acts on it. Gone on
  // sign-out and on a change of user.
  totalsStore: () => {
    if (!dropTotals) dropTotals = onIdentityChange(() => { totalsKept = null; });
    return (totalsKept ||= createTotalsStore(blackFridayApi.stockTotals, { ttlMs: 3 * 60_000 }));
  },
  // One section: "main" (13+ on hand) or "under" (Show under 13).
  // → { review: [row], approved: [row], totals, rejected, styles, schedule, plan, postingPaused, meta }
  list: (section = "main") => call("bfCampaignList")({ section }),
  // FAST OPEN (21 Nov 2026): the server's precomputed list. head → counts + the first page of every tab
  // (+ selection, brain); pages → more rows of one tab as he scrolls: { tab, from, at, pages: [{ at, rows }] }.
  // (a timeout of its own: a request left hanging when the phone slept must not hold the next one back for 70 s)
  head: () => call("bfCampaignList", { timeout: 30_000 })({ view: "head" }),
  pages: (tab, from, n = 2) => call("bfCampaignList")({ view: "pages", tab, from, n }),
  // sig: the photo the card showed ("current" or a genId) — a different photo now is refused.
  approve: (pid, section, sig) => set({ action: "approve", pid, section, ...(sig ? { sig } : {}) }),
  reject: (pid, section) => set({ action: "reject", pid, section }),
  // Back to To review: undo a rejection, or take back an approval.
  reset: (pid) => set({ action: "reset", pid }),
  // Choose the photo a product shows: "current" (app: true = the APP photo again, and Generate starts from it
  // again) or "generated" with a genId (an AI photo or one of his own). approve: true (Approved tab) approves it too.
  use: (pid, use, genId = null, section, { app = false, approve = false } = {}) => set({ action: "use", pid, use, section, ...(genId ? { genId } : {}), ...(app ? { app: true } : {}), ...(approve ? { approve: true } : {}) }),
  // JUNID'S OWN PHOTO (20 Nov 2026), only on his tap: Replace photo (a photo from his iPhone, full resolution,
  // base64) and Find online (up to 6 candidates; the one he taps is stored). Either becomes the product's source.
  photoUpload: (pid, imageBase64) => source({ action: "upload", pid, imageBase64 }),
  findOnline: (pid) => source({ action: "search", pid }),
  // FIND BOX (Junid, 5 Dec 2026): { action: "find", pid, again? } | { action: "status", key } | { action: "choose", key, id }
  // | { action: "auto", pids }. The search itself runs on the Mac mini; the card asks for the state.
  boxFind: (data) => call("boxFind", { timeout: 30_000 })(data),
  pickOnline: (pid, c) => source({ action: "pick", pid, imageUrl: c.imageUrl, pageUrl: c.pageUrl || null, site: c.site || null }),
  // sigs: { pid: sig } of the 30+ rows the card shows in To review.
  approveBig: (sigs) => set({ action: "approveBig", sigs }),
  approveStyle: (kind) => set({ action: "approveStyle", kind }),
  // Multi-select: one transaction per product. → { ok, done: [pid], refused: [{ pid, refusal }] }
  approveMany: (sigs) => set({ action: "approveMany", sigs }),
  rejectMany: (pids) => set({ action: "rejectMany", pids }),
  // The multi-select, saved as Junid ticks ({ pid: sig }; {} clears it). list("main") returns it as `selection`.
  selSave: (sigs, label = null) => set({ action: "selSave", sigs, ...(label ? { label } : {}) }),
  resetMany: (pids) => set({ action: "resetMany", pids }),
  // Undo: { pid: { prev, expectAt } } from an action's answer — each pick back to exactly what it was.
  undo: (items) => set({ action: "undo", items }),
  schedule: (schedule, { confirm = false } = {}) => set({ action: "schedule", schedule, confirm: confirm === true }),
  clearSchedule: () => set({ action: "clearSchedule" }),
  // The posting brain: Pause / resume, and a slot moved to another time (null = back to the brain's time).
  brainPause: (paused) => set({ action: "brainPause", paused: paused === true }),
  // Done approving - post now (Junid, 11 Dec 2026): the only thing that starts group posting.
  brainPostNow: () => set({ action: "brainPostNow" }),
  // The same button while a run posts (S71-POSTTOGGLE): pause after the album being sent; and the run's live state.
  brainPauseRun: () => set({ action: "brainPauseRun" }),
  brainRun: async () => (await call("bfCampaignList")({ view: "run" })).run,
  brainSlot: (day, i, at) => set({ action: "brainSlot", day, i, at: at || null }),
  brainDayCat: (day, cat) => set({ action: "brainDayCat", day, cat: cat || null }),
  // Scheduling tab: the most photos in one album / posting window (5–30).
  brainAlbumMax: (max) => set({ action: "brainAlbumMax", max }),
  // Repost: approved products go to the next slot again ({ pids }). Nothing reposts by itself.
  repost: (pids) => set({ action: "repost", pids }),
  // A New Arrival's photo is made by New Arrivals' own studio (the same generator, the same item the
  // New Arrivals card shows) — so its photo and its approval are one.
  // THE GENERATE QUEUE (Junid, 10 Dec 2026): one tap, made in the cloud, with the app open or closed.
  // items: [{ pid, section, na, style, pipeline?, boxKey? }]
  genQueue: (items) => call("bfGenQueue")({ action: "add", items }),
  // → { queued: [pid], review: [{ pid, at, startId, row }] }
  genStatus: () => call("bfGenQueue")({ action: "status" }),
  generateNa: (pid, { onEvent = null, look = null, pipeline = null } = {}) => streamCallable({
    url: `https://europe-west1-${app.options.projectId}.cloudfunctions.net/newArrivalsStudio`,
    data: { pid, ...styleField(look), ...(pipeline ? { pipeline } : {}) },
    getToken: () => auth.currentUser?.getIdToken(),
    onChunk: onEvent,
  }),
  // One AI photo (streams { type: "status" | "thought" } while it works).
  // boxKey (Find box): the brand box Junid picked goes in place of the plain/brown box.
  generate: (pid, section, { onEvent = null, look = null, pipeline = null, boxKey = null } = {}) => streamCallable({
    url: `https://europe-west1-${app.options.projectId}.cloudfunctions.net/bfGenerate`,
    data: { pid, section, ...styleField(look), ...(pipeline ? { pipeline } : {}), ...(boxKey ? { boxKey } : {}) },
    getToken: () => auth.currentUser?.getIdToken(),
    onChunk: onEvent,
  }),
};
