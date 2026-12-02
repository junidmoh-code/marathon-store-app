// ── THE PHOTO STAGE PIPELINE: what the sheet reads and keeps (Junid, 2 Dec 2026) ──
// The sheet (src/components/shared/StageAsk.jsx) opens as Junid left it: his last toggles and order are kept on
// this device at once (localStorage, per person) and on the server (functions/newArrivals/stagesConfig.js —
// newArrivalsStages), which also says whether Photoroom is connected. The Photoroom key itself is never here: the
// app only ever learns "connected: true | false".
import { httpsCallable } from "firebase/functions";
import { functions, auth } from "../firebase";
import { normalizePipeline } from "../../functions/lib/photo-stages.mjs";

const keyFor = (uid) => `mc.photoStages.${uid || "anon"}`;
const uidNow = () => { try { return auth.currentUser?.uid || null; } catch { return null; } };
const STATUS_FRESH_MS = 60_000;

/** The api over injectable parts (tests pass their own). */
export function makePhotoStagesApi({ call, uid = uidNow, storage = () => (typeof localStorage !== "undefined" ? localStorage : null), now = () => Date.now() }) {
  let cached = null; // { at, uid, promise }
  let saving = Promise.resolve(); // saves go to the server ONE at a time, in the order he made them
  return {
    /** This person's last pipeline on this device, or null. */
    local() {
      try { const raw = storage()?.getItem(keyFor(uid())); return raw ? normalizePipeline(JSON.parse(raw)) : null; } catch { return null; }
    },
    /**
     * → { connected, modes: { trial, live }, usage: { trial, live, trialLimit } | null, config | null }.
     * Never throws: an unreachable server reads as "not connected". Asked at most once a minute.
     */
    status() {
      const who = uid();
      if (cached && cached.uid === who && now() - cached.at < STATUS_FRESH_MS) return cached.promise;
      const promise = Promise.resolve().then(() => call({ action: "get" })).then(
        (d) => {
          const modes = { trial: d?.modes?.trial === true, live: d?.modes?.live === true };
          const u = d?.usage && typeof d.usage === "object" ? d.usage : null;
          return {
            connected: modes.trial || modes.live, modes,
            usage: u ? { trial: Number(u.trial) || 0, live: Number(u.live) || 0, trialLimit: Number(u.trialLimit) || 1000 } : null,
            config: d?.config && d.source !== "builtin" ? normalizePipeline(d.config) : null,
          };
        },
        () => { cached = null; return { connected: false, modes: { trial: false, live: false }, usage: null, config: null, unknown: true }; },
      );
      cached = { at: now(), uid: who, promise };
      return promise;
    },
    /** Keep the pipeline as he left it: on this device now, on the server in the background. Never throws. */
    save(config) {
      const clean = normalizePipeline(config);
      try { storage()?.setItem(keyFor(uid()), JSON.stringify(clean)); } catch { /* private mode: the server copy remains */ }
      // What the server said before this save is out of date now (and again once the save has landed).
      cached = null;
      // (Sent only while the SAME person is signed in: a save that waited is never written to the next account.)
      const owner = uid();
      saving = saving.then(() => (uid() === owner ? call({ action: "set", config: clean }) : null)).catch(() => {}).then(() => { cached = null; });
      return clean;
    },
  };
}

export const photoStagesApi = makePhotoStagesApi({ call: async (data) => (await httpsCallable(functions, "newArrivalsStages")(data)).data });
