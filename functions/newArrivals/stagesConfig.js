// ─── THE PHOTO STAGE PIPELINE — what the sheet reads and keeps (Junid, 2 Dec 2026) ───
// newArrivalsStages   { action: "get" }            → { connected, modes, usage, config, source }
//                     { action: "set", config }    → { ok, connected, modes, config }
//
//   modes       { trial, live }: is each Photoroom key set? (the secrets PHOTOROOM_SANDBOX_KEY and
//               PHOTOROOM_LIVE_KEY, read here on the server — a key itself never leaves it.) connected = either.
//               The sheet offers only the modes that are set, and "Photoroom not connected" with neither.
//   usage       { month, trial, live, trialLimit }: Photoroom photos made this month per key — ONE keyed read of
//               new_arrivals/stageUsage/{YYYY-MM} (two numbers, kept as each run is logged).
//   config      the pipeline the sheet opens on: THIS person's last toggles and order
//               (new_arrivals/stagePrefs/{uid}), else the default pipeline (new_arrivals/stageConfig/default — ONE
//               stored value; nothing writes it yet, a future "default pipeline" screen only has to), else the
//               starting layout: Photoroom Ironing → Gemini, Ghost off, Trial.
//
// Read and written by this function only (the Admin SDK): no database rule is needed, and the app never reads
// these paths itself.
//
// Deploy BY NAME:   firebase deploy --only functions:newArrivalsStages --project=marathon-club
"use strict";

const { onCall, HttpsError } = require("firebase-functions/v2/https");
const { defineSecret } = require("firebase-functions/params");
const admin = require("firebase-admin");
const core = require("./core.cjs");
const na = require("./newArrivals.js");
const photoroom = require("../lib/photoroom.cjs");

const photoroomSandboxKey = defineSecret("PHOTOROOM_SANDBOX_KEY");
const photoroomLiveKey = defineSecret("PHOTOROOM_LIVE_KEY");
const USAGE = `${core.ROOT}/stageUsage`;
const PREFS = `${core.ROOT}/stagePrefs`;
const DEFAULT = `${core.ROOT}/stageConfig/default`;
const UID_RE = /^[A-Za-z0-9_-]{1,128}$/;

/** The secret's value, or "" when it cannot be read (never throws). */
const secretValue = (s) => { try { return String(s.value() || ""); } catch { return ""; } };

async function stagesConfig(db, { action, config } = {}, uid, { photoroomKeys = {}, now = () => Date.now() } = {}) {
  const { normalizePipeline, STARTING_PIPELINE, TRIAL_MONTHLY_LIMIT } = await import("../lib/photo-stages.mjs");
  const { saMonth } = await import("./studio/stages.mjs");
  if (!UID_RE.test(String(uid || ""))) throw new HttpsError("permission-denied", "Sign in required.");
  // (Trial = a SANDBOX key only: a paid key in that slot is not offered as a free trial.)
  const modes = { trial: photoroom.isConnected(photoroomKeys.trial) && photoroom.isSandboxKey(photoroomKeys.trial), live: photoroom.isConnected(photoroomKeys.live) };
  const connected = modes.trial || modes.live;
  if (action === "set") {
    if (!config || typeof config !== "object") throw new HttpsError("invalid-argument", "No stage settings given.");
    const clean = normalizePipeline(config);
    await db.ref(`${PREFS}/${uid}`).set({ config: clean, at: now() });
    return { ok: true, connected, modes, config: clean };
  }
  if (action !== undefined && action !== null && action !== "get") throw new HttpsError("invalid-argument", "Action is get or set.");
  // Three keyed reads — this person's row, the one default value, this month's two counts; never a whole node.
  const month = saMonth(now());
  const [mine, def, used] = await Promise.all([db.ref(`${PREFS}/${uid}`).once("value"), db.ref(DEFAULT).once("value"), db.ref(`${USAGE}/${month}`).once("value")]);
  const u = used.val() || {};
  const usage = { month, trial: Math.max(0, Number(u.trial) || 0), live: Math.max(0, Number(u.live) || 0), trialLimit: TRIAL_MONTHLY_LIMIT };
  const last = mine.val() && mine.val().config;
  const source = last ? "last" : def.val() ? "default" : "builtin";
  // (`config` is his last-used layout, kept for the record. The sheet no longer starts from it: every sheet opens
  // on Gemini alone — Junid, 3 Dec 2026.)
  return { connected, modes, usage, config: normalizePipeline(last || def.val() || STARTING_PIPELINE), source };
}

const newArrivalsStages = onCall({ region: "europe-west1", memory: "256MiB", timeoutSeconds: 30, secrets: [photoroomSandboxKey, photoroomLiveKey] }, async (request) => {
  await na._internals.assertNewArrivalsAccess(request);
  return stagesConfig(admin.database(), request.data || {}, request.auth?.uid, { photoroomKeys: { trial: secretValue(photoroomSandboxKey), live: secretValue(photoroomLiveKey) } });
});

module.exports = { newArrivalsStages, _internals: { stagesConfig, secretValue, PREFS, DEFAULT } };
