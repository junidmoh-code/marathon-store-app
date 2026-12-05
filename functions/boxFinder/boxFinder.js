// ─── FIND BOX — the boxFind callable (Junid, 5 Dec 2026) ──────────────────────
// Junid only (super admin). Never calls a model or a paid service: it reads and writes box_finder/ and the Mac
// mini box finder (tools/boxfinder) does the searching with our connected web scraper. See core.cjs.
// Deploy BY NAME: firebase deploy --only functions:boxFind
"use strict";

const { onCall, HttpsError } = require("firebase-functions/v2/https");
const admin = require("firebase-admin");
const core = require("./core.cjs");
const { isSuperAdminToken } = require("../lib/super-admins.cjs");

const boxFind = onCall(
  { region: "europe-west1", memory: "256MiB", timeoutSeconds: 60, maxInstances: 3, invoker: "public" },
  async (request) => {
    if (!isSuperAdminToken(request.auth && request.auth.token)) throw new HttpsError("permission-denied", "Find box is Junid's.");
    try { return await core.boxFind(admin.database(), request.data || {}, request.auth.uid); }
    catch (e) {
      if (e && e.plain) throw new HttpsError(e.code || "failed-precondition", e.message);
      console.error(`boxFind: ${e && e.message}`);
      throw new HttpsError("internal", "Find box could not be read — tap again.");
    }
  },
);

module.exports = { boxFind };
