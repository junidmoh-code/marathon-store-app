// ─── THE PHOTO STAGE PIPELINE — what the sheet reads and keeps (Junid, 2 Dec 2026) ───
// newArrivalsStages   { action: "get" }            → { connected, config, source }
//                     { action: "set", config }    → { ok, connected, config }
//
//   connected   is Photoroom's key set? (the secret PHOTOROOM_API_KEY, read here on the server — the key itself
//               never leaves it). The sheet shows "Photoroom not connected" and switches those rows off when false.
//   config      the pipeline the sheet opens on: THIS person's last toggles and order
//               (new_arrivals/stagePrefs/{uid}), else the default pipeline (new_arrivals/stageConfig/default — ONE
//               stored value; nothing writes it yet, a future "default pipeline" screen only has to), else Gemini alone.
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

const photoroomApiKey = defineSecret("PHOTOROOM_API_KEY");
const PREFS = `${core.ROOT}/stagePrefs`;
const DEFAULT = `${core.ROOT}/stageConfig/default`;
const UID_RE = /^[A-Za-z0-9_-]{1,128}$/;

/** The secret's value, or "" when it cannot be read (never throws). */
const secretValue = (s) => { try { return String(s.value() || ""); } catch { return ""; } };

async function stagesConfig(db, { action, config } = {}, uid, { photoroomKey = "", now = () => Date.now() } = {}) {
  const { normalizePipeline } = await import("../lib/photo-stages.mjs");
  if (!UID_RE.test(String(uid || ""))) throw new HttpsError("permission-denied", "Sign in required.");
  const connected = photoroom.isConnected(photoroomKey);
  if (action === "set") {
    if (!config || typeof config !== "object") throw new HttpsError("invalid-argument", "No stage settings given.");
    const clean = normalizePipeline(config);
    await db.ref(`${PREFS}/${uid}`).set({ config: clean, at: now() });
    return { ok: true, connected, config: clean };
  }
  if (action !== undefined && action !== null && action !== "get") throw new HttpsError("invalid-argument", "Action is get or set.");
  // Two keyed reads — this person's row and the one default value; never the whole node.
  const [mine, def] = await Promise.all([db.ref(`${PREFS}/${uid}`).once("value"), db.ref(DEFAULT).once("value")]);
  const last = mine.val() && mine.val().config;
  const source = last ? "last" : def.val() ? "default" : "builtin";
  return { connected, config: normalizePipeline(last || def.val() || null), source };
}

const newArrivalsStages = onCall({ region: "europe-west1", memory: "256MiB", timeoutSeconds: 30, secrets: [photoroomApiKey] }, async (request) => {
  await na._internals.assertNewArrivalsAccess(request);
  return stagesConfig(admin.database(), request.data || {}, request.auth?.uid, { photoroomKey: secretValue(photoroomApiKey) });
});

module.exports = { newArrivalsStages, _internals: { stagesConfig, secretValue, PREFS, DEFAULT } };
