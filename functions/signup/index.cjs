// ─── signUp: the callable around core.mjs ────────────────────────────────────
// NOT WIRED: functions/index.js does not name it, so no deploy can carry it. It also refuses everything while SIGNUP_ON
// (switch.cjs) is false. Going live is Junid's decision.
//
// It takes calls without a sign-in on purpose: a new person has none, and gets none here (core.mjs).
"use strict";
const { onCall } = require("firebase-functions/v2/https");
const { defineSecret, defineString } = require("firebase-functions/params");
const { createHmac, randomBytes, randomInt } = require("node:crypto");
const admin = require("firebase-admin");
const { SIGNUP_ON } = require("./switch.cjs");

if (!admin.apps.length) admin.initializeApp({ databaseURL: "https://marathon-club-default-rtdb.europe-west1.firebasedatabase.app" });

const waToken = defineSecret("meta-whatsapp-token");
const codeKey = defineSecret("SIGNUP_CODE_KEY");
const waPhoneId = defineString("SIGNUP_WA_PHONE_ID", { default: "" });
const waTemplate = defineString("SIGNUP_WA_TEMPLATE", { default: "" });

// The last address is the one Google's own front door added; anything before it was typed by the caller.
function callerOf(raw) {
  const xff = String(raw?.headers?.["x-forwarded-for"] || "").split(",").map((x) => x.trim()).filter(Boolean);
  return xff.length ? xff[xff.length - 1] : raw?.ip || null;
}

exports.callerOf = callerOf;
exports.signUp = onCall({ region: "europe-west1", memory: "256MiB", timeoutSeconds: 40, maxInstances: 3, secrets: [waToken, codeKey] }, async (request) => {
  if (SIGNUP_ON !== true) return { ok: false, reason: "off" };
  const key = codeKey.value();
  if (!key || key.length < 32) { console.error("signUp: SIGNUP_CODE_KEY is missing or too short"); return { ok: false, reason: "busy" }; }
  const [{ makeSignUp }, { sendWhatsAppCode }] = await Promise.all([import("./core.mjs"), import("./whatsapp.mjs")]);
  const handle = makeSignUp({
    on: true, db: admin.database(), now: () => Date.now(),
    makeCode: () => String(randomInt(0, 1_000_000)).padStart(6, "0"),
    makeToken: () => randomBytes(32).toString("base64url"),
    mac: (text) => createHmac("sha256", key).update(text).digest("hex"),
    sendCode: (number, code) => sendWhatsAppCode({ number, code, token: waToken.value(), phoneId: waPhoneId.value(), template: waTemplate.value() })
      // failedLater is not joined up yet: it needs WhatsApp's delivery news, which goes to another service today.
      .catch((e) => { console.error("signUp: a code was not sent:", e.message); throw e; }),
  });
  return handle({ data: request.data, caller: callerOf(request.rawRequest) });
});
