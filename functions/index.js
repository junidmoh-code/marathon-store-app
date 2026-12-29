const { onRequest, onCall, HttpsError } = require("firebase-functions/v2/https");
const { applyCategoryPolicy } = require("./lib/category-policy-write.cjs");
const { onSchedule } = require("firebase-functions/v2/scheduler");
const { onValueWritten, onValueCreated } = require("firebase-functions/v2/database");
const { onDocumentCreated } = require("firebase-functions/v2/firestore");
const { defineSecret } = require("firebase-functions/params");
const { markInventoryDirty } = require("./lib/shopify-inventory-dirty.cjs");
const { markPriceDirty, markRrpDirty } = require("./lib/shopify-price-dirty.cjs");
const admin = require("firebase-admin");
const Anthropic = require("@anthropic-ai/sdk");
const { toAuthPassword, usernameToEmail } = require("./lib/auth-utils.cjs");
const reorderDemand = require("./lib/reorder-demand.cjs");
const { runHoldRevealSweep } = require("./lib/hold-reveal-sweep.cjs");
const { notifyHoldAvailability } = require("./lib/hold-availability-notify.cjs");
const { notifyOrderTomorrow } = require("./lib/order-tomorrow-notify.cjs");
const { runLaybyExpiryNotify, TEMPLATE: LAYBY_EXPIRY_TEMPLATE } = require("./lib/layby-expiry-notify.cjs");
const creditWhatsApp = require("./lib/credit-whatsapp-notify.cjs");
const CREDIT_WHATSAPP_TEMPLATE = creditWhatsApp.TEMPLATE;
const { notifyOrderPlaced } = require("./lib/order-push.cjs");
const { deliverOutboxDoc } = require("./lib/outbox-deliver.cjs");

// Initialise the admin SDK once at module scope. Required for Phase 13A's
// analyzeReorderNeeds, which reads /products, /orders, /insights_log and writes
// to /aiAssistant/usage. The databaseURL must be explicit because the runtime
// project defaults don't include the regional RTDB host for this app.
if (!admin.apps.length) {
  admin.initializeApp({
    databaseURL: "https://marathon-club-default-rtdb.europe-west1.firebasedatabase.app",
  });
}

const WA_PHONE_ID = "1100352259829109";
const metaToken   = defineSecret("meta-whatsapp-token");

// ── Meta fallback sweep config ──────────────────────────────────────────────
// HISTORY: the self-hosted gateway VM these settings were written for no
// longer exists (instance deleted; its static IP sits reserved). The primary
// sender is now the event-driven outboxInstantSend trigger below; this sweep
// is the retry lane and backstop, and FALLBACK_GRACE_SECONDS survives only as
// the sweep's minimum doc age — the "head start" it grants is now the instant
// trigger's window, no longer a gateway's.
const META_FALLBACK_ENABLED  = process.env.META_FALLBACK_ENABLED !== "false";        // default true
const FALLBACK_GRACE_SECONDS = parseInt(process.env.FALLBACK_GRACE_SECONDS, 10) || 60; // sweep's minimum doc age (see block above)
const META_MAX_ATTEMPTS      = parseInt(process.env.META_MAX_ATTEMPTS, 10) || 2;       // Meta tries before "failed"
// Separate cap for preflight (infra) failures — sends that provably never
// left the building (e.g. secret binding missing). These refund the Meta
// attempt and revert to pending, so without their own cap a permanently
// broken binding would grow the pending pool without bound and starve the
// sweep's stable limit(50) window. 240 ≈ 4 hours at the sweep's cadence.
const META_MAX_INFRA_ATTEMPTS = parseInt(process.env.META_MAX_INFRA_ATTEMPTS, 10) || 240;
// Kill switch for the event-driven outboxInstantSend trigger (default ON).
// Set INSTANT_SEND_ENABLED=false — e.g. if a self-hosted gateway ever comes
// back and should get its FALLBACK_GRACE_SECONDS head start again — and the
// system degrades to exactly the pre-trigger behaviour: the sweep alone.
// NOTE this is a BUILD-TIME switch, not a live flag: flipping it means
// creating functions/.env with the value and redeploying
// functions:outboxInstantSend. No .env file exists today, so the default is
// genuinely ON. (The other env flags above share this property.)
const INSTANT_SEND_ENABLED   = process.env.INSTANT_SEND_ENABLED !== "false";
// Switch for socialDailyAutopilot — DEFAULT ON again (owner brief, 7 Oct:
// "automated or not at all", two reels a day, each also posted as a story,
// and no fix that needs a hand on a schedule). It was default-OFF from 3 Oct
// (#682, "no image without his tap") and the engine went silent for four days
// with nothing in the queue to fail — docs/SOCIAL-OUTAGE-2026-10-04.md.
// The off switch is SOCIAL_AUTOPILOT_ENABLED=false in functions/.env and a
// redeploy of functions:socialDailyAutopilot and functions:socialHealthScan
// (the watchdog reads this same flag, so an engine switched off says so in
// its alarm rather than as "no record of running").
// GENERATION IS NEVER AUTOMATIC (Junid, 30 Nov 2026): "Gemini runs only when Junid taps Generate or Regenerate."
// The three scheduled social engines (socialDailyAutopilot 06:00, socialStillAutopilot 07:00 and its lookbook
// clean product shots, socialAutopilotRetry) all make images with no tap, so they are OFF in code — an env value
// can no longer switch them back on. Turning them on again is Junid's call: set this to true and redeploy those
// three functions and socialHealthScan by name.
const AUTO_IMAGE_GENERATION = false;
const SOCIAL_AUTOPILOT_ENABLED = AUTO_IMAGE_GENERATION && process.env.SOCIAL_AUTOPILOT_ENABLED !== "false";

// Normalise a South African number to E.164: +27XXXXXXXXX. Returns null when
// the input is not a recognisable SA mobile or a "+"-prefixed international
// number — callers must refuse to send rather than deliver to a mangled
// number (the old fallback happily turned "abc" into "+27" and a truncated
// "81399533" into "+2781399533"). DELIBERATELY stricter than
// src/utils/phone.js normalizeSAPhone: that one preserves malformed digits
// because it feeds display/identity; this one gates SENDING, where a
// malformed number must be a refusal, not a best effort.
function normaliseSAPhone(raw) {
  const s = String(raw || "").trim();
  if (s.startsWith("+")) {
    const d = s.slice(1).replace(/[^\d]/g, "");
    // A "+27" that isn't a complete SA number is exactly the malformed class
    // the census found ("+2771845") — refuse it. Other country codes can't be
    // shape-validated here beyond E.164's envelope: 8–15 digits and no
    // leading 0 (no country code starts with 0).
    if (d.startsWith("27")) return /^27\d{9}$/.test(d) ? "+" + d : null;
    if (d.startsWith("0")) return null;
    return d.length >= 8 && d.length <= 15 ? "+" + d : null;
  }
  let digits = s.replace(/[^\d]/g, "");
  if (!digits) return null;
  if (digits.startsWith("00")) digits = digits.slice(2);
  if (/^0\d{9}$/.test(digits)) digits = "27" + digits.slice(1);
  else if (/^\d{9}$/.test(digits) && !digits.startsWith("0")) digits = "27" + digits;
  return /^27\d{9}$/.test(digits) ? "+" + digits : null;
}

// Approved WhatsApp templates: the exact Meta body text plus the number of
// params each expects. renderedText (built here) is what the self-hosted
// gateway sends as free text — the primary path now; templateName + variables
// are still stored for the Meta fallback. {{n}} maps to templateParams[n-1].
// NOTE: the out-of-stock template is genuinely named "rder_out_of_stock" in
// Meta (typo baked in) — keep it.
const TEMPLATE_BODIES = {
  order_placed:      { params: 4, render: (p) => `Hi ${p[0]}! Your order #${p[1]} has been placed. ${p[2]} Size ${p[3]}. We'll notify you when it's ready! 👟` },
  order_ready:       { params: 2, render: (p) => `Hi ${p[0]}, your order #${p[1]} is ready to collect at Marathon Club. See you soon!` },
  rder_out_of_stock: { params: 1, render: (p) => `Sorry, #${p[0]} is out of stock. Please speak to our assistant 😔` },
  order_tomorrow:    { params: 1, render: (p) => `Your Marathon order ${p[0]} is scheduled for tomorrow. We will notify you when it is ready for collection.` },
  // {{1}} layby invoice number, {{2}} expiry date, {{3}} store name — the body
  // registered with Meta is docs/meta-templates/layby_expiry_3d.json (a test
  // holds the two byte-identical).
  layby_expiry_3d:   { params: 3, render: (p) => `Hi, your layby ${p[0]} at Marathon Club ${p[2]} expires on ${p[1]}. Please pay the balance or visit the store before then to keep it.` },
  // {{1}} first name, {{2}} amount ("1,250"), {{3}} store, {{4}} customer code,
  // + the URL button's suffix (the code's digits) — the body registered with
  // Meta is docs/meta-templates/store_credit_issued.json (a test holds the two
  // byte-identical). lib/credit-whatsapp-notify.cjs is its only producer.
  store_credit_issued: { params: 4, button: true, render: (p) => `Hi ${p[0]}, R${p[1]} store credit has been added to your account at ${p[2]}. It never expires and can be used in any of our stores. Your customer code is ${p[3]}. Show this message at the till.` },
};

// Mask a phone number for logging — keep only the last 4 digits, never the full
// number (PII).
function maskPhone(raw) {
  const digits = String(raw || "").replace(/\D/g, "");
  return digits.length >= 4 ? `***${digits.slice(-4)}` : "***";
}

// Validate the template + param arity, then render the message. Returns
// { ok: true, text } on success, or { ok: false, error } when the template is
// unknown or the param count is wrong — callers must NOT send on failure. We
// deliberately fail loudly rather than render a generic fallback, so a caller
// bug can't ship a broken ("undefined") message to a customer.
function renderWhatsAppText(templateName, params = []) {
  const entry = TEMPLATE_BODIES[templateName];
  if (!entry) {
    return { ok: false, error: `Unknown templateName "${templateName}"` };
  }
  if (params.length !== entry.params) {
    return { ok: false, error: `Template "${templateName}" expects ${entry.params} param(s) but got ${params.length}` };
  }
  return { ok: true, text: entry.render(params.map(String)) };
}

// Send a WhatsApp template via the Meta Graph API — the actual sender behind
// both outbox lanes (outboxInstantSend and metaFallbackSweep). `to` must
// already be E.164-normalized (the producer stores it that way). Returns
// { ok: true, messageId } on success; { ok: false, error, metaCode } on a
// failure that reached (or tried to reach) Meta; or
// { ok: false, preflight: true, error } when it can prove NOTHING was sent
// (see the guard below) — that third shape exempts the doc from the Meta
// attempt cap, so it carries a strict contract. Never throws for Meta errors,
// so the caller can decide whether to retry or fail the doc.
// NOTE: token handling (metaToken secret + hardcoded WA_PHONE_ID) is unchanged;
// moving the token to Secret Manager properly is a separate follow-up.
async function sendViaMetaTemplate(to, templateName, templateParams = [], { buttonUrlParam = null } = {}) {
  const components = templateParams.length
    ? [{ type: "body", parameters: templateParams.map(p => ({ type: "text", text: String(p) })) }]
    : [];
  // A dynamic URL button (store_credit_issued): its suffix, button index 0.
  // Absent for every other template, so their payload is unchanged.
  if (buttonUrlParam) {
    components.push({ type: "button", sub_type: "url", index: "0", parameters: [{ type: "text", text: String(buttonUrlParam) }] });
  }
  const payload = {
    messaging_product: "whatsapp",
    to,
    type: "template",
    template: {
      name: templateName,
      language: { code: "en" },
      components,
    },
  };

  console.log("Meta API payload:", JSON.stringify({ ...payload, to: maskPhone(to) }));

  // Guard against the silently-empty secret: SecretParam.value() degrades to
  // "" (with only a warning) when the binding or its IAM grant is missing —
  // most plausibly on a freshly deployed function whose service-account grant
  // lags. Without this check the request goes out as "Bearer " and Meta's 401
  // (code 190) triggers the TOKEN EXPIRED log below, sending the operator to
  // rotate a perfectly good token.
  // preflight:true — an INFRA failure detected BEFORE any bytes reach Meta,
  // not a message failure: the doc must not burn its Meta retry budget or go
  // terminally "failed" over it (CodeRabbit, PR #388). The delivery ladder
  // refunds the attempt and reverts to "pending" under a separate infra cap.
  // ⚠ preflight may ONLY mark failures where provably NOTHING was sent — a
  // post-request failure (429, socket timeout) must never carry it, because
  // Meta may have accepted the message and a refunded retry would duplicate.
  if (!metaToken.value()) {
    return { ok: false, preflight: true, error: "meta-whatsapp-token secret not available to this function (check secret binding / IAM grant)" };
  }

  let waRes, json;
  try {
    // Explicit 30s timeout, well under the 120s invocation limit: a hung Meta
    // fetch must fail as a VALUE (revert → sweep retry, capped by
    // META_MAX_ATTEMPTS) — riding to the function kill instead would strand
    // the claimed doc in "sending" forever. Deliberately NOT preflight: the
    // request went out, Meta may have accepted, so this failure must burn the
    // Meta budget — an uncapped refund here would mint duplicates.
    waRes = await fetch(`https://graph.facebook.com/v20.0/${WA_PHONE_ID}/messages`, {
      method:  "POST",
      headers: {
        "Authorization": `Bearer ${metaToken.value()}`,
        "Content-Type":  "application/json",
      },
      body:   JSON.stringify(payload),
      signal: AbortSignal.timeout(30_000),
    });
    json = await waRes.json();
  } catch (err) {
    return { ok: false, error: `Could not reach WhatsApp API: ${err.message}` };
  }

  if (!waRes.ok) {
    const metaCode    = json?.error?.code;
    const metaMessage = json?.error?.message || "WhatsApp API call failed";
    if (metaCode === 190) {
      console.error("TOKEN EXPIRED — rotate Meta token in Business Manager, then: gcloud secrets versions add meta-whatsapp-token --data-file=<file> --project=marathon-club && firebase deploy --only functions");
    }
    return { ok: false, error: metaMessage, metaCode };
  }

  const messageId = json.messages?.[0]?.id ?? null;
  return { ok: true, messageId };
}

// Primary send path: enqueue a doc to the whatsapp_outbox collection (default
// database) for the self-hosted gateway to consume. Request contract is
// { templateName, recipientPhone, templateParams } — this no longer calls Meta
// directly. Invoked only via the authenticated onCall wrapper below; returns a
// plain result object and throws HttpsError on failure (the callable protocol
// maps those to a rejected client promise).
// `opts.dedupe` (default true) — the 90s identical-message guard below. Only a
// producer with its own create-once claim may turn it off (the store-credit
// WhatsApp dedupes on the ledger id, and two equal credits to one customer a
// minute apart are two messages). The callable passes request.data alone, so
// no client can reach this switch.
// `opts.docId` — a deterministic outbox doc id, created with create() so a
// second attempt for the same message (a retry after an ambiguous failure, a
// stale claim taken over) can never mint a second doc: ALREADY_EXISTS is
// answered as the same message. Only lib/credit-whatsapp-notify.cjs uses it.
async function enqueueWhatsApp(data, { dedupe = true, docId = null } = {}) {
  const { templateName, recipientPhone, templateParams = [], buttonUrlParam = null } = data || {};

  console.log("sendWhatsApp enqueue:", JSON.stringify({
    templateName,
    recipient:  maskPhone(recipientPhone),
    paramCount: templateParams.length,
  }));

  if (!templateName || !recipientPhone) {
    console.warn("Missing required fields:", { templateName, recipientPhone: maskPhone(recipientPhone) });
    throw new HttpsError("invalid-argument", "templateName and recipientPhone are required");
  }

  // Strict validation: reject unknown templates or wrong param counts rather
  // than rendering a generic fallback — a caller bug should fail loudly, not
  // ship a customer a broken message.
  const rendered = renderWhatsAppText(templateName, templateParams);
  if (!rendered.ok) {
    console.error("sendWhatsApp rejected invalid template request:", JSON.stringify({
      templateName,
      paramCount: templateParams.length,
      error:      rendered.error,
    }));
    throw new HttpsError("invalid-argument", rendered.error);
  }

  // A template registered with a dynamic URL button must be given its suffix,
  // and no other template may carry one (Meta refuses both mismatches).
  const wantsButton = TEMPLATE_BODIES[templateName].button === true;
  if (wantsButton !== (typeof buttonUrlParam === "string" && /^[A-Za-z0-9_-]{1,64}$/.test(buttonUrlParam))) {
    throw new HttpsError("invalid-argument", wantsButton
      ? `Template "${templateName}" needs a button parameter`
      : `Template "${templateName}" takes no button parameter`);
  }

  const to           = normaliseSAPhone(recipientPhone);
  if (!to) {
    console.error("sendWhatsApp rejected unusable recipient phone:", maskPhone(recipientPhone));
    // details.unusableRecipient distinguishes this PERMANENT failure from the
    // other invalid-argument causes (missing fields, template-contract) so
    // the hold-reveal sweep only treats truly-unfixable sends as terminal.
    throw new HttpsError("invalid-argument", "recipientPhone is not a usable phone number", { unusableRecipient: true });
  }
  const renderedText = rendered.text;

  // Server-side dedupe: the frontend sendWhatsAppTemplate is fire-and-forget
  // with no double-tap guard, so an accidental double-tap can fire two
  // identical requests. Look for an identical message enqueued in the last 90s
  // and reuse it instead of creating a duplicate. We filter ONLY on createdAt
  // (single-field, auto-indexed) and match to/templateName/renderedText/status
  // in memory — a composite where() would require a manual index.
  const DEDUPE_WINDOW_MS = 90 * 1000;
  const ACTIVE_STATUSES  = ["pending", "sending", "sent"];
  if (dedupe) try {
    const cutoff = admin.firestore.Timestamp.fromMillis(Date.now() - DEDUPE_WINDOW_MS);
    const recent = await admin.firestore()
      .collection("whatsapp_outbox")
      .where("createdAt", ">=", cutoff)
      .get();
    const dup = recent.docs.find((d) => {
      const x = d.data();
      return x.to === to
        && x.templateName === templateName
        && x.renderedText === renderedText
        && ACTIVE_STATUSES.includes(x.status);
    });
    if (dup) {
      const status = dup.data().status;
      console.log("sendWhatsApp deduped:", JSON.stringify({
        templateName,
        recipient: maskPhone(to),
        outboxId:  dup.id,
        status,
      }));
      return { success: true, outboxId: dup.id, status, deduped: true };
    }
  } catch (err) {
    // Never drop a real message because the lookup failed — log and fall
    // through to creating the doc.
    console.warn("sendWhatsApp dedupe lookup failed; proceeding to enqueue:", err.message);
  }

  const outboxDoc = {
    to,
    renderedText,
    templateName,
    variables:  templateParams,
    // Only on a button template — every other doc keeps its exact shape.
    ...(wantsButton ? { buttonUrlParam } : {}),
    status:     "pending",
    provider:   null,
    createdAt:  admin.firestore.FieldValue.serverTimestamp(),
    sentAt:     null,
    messageId:  null,
    attempts:   0,
    lastError:  null,
  };

  if (docId) {
    const ref = admin.firestore().collection("whatsapp_outbox").doc(docId);
    try {
      await ref.create(outboxDoc);
    } catch (err) {
      if (err && (err.code === 6 || err.code === "already-exists")) {
        console.log("WhatsApp already enqueued (same doc id):", JSON.stringify({ templateName, outboxId: docId }));
        return { success: true, outboxId: docId, status: "existing", deduped: true };
      }
      console.error("Failed to create WhatsApp outbox doc:", err.message);
      throw new HttpsError("internal", "Could not enqueue WhatsApp message");
    }
    console.log("WhatsApp enqueued:", JSON.stringify({ templateName, recipient: maskPhone(to), outboxId: docId }));
    return { success: true, outboxId: docId, status: "pending" };
  }

  try {
    const ref = await admin.firestore().collection("whatsapp_outbox").add(outboxDoc);
    console.log("WhatsApp enqueued:", JSON.stringify({ templateName, recipient: maskPhone(to), outboxId: ref.id }));
    return { success: true, outboxId: ref.id, status: "pending" };
  } catch (err) {
    console.error("Failed to enqueue WhatsApp outbox doc:", err.message);
    throw new HttpsError("internal", "Could not enqueue WhatsApp message");
  }
}

// Authenticated callable. Was an open onRequest HTTP endpoint that let ANYONE
// on the internet enqueue a WhatsApp send from our business number (Meta-
// suspension + spam risk — security audit finding #2). Now an onCall, so the
// Firebase platform verifies the caller's ID token; we additionally reject
// anonymous sessions (the TV/pickup board), leaving only signed-in staff.
// No secret binding: the enqueue path writes to the outbox and never calls
// Meta — the token lives only on metaFallbackSweep, which does the Meta send.
exports.sendWhatsApp = onCall(
  { region: "europe-west1" },
  async (request) => {
    const provider = request.auth?.token?.firebase?.sign_in_provider;
    if (!request.auth || provider === "anonymous") {
      throw new HttpsError("unauthenticated", "Sign-in required to send WhatsApp messages.");
    }
    // Nov 2026 audit: sign-up is open, so a signed-in stranger passed the check
    // above and could send any approved template, with free text, to any number
    // from the business account. Staff only: a live /users record.
    await require("./lib/require-staff-record.cjs").requireStaffRecord(admin.database(), request.auth, HttpsError);
    // The store-credit message is sent ONLY by creditWhatsAppNotify/Sweep, for
    // credits the returns desk issued (Junid's hard rule, 25 Nov 2026). No
    // staff login may send it by hand.
    if (request.data && request.data.templateName === CREDIT_WHATSAPP_TEMPLATE) {
      throw new HttpsError("permission-denied", "This message is sent automatically for returns-desk credits only.");
    }
    return enqueueWhatsApp(request.data);
  }
);

// Claim a single outbox doc and deliver it via Meta. The claim-then-send body
// moved VERBATIM to lib/outbox-deliver.cjs so the instant trigger and the
// sweep share ONE code path and the duplicate-safety tests
// (test/outbox-deliver.test.cjs) can drive it without firebase-admin. The
// claim is a Firestore transaction acting as a mutex against every other
// claimer: it proceeds only if the doc is still "pending", so we can never
// double-send a doc someone else already grabbed. Resolves quietly — send
// errors are values and the lib catches its own status-write failures — so
// one bad doc can't abort the sweep. logPrefix labels the calling lane in
// every log line; the sweep's value keeps its historical log strings
// byte-identical for any external Cloud Logging filters.
async function processFallbackDoc(db, docRef, docId, logPrefix) {
  await deliverOutboxDoc({
    db, docRef, docId,
    sendTemplate:     sendViaMetaTemplate,
    maxAttempts:      META_MAX_ATTEMPTS,
    maxInfraAttempts: META_MAX_INFRA_ATTEMPTS,
    serverTimestamp:  () => admin.firestore.FieldValue.serverTimestamp(),
    maskPhone,
    logPrefix,
  });
}

// Scheduled Meta fallback for the WhatsApp outbox. Runs every minute and
// delivers via Meta any "pending" doc the gateway hasn't sent within the grace
// window. Equality-only query (no composite index); age is filtered in memory.
exports.metaFallbackSweep = onSchedule(
  {
    schedule:       "every 1 minutes",
    region:         "europe-west1",
    timeoutSeconds: 120,
    memory:         "256MiB",
    secrets:        [metaToken],
  },
  async () => {
    if (!META_FALLBACK_ENABLED) {
      console.log("metaFallbackSweep: disabled (META_FALLBACK_ENABLED=false)");
      return;
    }

    const db = admin.firestore();
    // 1. Equality-only query — no composite where() on createdAt (that would
    //    need a manual index). Cap the batch so one run stays bounded.
    const snap = await db.collection("whatsapp_outbox")
      .where("status", "==", "pending")
      .limit(50)
      .get();

    // 2. Filter age in memory so the gateway gets first dibs on fresh docs.
    const cutoffMs = Date.now() - FALLBACK_GRACE_SECONDS * 1000;
    const stale = snap.docs.filter((d) => {
      const ca = d.data().createdAt;
      // createdAt is a Firestore Timestamp; skip docs whose serverTimestamp
      // hasn't resolved yet (toMillis unavailable) — they're brand new anyway.
      return ca && typeof ca.toMillis === "function" && ca.toMillis() <= cutoffMs;
    });

    if (stale.length === 0) {
      console.log("metaFallbackSweep: nothing to do", { scanned: snap.size });
      return;
    }
    console.log("metaFallbackSweep: claiming stale pending docs", { stale: stale.length, scanned: snap.size });

    for (const docSnap of stale) {
      await processFallbackDoc(db, docSnap.ref, docSnap.id, "metaFallbackSweep");
    }
  }
);

// ─── INSTANT OUTBOX SEND — event-driven delivery (kills the polling delay) ───
// Fires the moment a doc lands in whatsapp_outbox and delivers it via Meta
// immediately, instead of leaving it for the every-minute sweep.
//
// WHY: the self-hosted gateway VM this outbox was built for NO LONGER EXISTS —
// project marathon-club has zero Compute instances and its static IP
// (marathon-broadcast-ip, 34.59.92.37) sits RESERVED, attached to nothing.
// Every one of the last 3,200 outbox docs was delivered by metaFallbackSweep,
// which by design waits FALLBACK_GRACE_SECONDS (60s, the dead gateway's head
// start) and then polls each minute — a measured 60-126s (median ~95s) added
// to EVERY customer message. This trigger removes that penalty; the sweep
// stays deployed, untouched, as the retry lane and backstop.
//
// DUPLICATE SAFETY (do not weaken): delivery goes through the SAME
// processFallbackDoc → deliverOutboxDoc claim transaction the sweep uses —
// only a "pending" doc can be claimed, and the flip to "sending" commits
// atomically, so a trigger re-fire (Firestore create events are delivered
// at-least-once), an overlapping sweep run, or any future claimer finds the
// doc non-pending and walks away. The producer-side 90s dedupe in
// enqueueWhatsApp is a separate, untouched guard on doc CREATION. retry:false
// below keeps the platform from re-running a crashed invocation on its own.
//
// CRASH WINDOWS, stated honestly: a crash BEFORE the claim commits leaves the
// doc "pending" and the sweep sends it within ~2 min. A crash AFTER the claim
// commits but before the terminal update strands the doc in "sending" — no
// claimer ever touches "sending", so there is NO duplicate, but that doc needs
// manual discovery. This gap is inherited from the sweep (same window existed
// per sweep run); per-message invocations mean more, smaller windows, not a
// new failure mode. DO NOT "fix" it by reverting stale "sending" docs to
// pending: Meta may have accepted the send just before the crash, and a
// revert would then double-send. Recovery must stay a human decision.
//
// Failure semantics are the lib's: a failed Meta send reverts the doc to
// "pending" for the SWEEP to retry (an update never re-fires this create
// trigger), terminal "failed" past META_MAX_ATTEMPTS — as before — or, for a
// preflight (infra) failure that provably sent nothing, past the separate
// META_MAX_INFRA_ATTEMPTS budget.
exports.outboxInstantSend = onDocumentCreated(
  {
    document: "whatsapp_outbox/{docId}",
    region:         "europe-west1",   // verified live: the (default) Firestore DB's locationId is europe-west1
    memory:         "256MiB",
    timeoutSeconds: 120,              // match the sweep; the 60s default would kill a slow Meta call mid-claim
    // The serial sweep was an accidental rate limiter (~1-3 Meta calls/sec,
    // one instance). Without a cap, a bulk enqueue would fan out to ~100
    // concurrent instances hammering one WhatsApp number — Meta throttles,
    // failures burn both attempts, and client-timeout-but-delivered
    // duplicates become load-correlated. 3 instances keeps Meta throughput
    // near the old profile while preserving virtually all of the latency win.
    maxInstances:   3,
    retry:          false,            // the SDK default, stated for the record — see the crash-window note above
    secrets:        [metaToken],
  },
  async (event) => {
    if (!INSTANT_SEND_ENABLED) {
      console.log("outboxInstantSend: disabled (INSTANT_SEND_ENABLED=false)");
      return;
    }
    const db = admin.firestore();
    const docId = event.params.docId;
    // Re-resolve the ref from params rather than trusting the event snapshot:
    // the claim transaction re-reads the doc anyway, so a stale snapshot can
    // never cause a send the current doc state doesn't justify.
    await processFallbackDoc(db, db.collection("whatsapp_outbox").doc(docId), docId, "outboxInstantSend");
  }
);

// Dispatch-hold reveal sweep. A Hub 2 or Hub 3 order marked READY holds its customer
// "order_ready" WhatsApp until notifyReadyAt (= Sent + HUB2_DISPATCH_HOLD_MS, set
// by the app) so the parcel has time to reach the shop. The warehouse tablet must
// NOT be trusted to send it later — it sleeps / closes — so the SERVER owns the
// delayed send. Every minute: send any pending order that is now due, and clear
// the flag without sending if the order left READY (reverted / OOS / collected)
// so a stale hold can never fire. enqueueWhatsApp writes to the same outbox as the
// instant path (with its own 90s dedupe), so a re-run can't double-send.
// The sweep body lives in lib/hold-reveal-sweep.cjs (moved VERBATIM — see the
// invariants documented there, incl. the COST-FIX filtered query from PR #208
// and the null-tolerant claim transaction) so the parity test suite
// (test/hold-reveal-sweep.test.cjs) can drive it without firebase-admin. This
// handler only injects the real deps; `now` is still taken inside the lib
// AFTER the query resolves, exactly as before.
exports.dispatchHoldRevealSweep = onSchedule(
  { schedule: "every 1 minutes", region: "europe-west1", timeoutSeconds: 120, memory: "256MiB" },
  async () => {
    await runHoldRevealSweep({ db: admin.database(), enqueueWhatsApp });
  }
);

// ─── ORDER TOMORROW NOTIFY (owner restoration 2026-08-19) ────────────────────
// The FOURTH order-status message, restored. order_placed / order_ready /
// rder_out_of_stock still fire from the client on their own transitions; this
// one — deleted from WarehouseView by e115cde on 2026-08-08, after which 892
// messages a month went to zero — fires again the moment staff mark an order
// COMING TOMORROW.
//
// SAME trigger, SAME template, SAME timing as before the deletion. What is NOT
// the same is the delivery: the old call was a client-side fire-and-forget,
// which is precisely the shape that once sent a customer the same message 2-5
// times and got the gateway number banned. It now hangs off the WRITE the staff
// action already makes — /orders/{orderId}/status → "coming_tomorrow" — behind
// a create-once claim, so one order is messaged exactly once, ever.
//
// NOT PR #385. That message fires at FULFIL and says the stock is here; this
// one fires at hold-placed time and says it is coming. Nothing here reads or
// writes holdLink, /refill_requests, or anything else #385 owns.
//
// Scoped to the STATUS LEAF: a re-queue that rewrites comingTomorrowAt without
// changing the status never even wakes this. enqueueWhatsApp is the same outbox
// producer with the same 90s dedupe; no new send path, no secret binding. Every
// guard and the failure handling live in lib/order-tomorrow-notify.cjs
// (node-tested, mutation-proven).
//   firebase deploy --only functions:orderTomorrowNotify
exports.orderTomorrowNotify = onValueWritten(
  {
    ref:            "/orders/{orderId}/status",
    instance:       "marathon-club-default-rtdb",
    region:         "europe-west1",
    memory:         "256MiB",
    timeoutSeconds: 60,
    // A transient enqueue failure rethrows, and the status may never change
    // again — without retries that customer is simply never told. The core
    // releases its claim BEFORE rethrowing, so a retry re-claims and re-sends;
    // every other outcome returns rather than throws, so nothing else re-drives.
    retry:          true,
  },
  async (event) => {
    await notifyOrderTomorrow({
      db:      admin.database(),
      enqueueWhatsApp,
      orderId: event.params.orderId,
      before:  event.data.before.val(),
      after:   event.data.after.val(),
    });
  }
);

// ─── LAYBY EXPIRY NOTIFY — WhatsApp 3 days before a layby expires ───────────
// Daily 09:00 SAST. Active laybys (PR #228) whose dueDate is EXACTLY today+3,
// with a phone, get one layby_expiry_3d message each, behind a create-once
// claim at /layby_notify/{laybyId}_expiry_3d. The template's approval is read
// from the WhatsApp Business Account on every run; anything but APPROVED sends
// nothing and says why. Everything lives in lib/layby-expiry-notify.cjs.
// The outbox write is enqueueWhatsApp (same doc, same dedupe); delivery is
// outboxInstantSend from the Meta-registered number.
//   firebase deploy --only functions:laybyExpiryNotify
const WA_BUSINESS_ACCOUNT_ID = "1625835505311366"; // the WABA that owns WA_PHONE_ID
exports.laybyExpiryNotify = onSchedule(
  {
    schedule:       "0 9 * * *",
    timeZone:       "Africa/Johannesburg",
    region:         "europe-west1",
    timeoutSeconds: 300,
    memory:         "256MiB",
    secrets:        [metaToken],
    // A failed claim or a transient enqueue failure throws (after the rest of
    // the run); claims make a re-run safe, so let the scheduler re-drive it.
    retryCount:     3,
  },
  async () => {
    await runLaybyExpiryNotify({
      db: admin.database(),
      enqueueWhatsApp,
      fetchTemplates: async () => {
        const token = metaToken.value();
        if (!token) return { error: { message: "meta-whatsapp-token not available to this function" } };
        const url = `https://graph.facebook.com/v20.0/${WA_BUSINESS_ACCOUNT_ID}/message_templates`
          + `?name=${encodeURIComponent(LAYBY_EXPIRY_TEMPLATE)}&fields=name,status,language,category`;
        const res = await fetch(url, { headers: { Authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(20_000) });
        return res.json();
      },
    });
  }
);

// ─── STORE CREDIT WHATSAPP — the returns desk's slip (Junid, 25 Nov 2026) ────
// The Concrete iPad ("Jafer Till", marathon-pos-app's returns-only login) has
// no printer; each store credit it issues pushes one entry to
// /pos/credit_whatsapp_queue and the customer gets store_credit_issued from the
// Meta-registered number (via enqueueWhatsApp → outboxInstantSend). Every
// guard — the creator's flag, the real ledger txn, the ledgerId claim, the
// template's approval — lives in lib/credit-whatsapp-notify.cjs (node-tested).
//   firebase deploy --only functions:creditWhatsAppNotify,functions:creditWhatsAppSweep
const fetchCreditTemplate = async () => {
  const token = metaToken.value();
  if (!token) return { error: { message: "meta-whatsapp-token not available to this function" } };
  const url = `https://graph.facebook.com/v20.0/${WA_BUSINESS_ACCOUNT_ID}/message_templates`
    + `?name=${encodeURIComponent(CREDIT_WHATSAPP_TEMPLATE)}&fields=name,status,language,category`;
  const res = await fetch(url, { headers: { Authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(20_000) });
  return res.json();
};
// The producer for this one template: no 90s text dedupe (the ledgerId claim
// is the dedupe, and two equal credits a minute apart are two messages).
// The doc id is fixed per credit (credit_{ledgerId}) and created with create(),
// so no retry or claim takeover can ever enqueue the same credit twice.
const enqueueCreditWhatsApp = (req, { docId } = {}) => enqueueWhatsApp(req, { dedupe: false, docId });

// The moment an entry lands. Not approved yet → it stays queued (no throw);
// a transient failure releases its claim and leaves it for the sweep.
exports.creditWhatsAppNotify = onValueCreated(
  {
    ref:            "/pos/credit_whatsapp_queue/{queueId}",
    instance:       "marathon-club-default-rtdb",
    region:         "europe-west1",
    memory:         "256MiB",
    timeoutSeconds: 60,
    retry:          false,   // the 15-minute sweep owns every retry
    secrets:        [metaToken],
  },
  async (event) => {
    await creditWhatsApp.notifyOne({
      db: admin.database(),
      enqueueWhatsApp: enqueueCreditWhatsApp,
      fetchTemplates: fetchCreditTemplate,
      queueId: event.params.queueId,
    });
  }
);

// The backlog, every 15 minutes: key-ordered and bounded (the queue holds only
// what is still owed — settled entries are deleted), so the run after approval
// lands sends everything that waited for it.
exports.creditWhatsAppSweep = onSchedule(
  {
    schedule:       "every 15 minutes",
    timeZone:       "Africa/Johannesburg",
    region:         "europe-west1",
    timeoutSeconds: 300,
    memory:         "256MiB",
    secrets:        [metaToken],
    retryCount:     0,       // the next run is 15 minutes away; claims make it idempotent
  },
  async () => {
    await creditWhatsApp.runSweep({
      db: admin.database(),
      enqueueWhatsApp: enqueueCreditWhatsApp,
      fetchTemplates: fetchCreditTemplate,
    });
  }
);

// ─── HOLD AVAILABILITY NOTIFY (owner reinstatement 2026-08-19) ───────────────
// The customer WhatsApp for held items, restored — at FULFIL, when the stock is
// physically there, never at hold-placed time (the old "available tomorrow"
// send was deleted in e115cde and stays deleted).
//
// It hangs off the WRITE the Fulfil action already makes, not off the button:
// /refill_requests/{id}/status → "fulfilled". That keeps the combined refill
// list byte-identical — a hold line stays an ordinary request row with no
// badge, no order number, no customer name and no second button — and keeps the
// send off a tablet that might sleep, drop its connection, or fire twice.
//
// Scoped to the STATUS LEAF, not the whole record: a partial fulfil writes
// qty/sentQty and this never even wakes. enqueueWhatsApp is the same outbox
// producer the app's sendWhatsApp callable uses, with the same 90s dedupe;
// there is no new send path and no secret binding here (the Meta token lives
// only on metaFallbackSweep). Every guard, the merged-line rule and the failure
// handling live in lib/hold-availability-notify.cjs (node-tested).
//   firebase deploy --only functions:holdAvailabilityNotify
exports.holdAvailabilityNotify = onValueWritten(
  {
    ref:            "/refill_requests/{requestId}/status",
    instance:       "marathon-club-default-rtdb",
    region:         "europe-west1",
    memory:         "256MiB",
    timeoutSeconds: 60,
    // A transient enqueue failure rethrows, and the status will never change
    // again — without retries that customer is simply never told. The core
    // releases its claim BEFORE rethrowing, so a retry re-claims and re-sends;
    // every other outcome returns rather than throws, so nothing else re-drives.
    // (CodeRabbit #385.)
    retry:          true,
  },
  async (event) => {
    await notifyHoldAvailability({
      db:        admin.database(),
      enqueueWhatsApp,
      requestId: event.params.requestId,
      before:    event.data.before.val(),
      after:     event.data.after.val(),
    });
  }
);

// ─── FIRST BATCH DIRECT TO SHOP: HUB 2'S DEFERRED LEG ────────────────────────
// A Missing Products Solve can raise a SHOP's own request from Central (tagged
// createdFrom.firstBatch). When that row is fulfilled, partially sent or
// cancelled, Hub 2's own request from Central is raised here — once, with an
// engine lock, sized from what Central still has. It runs server-side because
// (a) no browser may need to stay open for it and (b) /refill_engine/open is
// not client-writable, and without the lock the next scan would raise a second
// hub2<-central request beside it. All logic and every scoped read live in
// lib/first-batch.cjs (node-tested against the fake RTDB). Every non-transient
// outcome RETURNS; only real I/O failures throw, so retry re-drives exactly
// those. Whole-node ref (not /status): a partial send writes sentQty and qty,
// never status. The handler re-reads the row and exits early on its own
// marker writes.
// ─── THE SCAN IS THE ONLY REQUESTER — the guard (Junid, 1 Nov 2026) ──────────
// Every NEW /refill_requests row must be the scan's or a Solve's
// (lib/request-source.cjs: the requestSource tag, or the shape those writers
// have always used). Anything else is cancelled while untouched
// (cancelReason "not_scan_source") and logged for Junid at
// /refill_engine/rejectedRequests/{id}. RE-READS the row in a transaction —
// never trusts event.data.after (a trigger can be delivered late). A row a
// person already started sending is left alone and only logged.
//   firebase deploy --only functions:refillRequestSourceGuard
exports.refillRequestSourceGuard = onValueCreated(
  {
    ref:            "/refill_requests/{requestId}",
    instance:       "marathon-club-default-rtdb",
    region:         "europe-west1",
    memory:         "256MiB",
    timeoutSeconds: 60,
    retry:          false,
  },
  async (event) => {
    // onValueCreated: only a null → value write invokes this (never a fulfil,
    // a pick claim or a shadow re-sync — Sonnet, #833).
    const rs = require("./lib/request-source.cjs");
    const id = event.params.requestId;
    const source = rs.classifyRequestSource(event.data.val());
    if (source === rs.REQUEST_SOURCE.SOLVE) {
      // Hub 1 and Hub 2 never share a sneaker: only a Solve line at those two
      // reads anything here, and everything else returns without a read.
      const nowIso = new Date().toISOString();
      try {
        const res = await require("./lib/solve-seat.cjs").enforceMarathonSolveSeat({
          db: admin.database(), id, rr: event.data.val(), nowIso,
        });
        if (res.refused) console.warn(`refillRequestSourceGuard: seat refused ${id}, cancelled=${res.cancelled}`);
      } catch (e) {
        // The line stands, unchecked: say so where Junid reads refusals.
        console.error(`refillRequestSourceGuard: seat check failed for ${id}: ${e?.message || e}`);
        await admin.database().ref(`${rs.REJECTED_LOG}/${id}`).set(rs.rejectionRecord(id, event.data.val(), { nowIso, cancelled: false, reason: "check_failed" })).catch(() => {});
      }
      return;
    }
    if (source === rs.REQUEST_SOURCE.PINE) {
      // Pine designer move (Junid, 5 Dec 2026): one keyed read — THIS row's id
      // must be registered under its batch on the server-only runs node (the
      // raise script writes the ids before the rows). A batch id alone is
      // readable by staff and so proves nothing (architect review, #1121).
      const db = admin.database();
      const batch = event.data.val()?.createdFrom?.batch;
      const reg = await db.ref(`${rs.PINE_RUNS}/${batch}/ids/${id}`).once("value").then((x) => x.val()).catch(() => undefined);
      if (reg) return;
      if (reg === undefined) {
        // The read failed: the row stands, unchecked — say so where Junid reads refusals.
        await db.ref(`${rs.REJECTED_LOG}/${id}`).set(rs.rejectionRecord(id, event.data.val(), { nowIso: new Date().toISOString(), cancelled: false, reason: "check_failed" })).catch(() => {});
        return;
      }
      const nowIso = new Date().toISOString();
      const res = await db.ref(`refill_requests/${id}`).transaction((cur) => rs.rejectUnregisteredPineTxn(cur, { nowIso }));
      const after = res.snapshot.val();
      await db.ref(`${rs.REJECTED_LOG}/${id}`).set(rs.rejectionRecord(id, after || event.data.val(), { nowIso, cancelled: !!(after && after.cancelReason === rs.REJECT_REASON), reason: "pine_batch_unregistered" }));
      return;
    }
    if (source !== null) return;   // scan — the common case, no read
    const db = admin.database();
    const nowIso = new Date().toISOString();
    let seen = null;
    const res = await db.ref(`refill_requests/${id}`).transaction((cur) => {
      seen = cur;
      return rs.rejectTxn(cur, { nowIso });
    });
    const after = res.snapshot.val();
    // Judged from the row as it now stands, so a redelivered event (row already
    // cancelled, transaction aborted) logs the same truth (Sonnet, #833).
    const cancelled = !!(after && after.cancelReason === rs.REJECT_REASON);
    const rr = after || seen || event.data.val();
    if (rs.classifyRequestSource(rr) !== null) return;   // re-read says scan/Solve after all
    await db.ref(`${rs.REJECTED_LOG}/${id}`).set(rs.rejectionRecord(id, rr, { nowIso, cancelled }));
    console.warn(`refillRequestSourceGuard: ${cancelled ? "cancelled" : "logged (already touched)"} ${id} — via ${rr?.createdFrom?.via || "?"}, ${rr?.requestingLocation || "?"} ${rr?.productId || "?"} ${rr?.size ?? ""}`);
  }
);

// A Solve's seat at Hub 3, Pine or Concrete (lib/concrete-division.cjs): the
// seats node is server-only. Refuses Hub 1 + Hub 2 on the server too.
exports.seatDivisionSolve = onCall(
  { region: "europe-west1", timeoutSeconds: 30, memory: "256MiB" },
  async (request) => {
    const { applyDivisionSeat, DivisionSeatError } = require("./lib/concrete-division.cjs");
    try {
      return await applyDivisionSeat({
        db: admin.database(), callerUid: request.auth?.uid || null, data: request.data, nowIso: new Date().toISOString(),
      });
    } catch (e) {
      if (e instanceof DivisionSeatError) throw new HttpsError(e.code, e.message);
      throw e;
    }
  },
);

// ─── S66 AUTO-SOLVE AT INTAKE (Junid, 10 Dec 2026) — lib/intake-autosolve.cjs ─
// A new sneaker or clothing item saved into Central is decided and planned
// here; the saving device's pop-up then MOVES it one size per tap through
// intakeAutoSolveConfirm — on the spot, never a refill request (S68, Junid
// 11 Dec 2026). The trigger moves nothing.
//   firebase deploy --only functions:intakeAutoSolve,functions:intakeAutoSolveConfirm,functions:intakeAutoSolveChoose,functions:intakeAutoSolvePatterns
exports.intakeAutoSolve = onValueCreated(
  {
    ref:            "/products/{pid}",
    instance:       "marathon-club-default-rtdb",
    region:         "europe-west1",
    memory:         "256MiB",
    timeoutSeconds: 60,
    retry:          false,
  },
  async (event) => {
    const { decideIntake } = require("./lib/intake-autosolve.cjs");
    try {
      const res = await decideIntake({ db: admin.database(), pid: event.params.pid, product: event.data.val(), nowMs: Date.now(), retries: 4, delayMs: 5000 });
      if (!res?.skipped) console.log("intakeAutoSolve:", event.params.pid, JSON.stringify(res));
    } catch (e) {
      console.error(`intakeAutoSolve: ${event.params.pid} ${String(e?.message || e)}`);
    }
  }
);

exports.intakeAutoSolveConfirm = onCall(
  { region: "europe-west1", timeoutSeconds: 30, memory: "256MiB" },
  async (request) => {
    const { confirmIntakeSize, IntakeError } = require("./lib/intake-autosolve.cjs");
    const provider = request.auth?.token?.firebase?.sign_in_provider;
    if (!request.auth?.uid || provider === "anonymous") throw new HttpsError("unauthenticated", "Sign in first.");
    const db = admin.database();
    try {
      return await confirmIntakeSize({
        db, uid: request.auth.uid, isSuper: isSuperAdminToken(request.auth.token), data: request.data, nowMs: Date.now(),
      });
    } catch (e) {
      if (e instanceof IntakeError) throw new HttpsError(e.code, e.message);
      throw e;
    }
  },
);

// S131: staff cancel one location's step of the pop-up (X + "Are you sure?").
exports.intakeAutoSolveCancel = onCall(
  { region: "europe-west1", timeoutSeconds: 30, memory: "256MiB" },
  async (request) => {
    const { cancelIntakeStep, IntakeError } = require("./lib/intake-autosolve.cjs");
    const provider = request.auth?.token?.firebase?.sign_in_provider;
    if (!request.auth?.uid || provider === "anonymous") throw new HttpsError("unauthenticated", "Sign in first.");
    try {
      return await cancelIntakeStep({
        db: admin.database(), uid: request.auth.uid, isSuper: isSuperAdminToken(request.auth.token), data: request.data, nowMs: Date.now(),
      });
    } catch (e) {
      if (e instanceof IntakeError) throw new HttpsError(e.code, e.message);
      throw e;
    }
  },
);

// Clothing with no certain pattern: staff tap Marathon or Trophy (twice).
exports.intakeAutoSolveChoose = onCall(
  { region: "europe-west1", timeoutSeconds: 30, memory: "256MiB" },
  async (request) => {
    const { chooseClothingShop, chooseSneakerHub, IntakeError } = require("./lib/intake-autosolve.cjs");
    const provider = request.auth?.token?.firebase?.sign_in_provider;
    if (!request.auth?.uid || provider === "anonymous") throw new HttpsError("unauthenticated", "Sign in first.");
    try {
      // S70: { pid, shop } answers "Marathon or Trophy?"; { pid, hub } is a sneaker's Hub 1 / Hub 2 choice.
      if (request.data && request.data.hub !== undefined) return await chooseSneakerHub({ db: admin.database(), uid: request.auth.uid, isSuper: isSuperAdminToken(request.auth.token), data: request.data, nowMs: Date.now() });
      return await chooseClothingShop({ db: admin.database(), uid: request.auth.uid, isSuper: isSuperAdminToken(request.auth.token), data: request.data, nowMs: Date.now() });
    } catch (e) {
      if (e instanceof IntakeError) throw new HttpsError(e.code, e.message);
      throw e;
    }
  },
);

// S69 (Junid 11 Dec 12:36): stock received at Central into an EXISTING sneaker
// or clothing product gets the same intake pop-up (never the old wizard).
//   firebase deploy --only functions:intakeAutoSolveRestock
exports.intakeAutoSolveRestock = onCall(
  { region: "europe-west1", timeoutSeconds: 60, memory: "256MiB" },
  async (request) => {
    const { restockIntake, IntakeError } = require("./lib/intake-autosolve.cjs");
    const provider = request.auth?.token?.firebase?.sign_in_provider;
    if (!request.auth?.uid || provider === "anonymous") throw new HttpsError("unauthenticated", "Sign in first.");
    try {
      return await restockIntake({ db: admin.database(), uid: request.auth.uid, isSuper: isSuperAdminToken(request.auth.token), data: request.data, nowMs: Date.now() });
    } catch (e) {
      if (e instanceof IntakeError) throw new HttpsError(e.code, e.message);
      throw e;
    }
  },
);

// The brand patterns the trigger reads, rebuilt at 05:30 SA from the two
// Marathon hubs' stock (paged) — and on demand by Junid (super admin).
// S66 (Junid, 15 Dec 2026 12:42): a pop-up raised again for a product it
// skipped stays showing on the loading phone until staff answer it — and stops
// by itself once answered, skipped, undone, empty at Central, at a shop, or
// requested. Deploy scoped: firebase deploy --only functions:intakeReraiseSweep
exports.intakeReraiseSweep = onSchedule(
  { schedule: "every 30 minutes", timeZone: "Africa/Johannesburg", region: "europe-west1", timeoutSeconds: 120, memory: "256MiB" },
  async () => {
    const { reraiseSweep, followUpSweep } = require("./lib/intake-autosolve.cjs");
    const out = await reraiseSweep({ db: admin.database(), nowMs: Date.now() });
    if (out.kept || Object.keys(out.stopped).length) console.log("intakeReraiseSweep", JSON.stringify(out));
    // A receipt that landed while its product's question was being carried
    // is asked about once that question is finished (Junid 15 Dec 14:15).
    const fu = await followUpSweep({ db: admin.database(), nowMs: Date.now() });
    if (fu.asked || fu.waiting || fu.dropped) console.log("intakeFollowUp", JSON.stringify(fu));
  },
);

exports.intakeAutoSolvePatterns = onSchedule(
  { schedule: "30 5 * * *", timeZone: "Africa/Johannesburg", region: "europe-west1", timeoutSeconds: 540, memory: "512MiB" },
  async () => {
    const { refreshSneakerPatterns, refreshClothingPatterns, qualifies } = require("./lib/intake-autosolve.cjs");
    const p = await refreshSneakerPatterns({ db: admin.database(), nowMs: Date.now() });
    const c = await refreshClothingPatterns({ db: admin.database(), nowMs: Date.now() });
    console.log(`intakeAutoSolvePatterns: sneakers ${Object.keys(p).length} brands, ${Object.values(p).filter(qualifies).length} qualify; clothing ${Object.keys(c).length} patterns, ${Object.values(c).filter(qualifies).length} qualify`);
  }
);

// S66: a manual Central transfer clears the matching open request, size by
// size, judged from the ledger (lib/manual-transfer-clear.cjs).
//   firebase deploy --only functions:manualTransferClear
exports.manualTransferClear = onCall(
  { region: "europe-west1", timeoutSeconds: 60, memory: "256MiB" },
  async (request) => {
    const { clearForTransfer, ClearError } = require("./lib/manual-transfer-clear.cjs");
    try {
      return await clearForTransfer({ db: admin.database(), uid: request.auth?.uid || null, data: request.data, nowIso: new Date().toISOString() });
    } catch (e) {
      if (e instanceof ClearError) throw new HttpsError(e.code, e.message);
      throw e;
    }
  },
);

exports.firstBatchLeg = onValueWritten(
  {
    ref:            "/refill_requests/{requestId}",
    instance:       "marathon-club-default-rtdb",
    region:         "europe-west1",
    memory:         "256MiB",
    timeoutSeconds: 60,
    retry:          true,
  },
  async (event) => {
    if (!event.data.after.exists()) return;   // a deleted row has no leg to raise
    const { processFirstBatchRequest } = require("./lib/first-batch.cjs");
    const res = await processFirstBatchRequest({ db: admin.database(), requestId: event.params.requestId });
    if (res && (res.raised || res.none || res.deferredTo)) console.log("firstBatchLeg:", event.params.requestId, JSON.stringify(res));
  }
);

// ─── SHOPIFY INVENTORY: MARK WHAT MOVED ──────────────────────────────────────
// The storefront was overselling. reconcile.mjs writes a product's inventory to
// Shopify exactly once — at the moment it goes live — and never again, so a
// product's quantity on the shop froze on its publish day while stock kept
// moving in the shops. Measured 2026-09-04 over 1,152 live products: 564
// drifted, 1,190 variants, and 220 variants OFFERED FOR SALE against an app
// quantity of zero.
//
// This is the half that could not be built before, because it needs a database
// trigger. It writes ONE small counter key per changed product;
// scripts/shopify/inventorySync.mjs drains those keys on the Mac mini's
// two-minute commit tick. The alternative — sweeping /stock — is a 5.36 MB read
// every two minutes, ~2.6 GB a day, to usually learn that nothing moved.
//
// Scoped to /stock/{loc}/{pid}, so ONE movement wakes it ONCE however many
// size cells it touched. Every decision (unsellable locations, the per-size
// comparison, the live-on gate, the fresh re-read of the changed cells) lives
// in lib/shopify-inventory-dirty.cjs and is node-tested.
//
// retry: false ON PURPOSE. A missed mark is repaired by the very next movement
// on that product, and by the reconciler's own periodic full pass — while a
// retry storm on a hot stock node would multiply invocations against the one
// path the whole shop floor writes through. The counter is idempotent-ish by
// design (over-marking is free), so this is the cheap side to fail on.
//   firebase deploy --only functions:shopifyInventoryDirty
exports.shopifyInventoryDirty = onValueWritten(
  {
    ref:            "/stock/{loc}/{pid}",
    instance:       "marathon-club-default-rtdb",
    region:         "europe-west1",
    memory:         "256MiB",
    timeoutSeconds: 60,
    retry:          false,
  },
  async (event) => {
    try {
      await markInventoryDirty(
        {
          db:        admin.database(),
          increment: (n) => admin.database.ServerValue.increment(n),
          log:       () => {},
        },
        {
          loc:    event.params.loc,
          pid:    event.params.pid,
          before: event.data.before.val(),
        }
      );
    } catch (e) {
      // NEVER let this throw into the stock write path's retry machinery. The
      // marker is an optimisation over a full sweep; failing to write one costs
      // a delayed correction, and the next movement on this product writes it
      // again. Failing LOUDLY here would put retries on the busiest node in the
      // database for no gain.
      console.error(`shopifyInventoryDirty: ${String(e?.message || e)}`);
    }
  }
);

// ─── SHOPIFY PRICE MARKER: an app price edit reaches the website ────────────
// The reconciler priced a product on Shopify only when it went live, so a
// later retail edit in the app never reached the website (Travis Scott
// p1778140291773: R700 in the app, R450 online, 6 Nov 2026). This writes one
// counter key per edited LISTED product; scripts/shopify/priceSync.mjs drains
// it on the next commit tick. Decision logic in lib/shopify-price-dirty.cjs.
// retry: false — the reconciler's price backstop re-checks every live product.
//   firebase deploy --only functions:shopifyPriceDirty
exports.shopifyPriceDirty = onValueWritten(
  {
    ref:            "/products/{pid}/retailPrice",
    instance:       "marathon-club-default-rtdb",
    region:         "europe-west1",
    memory:         "256MiB",
    timeoutSeconds: 60,
    retry:          false,
  },
  async (event) => {
    try {
      await markPriceDirty(
        {
          db:        admin.database(),
          increment: (n) => admin.database.ServerValue.increment(n),
          log:       () => {},
        },
        { pid: event.params.pid, before: event.data.before.val() }
      );
    } catch (e) {
      console.error(`shopifyPriceDirty: ${String(e?.message || e)}`);
    }
  }
);

// ─── SHOPIFY PRICE MARKER, STOCK PRICE: the website price is worked out from it ──
// (scripts/shopify/priceSync.mjs ruleUplift). Same marker and drain as above.
//   firebase deploy --only functions:shopifyStockPriceDirty
exports.shopifyStockPriceDirty = onValueWritten(
  {
    ref:            "/products/{pid}/stockPrice",
    instance:       "marathon-club-default-rtdb",
    region:         "europe-west1",
    memory:         "256MiB",
    timeoutSeconds: 60,
    retry:          false,
  },
  async (event) => {
    try {
      await markPriceDirty(
        {
          db:        admin.database(),
          increment: (n) => admin.database.ServerValue.increment(n),
          log:       () => {},
        },
        { pid: event.params.pid, before: event.data.before.val(), field: "stockPrice" }
      );
    } catch (e) {
      console.error(`shopifyStockPriceDirty: ${String(e?.message || e)}`);
    }
  }
);

// ─── SHOPIFY RRP MARKER: the 65% / 70% chip reaches the website ─────────────
// The struck-through RRP on Shopify is derived at push time from the app price
// and /shopify_publish/{pid}/rrpDiscountPct (scripts/shopify/priceSync.mjs).
// A chip tap writes only that key, so this marks the product's price dirty and
// the reconciler re-pushes price + compareAtPrice on its next tick. Same
// marker, same drain, same backstop as shopifyPriceDirty above.
//   firebase deploy --only functions:shopifyRrpDirty
exports.shopifyRrpDirty = onValueWritten(
  {
    ref:            "/shopify_publish/{pid}/rrpDiscountPct",
    instance:       "marathon-club-default-rtdb",
    region:         "europe-west1",
    memory:         "256MiB",
    timeoutSeconds: 60,
    retry:          false,
  },
  async (event) => {
    try {
      await markRrpDirty(
        {
          db:        admin.database(),
          increment: (n) => admin.database.ServerValue.increment(n),
          log:       () => {},
        },
        { pid: event.params.pid, before: event.data.before.val() }
      );
    } catch (e) {
      console.error(`shopifyRrpDirty: ${String(e?.message || e)}`);
    }
  }
);

// ─── META-READY PHOTO: a square copy of every new primary photo ─────────────
// Junid, 25 Oct 2026. Stored alongside the primary (products/{pid}/meta/…,
// pointer /products/{pid}/photoMeta), never replacing it. All of it is in
// primaryPhoto/metaReady.cjs and lib/meta-ready.cjs (sharp only — local,
// free). retry: false — the reconciler makes a missing one at create time.
//   firebase deploy --only functions:primaryPhotoMetaReady
exports.primaryPhotoMetaReady = onValueWritten(
  {
    ref:            "/products/{pid}/photoUrl",
    instance:       "marathon-club-default-rtdb",
    region:         "europe-west1",
    memory:         "1GiB",
    timeoutSeconds: 120,
    concurrency:    2,      // a few full-size rasters each — never 80 at once
    retry:          false,
  },
  async (event) => {
    if (event.data.after.val() == null) return;   // a removed photo has nothing to copy
    try {
      const { ensureMetaReady } = require("./primaryPhoto/metaReady.cjs");
      await ensureMetaReady({ db: admin.database(), bucket: admin.storage().bucket(STORAGE_BUCKET), sharp: require("sharp") }, event.params.pid);
    } catch (e) {
      console.error(`primaryPhotoMetaReady ${event.params.pid}: ${String(e?.message || e)}`);
    }
  }
);

// ─────────────────────────────────────────────────────────────────────────────
// WhatsApp broadcast proxy (Phase 1)
// ─────────────────────────────────────────────────────────────────────────────
// Two Gen 2 callable functions that act as an authenticated proxy between the
// PWA and the broadcast service VM at http://34.59.92.37.
//
//   getBroadcastGroups → GET  /api/groups     (list available WhatsApp groups)
//   sendBroadcast      → POST /api/broadcast  (send caption + media to groups)
//
// Only a super admin (Junid or Jafer — lib/super-admins.cjs) may invoke these. The VM's bearer token
// is read from Secret Manager (secret name: broadcast-service-token) and is
// never logged, returned, or otherwise exposed to the caller.
// ─────────────────────────────────────────────────────────────────────────────

const broadcastToken   = defineSecret("broadcast-service-token");
const BROADCAST_VM_URL = "http://34.59.92.37";
const { JUNID_EMAIL, SUPER_ADMIN_EMAILS, isSuperAdmin, isSuperAdminToken } = require("./lib/super-admins.cjs");

function assertAdmin(request) {
  if (!isSuperAdminToken(request.auth?.token)) {
    throw new HttpsError("permission-denied", "Admin only.");
  }
}

// ─── PHOTO GENERATION — ITS OWN GATE ─────────────────────────────────────────
// generateProductPhotos used to sit behind assertAdmin, i.e. the super-admin
// email and nobody else. That is why "let someone regenerate a photo" had no
// answer short of making them the owner: there was no smaller grant to give.
//
// This gate accepts the super-admin OR an account carrying the named permission
// `photo_generation`, and NOTHING else about that account matters — not its
// role, not its stockRole, not any other permission. It is deliberately the
// narrowest possible grant, because the thing it opens spends money on every
// call (~$0.067 a white-background image, ~$0.134 a house-style one).
//
// WHY THE FLAG AND NOT THE ARRAY: the source of truth for a grant is the
// `permissions` array, but this reads /users/{uid}/permFlags/photo_generation —
// the same scalar the RTDB rules read (see permFlagsFor in
// src/components/permissionCatalog.js). Reading the same field as the rules
// means a server refusal and a client refusal can never disagree; reading the
// array here would let the two drift the moment a mirror write failed. Both are
// written in one update(), so in practice they agree — this just makes the
// server take its answer from the field that is hardest to fake.
//
// FAIL CLOSED: an RTDB read error refuses. A gate that opens when the database
// is unreachable is not a gate.
async function assertPhotoGeneration(request) {
  if (isSuperAdminToken(request.auth?.token)) return;
  const uid = request.auth?.uid;
  if (!uid) throw new HttpsError("permission-denied", "Sign in required.");
  let granted = false;
  try {
    const snap = await admin.database().ref(`users/${uid}/permFlags/photo_generation`).once("value");
    granted = snap.val() === true;
  } catch (err) {
    console.error("assertPhotoGeneration: permission read failed:", err.message);
    throw new HttpsError("unavailable", "Could not check permissions. Try again.");
  }
  if (!granted) {
    throw new HttpsError("permission-denied", "Photo generation permission required.");
  }
}

// ─── ENGINE POLICY — ITS OWN GATE ────────────────────────────────────────────
// setCategoryPolicy sat behind assertAdmin — the super-admin email and nobody
// else — until 2026-08-27, when the owner asked for a second person (MC) to be
// able to change the category map. There was no lesser grant to give: no
// permission, no role and no stockRole opened that screen.
//
// So it gets the `photo_generation` treatment, for the same reason: the
// narrowest possible grant, read from the SAME scalar the client gate reads
// (/users/{uid}/permFlags/engine_policy — see permFlagsFor in
// src/components/permissionCatalog.js). Reading the array instead would let a
// client answer and a server answer drift the moment a mirror write failed.
//
// Nothing else about the account matters: not its role, not its stockRole, not
// any other permission. Note in particular that a stockRole 'admin' does NOT
// open this — those accounts can already write /config/refillEngine directly
// through the SDK, which is a live-rules hole this gate cannot close and does
// not pretend to (see the module header in lib/category-policy-write.cjs).
//
// FAIL CLOSED: an RTDB read error refuses. A gate that opens when the database
// is unreachable is not a gate.
async function assertEnginePolicy(request) {
  if (isSuperAdminToken(request.auth?.token)) return;
  const uid = request.auth?.uid;
  if (!uid) throw new HttpsError("permission-denied", "Sign in required.");
  let granted = false;
  try {
    const snap = await admin.database().ref(`users/${uid}/permFlags/engine_policy`).once("value");
    granted = snap.val() === true;
  } catch (err) {
    console.error("assertEnginePolicy: permission read failed:", err.message);
    throw new HttpsError("unavailable", "Could not check permissions. Try again.");
  }
  if (!granted) {
    throw new HttpsError("permission-denied", "Engine Policy permission required.");
  }
}

exports.getBroadcastGroups = onCall(
  { region: "us-central1", secrets: [broadcastToken] },
  async (request) => {
    assertAdmin(request);

    let res, body;
    try {
      res  = await fetch(`${BROADCAST_VM_URL}/api/groups`, {
        headers: { Authorization: `Bearer ${broadcastToken.value()}` },
      });
      body = await res.json();
    } catch (err) {
      console.error("getBroadcastGroups: VM unreachable:", err.message);
      throw new HttpsError("unavailable", "Broadcast service unreachable.");
    }

    if (!res.ok) {
      console.error("getBroadcastGroups: VM returned", res.status);
      throw new HttpsError("internal", `Broadcast service error (HTTP ${res.status}).`);
    }

    return body;
  }
);

exports.sendBroadcast = onCall(
  { region: "us-central1", secrets: [broadcastToken], timeoutSeconds: 540 },
  async (request) => {
    assertAdmin(request);

    const { groupIds, caption, mediaUrls } = request.data || {};

    if (!Array.isArray(groupIds) || groupIds.length === 0) {
      throw new HttpsError("invalid-argument", "groupIds must be a non-empty array.");
    }
    const hasCaption = typeof caption === "string" && caption.trim().length > 0;
    const hasMedia   = Array.isArray(mediaUrls) && mediaUrls.length > 0;
    if (!hasCaption && !hasMedia) {
      throw new HttpsError("invalid-argument", "Provide a caption, media, or both.");
    }

    console.log("sendBroadcast:", {
      groupCount:  groupIds.length,
      captionLen:  (caption || "").length,
      mediaCount:  (mediaUrls || []).length,
      by:          request.auth.token.email,
    });

    let res, body;
    try {
      res  = await fetch(`${BROADCAST_VM_URL}/api/broadcast`, {
        method:  "POST",
        headers: {
          Authorization:  `Bearer ${broadcastToken.value()}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ groupIds, caption, mediaUrls }),
      });
      body = await res.json();
    } catch (err) {
      console.error("sendBroadcast: VM unreachable:", err.message);
      throw new HttpsError("unavailable", "Broadcast service unreachable.");
    }

    if (!res.ok) {
      console.error("sendBroadcast: VM returned", res.status);
      throw new HttpsError("internal", `Broadcast service error (HTTP ${res.status}).`);
    }

    return body;
  }
);

// ─────────────────────────────────────────────────────────────────────────────
// AI Reorder Planner — backend (Phase 13A + Phase 1 UI prep)
// ─────────────────────────────────────────────────────────────────────────────
// analyzeReorderNeeds is a Gen 2 admin-only callable that produces a structured
// reorder plan and writes it to /insights/reorderPlan for the dashboard. Since
// Phase 3 it runs in one of two modes:
//
//   • DEMAND-DRIVEN (primary, pure reasoner) — the client sends
//     request.data.demand: TRUE DEMAND (sold + out-of-stock, per product AND per
//     size) pre-computed by marathon-ai's shared demand engine and slimmed by
//     buildReorderPayload. The function reasons over those aggregates and never
//     re-derives demand. No catalog cap, OOS counted in every quantity, cycle =
//     the real catalog window (demand.cycleDays). See lib/reorder-demand.cjs for
//     the input contract and buildDemandDrivenPlan above.
//   • LEGACY (fallback) — no `demand` supplied (cron / old client / unknown
//     schema). The function reads /products, /orders, /insights_log itself and
//     runs the old internal aggregation (aggregatePerProduct), capped at
//     REORDER_TOP_N. Kept only as a safety net during rollout.
//
// Shared by both modes:
//   1. Gate the call:
//      a) /insights/reorderPlan/status — reject if state === "running" within
//         REORDER_CONCURRENT_LOCK_MS (concurrent-run protection).
//      b) /insights/reorderPlan/latest — reject if generatedAt is within
//         REORDER_RATE_LIMIT_MS, unless the super-admin passes { force: true }.
//   2. Write state = "running" to /insights/reorderPlan/status so the UI can
//      reflect progress without holding the callable open for the full run.
//   3. Read the admin's businessContext memory and include it in the prompt.
//   4. Call Claude (strict JSON, one parse retry per call/batch).
//   5. persistReorderPlan → /insights/reorderPlan/latest (UI renders from cache,
//      survives the 70 s callable client-timeout: fire-and-forget + poll RTDB).
//   6. logReorderUsage → /aiAssistant/usage/{YYYY-MM-DD}/{pushKey}: token counts
//      + cost only, no API key, no prompt.
//   7. Write state = "idle" (or "error") to status in a finally block so the UI
//      is never left thinking a run is still active.
//
// The callable still returns { plan, meta } on success for the rare awaited
// caller — the UI doesn't await, but the contract is preserved.
//
// Sizing: heavy-compute, owner-triggered. 1 GiB memory and 900 s timeout cover
// batched demand reasoning / full-history aggregation for typical catalogs.
// ─────────────────────────────────────────────────────────────────────────────

const anthropicApiKey = defineSecret("anthropic-api-key");

// Model + sizing. Switched from Sonnet 4.6 to Haiku 4.5: the reorder analysis
// is structured-JSON output with a tight schema and clear instructions —
// exactly the workload Haiku handles well at ~3-5x the speed of Sonnet.
// Sonnet stays reserved for the chat interface (marathon-ai) where
// conversational quality matters. REORDER_TOP_N dropped from 200 to 50 per
// set (active + dormant) because output generation time is dominated by
// per-product reasoning, and the long tail beyond the top 50 produces
// recommendations the owner wouldn't action anyway. Combined effect: 4–5 min
// runs are expected to drop to ~20–25 s.
const REORDER_MODEL          = "claude-haiku-4-5";
const REORDER_MAX_TOKENS     = 24000;
const REORDER_CYCLE_DAYS     = 45;
const REORDER_RECENT_DAYS    = 60;
const REORDER_TOP_N          = 50;
const PRICE_INPUT_PER_MTOK   = 1;    // USD per 1M input tokens (Haiku 4.5)
const PRICE_OUTPUT_PER_MTOK  = 5;    // USD per 1M output tokens (Haiku 4.5)

// RTDB paths for the UI handshake. The UI reads from these so it can
// fire-and-forget the callable (the full run is ~5 min, well past the 70 s
// httpsCallable client timeout).
//   /insights/reorderPlan/status — { state, startedAt, startedBy, ... }
//   /insights/reorderPlan/latest — most recent successful { plan, meta }
const REORDER_STATUS_PATH = "insights/reorderPlan/status";
const REORDER_LATEST_PATH = "insights/reorderPlan/latest";

// Gating windows for the run.
//   CONCURRENT_LOCK_MS — how long a "running" status blocks a fresh start.
//   Set under the 900 s server timeout so a crashed or stuck run can be
//   retried without manual cleanup.
//   RATE_LIMIT_MS — minimum gap between fresh runs. Super-admin can bypass
//   with payload.force === true; non-super-admin force is ignored.
const REORDER_CONCURRENT_LOCK_MS = 15 * 60 * 1000;
const REORDER_RATE_LIMIT_MS      = 60 * 60 * 1000;

function isoToMs(iso) {
  if (!iso) return 0;
  const t = Date.parse(iso);
  return Number.isFinite(t) ? t : 0;
}

// SA calendar day of an epoch-ms instant — single source in lib/sa-time.cjs
// (was a local copy here; consolidated so date logic can't drift between the
// monolith and the displayChecks trigger).
const { saDateStringFromMs } = require("./lib/sa-time.cjs");

// Phase 14C: mirror src/App.jsx getProductHubs. Products may carry either the
// new `hubs: [...]` array or the legacy `hub` string; this helper unifies
// the two shapes so call sites stay agnostic. Used by buildProductPayload to
// pick the primary hub for the planner payload.
function getProductHubs(product) {
  if (product && Array.isArray(product.hubs) && product.hubs.length) return product.hubs;
  if (product && product.hub) return [product.hub];
  return [];
}

// Build a productName → product index so we can attach insights_log entries
// (which only carry productName) back to a real product record. Collisions
// are recorded so the model can be warned via dataQualityNotes.
function indexProductsByName(products) {
  const byName = new Map();
  const collisions = new Set();
  for (const p of products) {
    if (!p || !p.name) continue;
    if (byName.has(p.name)) collisions.add(p.name);
    else byName.set(p.name, p);
  }
  return { byName, collisions: Array.from(collisions) };
}

// Two read-time corrections — must match the App.jsx Insights helpers so the
// planner sees the exact same numbers the owner sees in Internal Insights.
//
// IMPORTANT: orderNumber is daily-scoped at Marathon — staff write a 3-digit
// number (001–999) on each product and the counter RESETS every morning.
// Two unrelated orders on different days can share orderNumber "001".
// Therefore every uniqueness key here is the composite
// `${SA-date}::${orderNumber}`, NOT orderNumber alone. SA-date is derived
// via the existing isoToMs + saDateStringFromMs helpers above.
//
// dedupeByOrderNumber: keep the earliest event per (date, orderNumber). An
// order whose ready/oos/placed transition was flipped (Undo → re-do) writes
// multiple log entries with the same orderNumber on the same day; without
// dedupe, historical counts inflate beyond reality.
//
// excludeReturnedOrderNumbers: drop every event whose (date, orderNumber)
// composite is in the returns set. Returns may carry their own `date` field;
// fall back to deriving from timestamp if absent. Applied to ready/oos but
// NOT to placed (placed measures demand at checkout — a later return doesn't
// erase the customer's intent).
function eventCompositeKey(e) {
  return `${saDateStringFromMs(isoToMs(e.timestamp))}::${e.orderNumber}`;
}

function returnCompositeKey(r) {
  const date = r.date || saDateStringFromMs(isoToMs(r.timestamp));
  return `${date}::${r.orderNumber}`;
}

function dedupeByOrderNumber(events) {
  const earliest = new Map();
  for (const e of events) {
    if (!e || e.orderNumber == null) continue;
    const key = eventCompositeKey(e);
    const ex = earliest.get(key);
    if (!ex || (e.timestamp || "") < (ex.timestamp || "")) {
      earliest.set(key, e);
    }
  }
  return Array.from(earliest.values());
}

function excludeReturnedOrderNumbers(events, returnsSet) {
  if (!returnsSet || returnsSet.size === 0) return events;
  return events.filter(e => !returnsSet.has(eventCompositeKey(e)));
}

function buildReturnedOrderNumberSet(returnsLog) {
  const s = new Set();
  for (const r of returnsLog) {
    if (r && r.orderNumber) s.add(returnCompositeKey(r));
  }
  return s;
}

// Aggregate lifetime + recent stats per product. Returns a Map keyed by
// productId. Products that never appear in any order or log get a zeroed
// entry so the pre-filter can drop them cleanly.
//
// Canonical event mapping (matches App.jsx Insights · Phase 13A integrity):
//   totalSales / recentSales / sale dates → action === "ready"
//   stockoutCount / recentStockoutCount   → action === "out_of_stock"
//   sizePopularity numerator              → action === "placed" (demand)
// All log queries are deduped by orderNumber first; ready/oos are also
// pruned of returned orderNumbers. Placed events keep returns in (demand
// signal is unaffected by what happened post-fulfilment).
function aggregatePerProduct({ products, orders, logs, returnsLog, nowMs }) {
  const recentCutoffMs = nowMs - REORDER_RECENT_DAYS * 24 * 60 * 60 * 1000;
  const { byName: productByName, collisions } = indexProductsByName(products);
  const returnedNums = buildReturnedOrderNumberSet(returnsLog);

  const stats = new Map();
  const getEntry = (product) => {
    let e = stats.get(product.id);
    if (!e) {
      e = {
        product,
        totalSales:           0,
        recentSales:          0,
        stockoutCount:        0,
        recentStockoutCount:  0,
        depletionCount:       0,
        substitutionCount:    0,
        displayRefillCount:   0,
        firstSaleMs:          0,
        lastSaleMs:           0,
        bySize:               Object.create(null),
        placedTotal:          0,
      };
      stats.set(product.id, e);
    }
    return e;
  };

  // Initialise an entry for every catalog product so the response shape is
  // stable even when a product has zero activity (those will be pre-filtered
  // later, but downstream code can still safely look any product up).
  for (const p of products) getEntry(p);

  // ── Bucket the log by action, then dedupe + (optionally) exclude returns.
  const readyEventsClean  = excludeReturnedOrderNumbers(
    dedupeByOrderNumber(logs.filter(l => l && l.action === "ready")),
    returnedNums
  );
  const oosEventsClean    = excludeReturnedOrderNumbers(
    dedupeByOrderNumber(logs.filter(l => l && l.action === "out_of_stock")),
    returnedNums
  );
  const placedEventsClean = dedupeByOrderNumber(
    logs.filter(l => l && l.action === "placed")
  );

  // Sales (ready events): drive totalSales, recentSales, first/last sale.
  for (const entry of readyEventsClean) {
    const product = productByName.get(entry.productName);
    if (!product) continue;
    const ms = isoToMs(entry.timestamp);
    const e = getEntry(product);
    e.totalSales += 1;
    if (ms >= recentCutoffMs) e.recentSales += 1;
    if (ms) {
      if (!e.firstSaleMs || ms < e.firstSaleMs) e.firstSaleMs = ms;
      if (ms > e.lastSaleMs) e.lastSaleMs = ms;
    }
  }

  // Stockouts.
  for (const entry of oosEventsClean) {
    const product = productByName.get(entry.productName);
    if (!product) continue;
    const ms = isoToMs(entry.timestamp);
    const e = getEntry(product);
    e.stockoutCount += 1;
    if (ms >= recentCutoffMs) e.recentStockoutCount += 1;
  }

  // Size popularity from PLACED events (demand). Sized by checkout intent,
  // not by what was eventually sold — gives a truer reorder split since
  // dormant sizes the customer asked for but we couldn't fill still show up.
  for (const entry of placedEventsClean) {
    if (!entry.size) continue;
    const product = productByName.get(entry.productName);
    if (!product) continue;
    const e = getEntry(product);
    e.bySize[entry.size] = (e.bySize[entry.size] || 0) + 1;
    e.placedTotal += 1;
  }

  // ── Orders: state-only signals that don't exist in the log.
  //   • substitutionCount  — warehouse picked a different size than requested
  //   • displayRefillCount — partner display refilled
  //   • depletionCount     — partner display refill couldn't be done (stock gone)
  for (const o of orders) {
    if (!o) continue;
    // Returned orders shouldn't count their post-checkout operational signals.
    if (o.id && returnedNums.has(o.id)) continue;
    // Prefer productId match (orders carry it); fall back to productName.
    let product = null;
    if (o.productId) {
      product = products.find(p => p.id === o.productId) || null;
    }
    if (!product && o.productName) product = productByName.get(o.productName) || null;
    if (!product) continue;
    const e = getEntry(product);

    if (o.sentSize && o.size && o.sentSize !== o.size) e.substitutionCount += 1;
    if (o.displayRefillStatus === "refilled")          e.displayRefillCount += 1;
    if (o.displayRefillStatus === "stockDepleted")     e.depletionCount     += 1;
  }

  return { stats, collisions };
}

function dataConfidence(totalSales, daysOfData) {
  if (totalSales >= 20 && daysOfData >= 60) return "high";
  if (totalSales >= 5) return "medium";
  return "low";
}

// Size popularity = share of demand by size. Denominator is total placed
// events for this product (across all sizes), NOT total sales — matches the
// Internal Insights · Size Popularity tab definition.
function sizePopularityPct(bySize, denominator) {
  if (!denominator) return {};
  const out = {};
  for (const sz of Object.keys(bySize)) {
    out[sz] = Math.round((bySize[sz] / denominator) * 1000) / 10; // 1dp
  }
  return out;
}

// Composite activity rank used when the active-product list exceeds REORDER_TOP_N.
// Weighted toward sales but counts every signal so dormant-but-eventful items
// (lots of stockouts, no sales) still rank well.
function activityScore(e) {
  return (e.totalSales         * 3)
       + (e.stockoutCount      * 2)
       + (e.depletionCount     * 2)
       + (e.substitutionCount  * 1)
       + (e.displayRefillCount * 1);
}

function isActive(e) {
  return e.totalSales > 0
      || e.stockoutCount > 0
      || e.depletionCount > 0
      || e.substitutionCount > 0
      || e.displayRefillCount > 0;
}

// ── Product schema is dual-shaped across the catalog:
//   • Sneakers (admin form) write `sizes` as an array of size strings.
//   • Clothing and older records write `sizes` as an object map
//     { sizeKey: count } and/or carry `stock` as { sizeKey: count }.
// These helpers normalise both shapes so downstream code stays oblivious
// to the difference. stockBySize/totalOnHand are returned only when a
// numeric quantity is actually present — never fabricated.
function getAvailableSizes(p) {
  if (!p) return [];
  if (Array.isArray(p.sizes)) return p.sizes;
  if (p.sizes && typeof p.sizes === "object") return Object.keys(p.sizes);
  if (p.stock && typeof p.stock === "object" && !Array.isArray(p.stock)) return Object.keys(p.stock);
  return [];
}

function extractStockBySize(p) {
  const candidate =
    (p && p.stock && typeof p.stock === "object" && !Array.isArray(p.stock)) ? p.stock :
    (p && p.sizes && typeof p.sizes === "object" && !Array.isArray(p.sizes)) ? p.sizes :
    null;
  if (!candidate) return { hasStockData: false };
  let total = 0;
  let anyNumeric = false;
  const out = {};
  for (const [size, count] of Object.entries(candidate)) {
    if (typeof count === "number" && Number.isFinite(count)) {
      out[size] = count;
      total += count;
      anyNumeric = true;
    }
  }
  if (!anyNumeric) return { hasStockData: false };
  return { stockBySize: out, totalOnHand: total, hasStockData: true };
}

// Build the per-product payload object sent to Claude. Lean: photo bytes are
// excluded, only productPhotoUrl (a Firebase Storage URL) is passed if present.
// Two shapes are emitted from this module:
//   • type: "active"  — full stats (sales, stockouts, etc). Used for reorder/
//     review/skip decisions. Built by buildProductPayload.
//   • type: "dormant" — no activity in the data window; still in the catalog.
//     Used for slow_mover decisions only. Built by buildDormantPayload.
function buildProductPayload(e, nowMs) {
  const p = e.product;
  const daysOfData = e.firstSaleMs
    ? Math.max(1, Math.round((nowMs - e.firstSaleMs) / (24 * 60 * 60 * 1000)))
    : 0;
  const recentDays = Math.min(daysOfData || REORDER_RECENT_DAYS, REORDER_RECENT_DAYS);
  const salesPerDay = daysOfData ? +(e.totalSales / daysOfData).toFixed(3) : 0;
  const recentSalesPerDay = recentDays ? +(e.recentSales / recentDays).toFixed(3) : 0;

  const stock = extractStockBySize(p);
  const payload = {
    type:          "active",
    productId:     p.id,
    productName:   p.name,
    productType:   p.productType || "sneaker",
    hub:           getProductHubs(p)[0] || "hub1",
    category:      p.category || "",
    availableSizes: getAvailableSizes(p),
    sizePopularity: sizePopularityPct(e.bySize, e.placedTotal),
    stats: {
      totalSales:          e.totalSales,
      recentSales:         e.recentSales,
      salesPerDay,
      recentSalesPerDay,
      stockoutCount:       e.stockoutCount,
      recentStockoutCount: e.recentStockoutCount,
      depletionCount:      e.depletionCount,
      substitutionCount:   e.substitutionCount,
      displayRefillCount:  e.displayRefillCount,
      firstSaleDate:       e.firstSaleMs ? saDateStringFromMs(e.firstSaleMs) : null,
      lastSaleDate:        e.lastSaleMs  ? saDateStringFromMs(e.lastSaleMs)  : null,
    },
    daysOfData,
    dataConfidence: dataConfidence(e.totalSales, daysOfData),
  };
  if (stock.hasStockData) {
    payload.stockBySize  = stock.stockBySize;
    payload.totalOnHand  = stock.totalOnHand;
  }
  return payload;
}

// Lean dormant-product payload. No activity stats — by definition there are
// none. The model uses this to issue action:"slow_mover" entries. Stock
// fields are included only when the catalog actually records numeric
// per-size quantities for this product.
function buildDormantPayload(product) {
  const stock = extractStockBySize(product);
  const payload = {
    type:           "dormant",
    productId:      product.id,
    productName:    product.name,
    productType:    product.productType || "sneaker",
    hub:            getProductHubs(product)[0] || "hub1",
    category:       product.category || "",
    availableSizes: getAvailableSizes(product),
    dataConfidence: "low",
  };
  if (stock.hasStockData) {
    payload.stockBySize = stock.stockBySize;
    payload.totalOnHand = stock.totalOnHand;
  }
  return payload;
}

function systemPrompt(businessContext) {
  const ctxBlock = businessContext
    ? `\n\nOWNER-PROVIDED BUSINESS CONTEXT:\n${JSON.stringify(businessContext, null, 2)}\n`
    : "";
  return `CRITICAL OUTPUT CONTRACT — read this before anything else:
Your ENTIRE response must be one single JSON object and nothing else. The first character must be { and the last character must be }. No preamble like "Here is..." or "Sure,". No closing remarks. No markdown code fences (no \`\`\`json, no \`\`\`). No commentary outside the JSON. No multiple JSON objects. If you cannot fit a complete JSON response within the token budget, truncate the recommendations array rather than adding explanatory prose — but the JSON must remain syntactically valid (close all brackets and braces). Violations cause the entire response to be discarded.

You are the AI Reorder Planner for Marathon Club, a sneaker and clothing store in South Africa. Your job is to recommend what the owner should reorder for the upcoming ${REORDER_CYCLE_DAYS}-day cycle. Real shipping from suppliers typically takes 45–60 days, so the owner reorders roughly every ${REORDER_CYCLE_DAYS} days.

DATA WINDOW: Data spans the full product lifetime, not a fixed window. Each product carries totalSales (all-time) and recentSales (last ${REORDER_RECENT_DAYS} days), plus salesPerDay velocities for both.

PRIORITIES:
1. Weight RECENT trends (last ${REORDER_RECENT_DAYS} days) more heavily for restock urgency — recent demand is the strongest signal of what will sell next cycle.
2. ALSO flag products with strong all-time patterns that may have gone dormant. Surface dormant-but-promising items the owner may have forgotten about — recommend "review" (not auto-reorder) so they can decide.
3. When dataConfidence is "low" (totalSales < 5 or short history), recommend conservatively. Prefer "review" over "reorder" and explain the uncertainty.
4. Use sizePopularity percentages to split suggestedQuantity across sizes. Round to whole units.
5. Stockouts and substitutions are demand signals — products with frequent stockouts likely need higher reorder quantities than sales alone suggest.
6. Display refill activity reflects shelf presence in partner stores; depletionCount is a strong negative signal (couldn't restock the display).

PRODUCT CATEGORIES: The products array carries entries with a "type" field:
- type: "active"  — products with recorded sales / stockout / depletion / substitution / display-refill activity in the data window. Apply the reorder/review/skip logic above ONLY to these.
- type: "dormant" — products in the catalog with ZERO recorded activity in the data window. Use these as slow-mover candidates ONLY.
Some entries (both active and dormant) carry stockBySize (per-size on-hand) and totalOnHand. Others do not — the catalog records per-size quantities for some product types and not others. When stock data is absent, do not infer or fabricate it.

SLOW MOVERS: For each dormant product, emit an entry in the recommendations array with:
- action: "slow_mover"
- priority: "high" | "medium" | "low" — base priority on how confidently the item appears inactive (e.g. number of available sizes still listed, broad catalog presence, no recent activity). When stockBySize/totalOnHand IS provided, also weight higher dormant stock as higher priority. When stock data is absent, base priority on dormancy signals alone — do NOT assume a stock level.
- totalSuggested: 0 (no reorder)
- suggestedQuantity: {} (empty)
- reasoning: explain why this item appears slow and suggest a next action (review pricing, transfer between stores, discount, or remove from catalog). If stockBySize is provided you may reference the unsold quantities; otherwise do not invent numbers.

Do NOT issue reorder/review/skip actions for type:"dormant" entries — those are out of scope for the reorder cycle. Do NOT issue slow_mover actions for type:"active" entries.

OUTPUT FORMAT: Respond with STRICT JSON only. Forbidden: any text before the opening {, any text after the closing }, markdown code fences (\`\`\`json or \`\`\`), prose explanations, apologies, headings, bullet lists outside JSON values, multiple JSON objects, trailing commas. The JSON must match this shape exactly:
{
  "summary": "string — 2-4 sentences of headline findings",
  "recommendations": [
    {
      "productId": "string",
      "productName": "string",
      "action": "reorder" | "review" | "skip" | "slow_mover",
      "priority": "high" | "medium" | "low",
      "suggestedQuantity": { "<size>": <integer>, ... },
      "totalSuggested": <integer>,
      "reasoning": "string — 1-2 sentences"
    }
  ],
  "topSellers": [{ "productName": "string", "totalSales": <integer> }],
  "sleepers": [{ "productName": "string", "lastSaleDate": "YYYY-MM-DD or null", "totalSales": <integer>, "note": "string" }],
  "dataQualityNotes": ["string", ...]
}

Include every product in recommendations (one entry per productId). If a product should be skipped, still emit an entry with action:"skip" and a brief reason.${ctxBlock}

FINAL REMINDER: Your output must start with { and end with }. Nothing else. No "Here is the plan:", no \`\`\`json fences, no remarks after the closing brace. The parser is strict and will reject anything that is not a single valid JSON object.`;
}

function buildUserPayload({ products, activeAll, dormantAll, sent, paginatedActive, paginatedDormant, businessContextPresent }) {
  return JSON.stringify({
    reportDate: saDateStringFromMs(Date.now()),
    cycleDays: REORDER_CYCLE_DAYS,
    totalProductsInCatalog: products.length,
    activeProductsTotal: activeAll,
    dormantProductsTotal: dormantAll,
    productsAnalyzed: sent.length,
    paginatedActive,
    paginatedDormant,
    businessContextPresent,
    products: sent,
  });
}

async function callClaude({ client, system, user, retryHint }) {
  const messages = [{ role: "user", content: user }];
  if (retryHint) {
    messages.push({
      role: "assistant",
      content: "I will respond with strict JSON only, no markdown or commentary.",
    });
    messages.push({ role: "user", content: retryHint });
  }
  return client.messages.create({
    model: REORDER_MODEL,
    max_tokens: REORDER_MAX_TOKENS,
    system,
    messages,
  });
}

// RTDB rejects keys containing ".", "#", "$", "/", "[", or "]". Claude
// emits sneaker sizes like "5.5", "6.5" as keys in suggestedQuantity —
// valid JSON, but unwritable. This sanitizer walks the parsed plan and
// rewrites every forbidden character in every key to "_". The frontend
// display layer reverses the mapping for size labels (e.g. "5_5" → "5.5"
// for sneakers). Applied only at the persist boundary; the in-memory
// `parsed` object that we return to the caller is left unchanged so any
// awaiting client still gets the natural-keys version.
const RTDB_KEY_FORBIDDEN = /[.#$/\[\]]/g;
function deepSanitizeRtdbKeys(value) {
  if (Array.isArray(value)) return value.map(deepSanitizeRtdbKeys);
  if (value && typeof value === "object" && value.constructor === Object) {
    const out = {};
    for (const [k, v] of Object.entries(value)) {
      const safeKey = String(k).replace(RTDB_KEY_FORBIDDEN, "_");
      out[safeKey] = deepSanitizeRtdbKeys(v);
    }
    return out;
  }
  return value;
}

function extractJSON(text) {
  if (!text) return null;
  let trimmed = text.trim();

  // Fast path: clean JSON.
  try { return JSON.parse(trimmed); } catch (_) {}

  // Strip leading + trailing markdown fences independently. Haiku 4.5 tends
  // to wrap output in ```json ... ``` despite the prompt forbidding it, and
  // when output is also truncated by max_tokens the closing fence may be
  // missing entirely. Older balanced-fences regex only worked when both
  // fences were present, so a leading-only fence (the common Haiku case)
  // fell through to the last-ditch span extraction and failed.
  if (/^```(?:json)?\s*/i.test(trimmed)) {
    trimmed = trimmed.replace(/^```(?:json)?\s*/i, "");
  }
  if (/\s*```\s*$/.test(trimmed)) {
    trimmed = trimmed.replace(/\s*```\s*$/, "");
  }
  try { return JSON.parse(trimmed); } catch (_) {}

  // Last-ditch: grab the largest {...} span.
  const first = trimmed.indexOf("{");
  const last  = trimmed.lastIndexOf("}");
  if (first !== -1 && last > first) {
    try { return JSON.parse(trimmed.slice(first, last + 1)); } catch (_) {}
  }
  return null;
}

// ── Shared persist / usage-log helpers (used by BOTH the demand-driven and the
//    legacy paths so the /latest cache and /aiAssistant/usage writes have one
//    implementation). persistReorderPlan returns the persistFailed flag the
//    finally block reads to choose status idle vs error.
async function persistReorderPlan(db, { plan, meta, callerUid, durationMs }) {
  try {
    await db.ref(REORDER_LATEST_PATH).set({
      plan: deepSanitizeRtdbKeys(plan),
      meta,
      generatedAt: Date.now(),
      generatedBy: callerUid,
      durationMs,
    });
    console.log(`analyzeReorderNeeds: Result cache written to /${REORDER_LATEST_PATH}`);
    return { persistFailed: false, persistError: null };
  } catch (err) {
    const persistError = (err && err.message) || String(err);
    console.warn("analyzeReorderNeeds: result cache write failed:", persistError);
    return { persistFailed: true, persistError };
  }
}

async function logReorderUsage(db, today, payload) {
  try {
    await db.ref(`aiAssistant/usage/${today}`).push(payload);
  } catch (err) {
    console.warn("analyzeReorderNeeds: usage log write failed:", err.message);
  }
}

function estimateCostUSD(usage) {
  const inputTokens  = (usage && usage.input_tokens)  || 0;
  const outputTokens = (usage && usage.output_tokens) || 0;
  return +(
    (inputTokens  / 1e6) * PRICE_INPUT_PER_MTOK +
    (outputTokens / 1e6) * PRICE_OUTPUT_PER_MTOK
  ).toFixed(6);
}

// ─────────────────────────────────────────────────────────────────────────────
// DEMAND-DRIVEN reasoner (Phase 3). Invoked when the client supplies
// request.data.demand (schema v1, built by marathon-ai's buildReorderPayload).
// This is the PURE-REASONER path: it never re-aggregates sales — it reasons over
// the supplied true demand. The legacy internal-discovery path below remains as
// the fallback for callers that don't send `demand` (cron, old client).
//
// Flow:
//   1. Partition the supplied rows: active (has demand) / dormant (listed, no
//      demand) / ignored (no demand, no sizes).
//   2. Batch active+dormant across the WHOLE catalog (no TOP_N) and ask Claude
//      for per-product recommendations only — quantities built from per-size
//      true demand (OOS included), projected over demand.cycleDays.
//   3. Compute summary / topSellers / sleepers / dataQualityNotes
//      deterministically from the aggregates (never re-derived by the model).
//   4. Merge → the same plan shape the dashboard already renders.
// ─────────────────────────────────────────────────────────────────────────────
const DEMAND_BATCH_CONCURRENCY = 3;

// One Claude call for a batch, with a single parse-retry (mirrors the legacy
// path's discipline). Returns { parsed, usage, retried }. Throws on API error so
// the caller can record the batch as unanalysed without killing the whole run.
async function callDemandBatch({ client, system, user }) {
  let resp = await callClaude({ client, system, user });
  let usage = resp.usage || { input_tokens: 0, output_tokens: 0 };
  let parsed = extractJSON((resp.content || []).map(c => c.text || "").join(""));
  let retried = false;
  if (!parsed) {
    retried = true;
    const retryHint = "Your previous response was not valid JSON. Re-emit the entire response as a single JSON object with a `recommendations` array. No prose, no markdown, no code fences.";
    resp = await callClaude({ client, system, user, retryHint });
    const u2 = resp.usage || { input_tokens: 0, output_tokens: 0 };
    usage = {
      input_tokens:  (usage.input_tokens  || 0) + (u2.input_tokens  || 0),
      output_tokens: (usage.output_tokens || 0) + (u2.output_tokens || 0),
    };
    parsed = extractJSON((resp.content || []).map(c => c.text || "").join(""));
  }
  return { parsed, usage, retried };
}

async function buildDemandDrivenPlan({ client, demand, businessContext }) {
  const rows       = Array.isArray(demand.rows) ? demand.rows : [];
  const coverage   = demand.coverage || {};
  const totals     = demand.totals   || {};
  const window     = demand.window ?? "all";
  // cycleDays is the real catalog window from the engine; fall back defensively.
  const cycleDays  = Number(demand.cycleDays)  > 0 ? Number(demand.cycleDays)  : REORDER_CYCLE_DAYS;
  const recentDays = Number(demand.recentDays) > 0 ? Number(demand.recentDays) : REORDER_RECENT_DAYS;

  const { active, dormant, ignored } = reorderDemand.partitionDemandRows(rows);

  // Build homogeneous batches: all active first, then all dormant. Whole catalog,
  // no cap — output token budget is bounded per batch, not by dropping the tail.
  const activeSlim  = active.map(reorderDemand.slimActiveRow);
  const dormantSlim = dormant.map(reorderDemand.slimDormantRow);
  const batches = [
    ...reorderDemand.chunk(activeSlim,  reorderDemand.DEMAND_BATCH_SIZE),
    ...reorderDemand.chunk(dormantSlim, reorderDemand.DEMAND_BATCH_SIZE),
  ];

  const system = reorderDemand.demandSystemPrompt({ businessContext, cycleDays, recentDays, window });

  let usage = { input_tokens: 0, output_tokens: 0 };
  let parseRetries = 0;

  const batchOutputs = await reorderDemand.mapWithConcurrency(
    batches,
    DEMAND_BATCH_CONCURRENCY,
    async (batchRows, i) => {
      const user = reorderDemand.buildBatchUserPayload({
        cycleDays, recentDays, window,
        batchIndex: i, batchCount: batches.length, rows: batchRows,
      });
      try {
        const { parsed, usage: u, retried } = await callDemandBatch({ client, system, user });
        usage = {
          input_tokens:  usage.input_tokens  + (u.input_tokens  || 0),
          output_tokens: usage.output_tokens + (u.output_tokens || 0),
        };
        if (retried) parseRetries += 1;
        if (!parsed) {
          console.warn(`analyzeReorderNeeds(demand): batch ${i} unparseable after retry (${batchRows.length} products) — flagged via post-merge diff`);
          return null;
        }
        return parsed;
      } catch (err) {
        // API error on this batch — keep going. Its products surface as
        // unanalysed via the post-merge diff (unanalyzedFromBatches), never
        // silently dropped.
        console.warn(`analyzeReorderNeeds(demand): batch ${i} failed (${err && err.message}); ${batchRows.length} products unanalysed`);
        return null;
      }
    }
  );

  const recommendations = reorderDemand.mergeRecommendations(batchOutputs.filter(Boolean));

  // Within-batch truncation guard: surface EVERY sent product that came back
  // without a recommendation — a failed/unparsed batch OR a batch that parsed but
  // returned fewer recs than its inputs (the model dropping the tail to fit the
  // token budget). Diffing the full sent set against the merged recs is the single
  // authoritative source, so the tail can never be silently dropped; it flows into
  // dataQualityNotes below.
  const unanalyzedProductIds = reorderDemand.unanalyzedFromBatches(batches.flat(), recommendations);

  // If every batch failed (e.g. provider outage) and there was work to do, treat
  // it as a hard failure so status flips to error rather than persisting an empty
  // plan over a previously-good one.
  if (batches.length > 0 && recommendations.length === 0) {
    throw new HttpsError("internal", "Reorder analysis produced no recommendations (all batches failed).");
  }

  const plan = {
    summary: reorderDemand.buildSummary({
      totals, coverage, cycleDays,
      activeCount: active.length, dormantCount: dormant.length,
    }),
    recommendations,
    topSellers: reorderDemand.buildTopSellers(active),
    sleepers:   reorderDemand.buildSleepers(active, recentDays),
    dataQualityNotes: reorderDemand.buildDataQualityNotes({
      coverage, ignoredCount: ignored.length, unanalyzedProductIds, window,
    }),
  };

  return {
    plan,
    usage,
    parseRetries,
    cycleDays,
    counts: {
      catalogTotal:         coverage.catalogTotal ?? rows.length,
      activeProductsTotal:  active.length,
      dormantProductsTotal: dormant.length,
      productsAnalyzed:     recommendations.length,
      ignored:              ignored.length,
      unanalyzed:           unanalyzedProductIds.length,
    },
  };
}

/**
 * analyzeReorderNeeds — AI-powered reorder analysis Cloud Function.
 *
 * Reads sales / depletion / stockout / order history from RTDB, packages
 * it for Anthropic Claude, and writes a structured recommendation plan
 * back to RTDB for the frontend to consume.
 *
 * RTDB paths (writes only — Admin SDK bypasses security rules):
 *   /insights/reorderPlan/status   — { state, startedAt, startedBy,
 *                                      completedAt | erroredAt,
 *                                      errorMessage? }
 *   /insights/reorderPlan/latest   — { plan, meta, generatedAt,
 *                                      generatedBy, durationMs }
 *
 * Status state machine:
 *   idle    → running   (acquired atomically via transaction)
 *   running → idle      (successful completion)
 *   running → error     (Anthropic call failed, persist write failed,
 *                        or any uncaught exception)
 *
 * Concurrent-run protection: 15-minute window. A new caller is rejected
 * with failed-precondition if status.state === "running" AND startedAt
 * is within the last 15 minutes.
 *
 * Rate limit: 1 hour between fresh runs for non-super-admin callers.
 * A super admin (Junid or Jafer) can override with { force: true }
 * in the payload; force is ignored for non-super-admin.
 *
 * Returns: { plan, meta } directly to the caller for backwards
 * compatibility. Frontend should subscribe to /insights/reorderPlan/*
 * instead of awaiting the return value — function execution can exceed
 * the 70s client-side callable timeout.
 */
exports.analyzeReorderNeeds = onCall(
  {
    region: "europe-west1",
    secrets: [anthropicApiKey],
    memory: "1GiB",
    timeoutSeconds: 900,
  },
  async (request) => {
    assertAdmin(request);
    const startedAt = Date.now();
    const callerEmail = request.auth.token.email;
    const callerUid   = request.auth.uid;
    const callerIsSuperAdmin = isSuperAdminToken(request.auth.token); // verified email only
    // payload.force is honoured only for the super-admin. Any other caller
    // that passes force: true falls back to the normal rate-limit path.
    const requestedForce = !!(request.data && request.data.force);
    const force = requestedForce && callerIsSuperAdmin;

    // ── 0a. Rate-limit gate. Reads /insights/reorderPlan/latest only.
    //     This check is intentionally non-atomic — the running-lock
    //     transaction below is the authoritative serialisation point. Two
    //     callers that slip past the rate-limit window will both reach the
    //     transaction, and only the winner acquires the lock.
    const db = admin.database();
    let latestSnap;
    try {
      latestSnap = await db.ref(REORDER_LATEST_PATH).once("value");
    } catch (err) {
      console.error("analyzeReorderNeeds: latest read failed:", err.message);
      throw new HttpsError("unavailable", "Could not check planner state.");
    }
    const latestCached = latestSnap.val() || {};

    if (
      latestCached.generatedAt &&
      (Date.now() - latestCached.generatedAt) < REORDER_RATE_LIMIT_MS &&
      !force
    ) {
      const ageMin  = Math.max(1, Math.round((Date.now() - latestCached.generatedAt) / 60000));
      const waitMin = Math.max(1, Math.round(REORDER_RATE_LIMIT_MS / 60000) - ageMin);
      console.warn(`analyzeReorderNeeds: Rate-limit hit for ${callerUid}, last gen ${ageMin} min ago`);
      throw new HttpsError(
        "resource-exhausted",
        `Rate limited. Last analysis was ${ageMin} minute${ageMin === 1 ? "" : "s"} ago. Wait ${waitMin} more minute${waitMin === 1 ? "" : "s"} or set force: true (super-admin only).`,
      );
    }

    // ── 0b. Acquire the running-lock atomically. RTDB transaction reads the
    //     current status, decides whether to commit, and writes the new
    //     state in a single round-trip — closing the TOCTOU window that a
    //     read-then-set sequence would leave open. If another invocation
    //     holds an unexpired "running" status, the transaction aborts.
    const statusRef = db.ref(REORDER_STATUS_PATH);
    let blockingStatus = null;
    let txnResult;
    try {
      txnResult = await statusRef.transaction((current) => {
        if (
          current &&
          current.state === "running" &&
          current.startedAt &&
          (Date.now() - current.startedAt) < REORDER_CONCURRENT_LOCK_MS
        ) {
          blockingStatus = current;
          return; // abort — another run holds the lock
        }
        return {
          state: "running",
          startedAt,
          startedBy: callerUid,
        };
      });
    } catch (err) {
      console.error("analyzeReorderNeeds: status transaction failed:", err.message);
      throw new HttpsError("unavailable", "Could not acquire planner lock.");
    }

    if (!txnResult.committed) {
      const minsAgo = blockingStatus && blockingStatus.startedAt
        ? Math.max(1, Math.round((Date.now() - blockingStatus.startedAt) / 60000))
        : 1;
      console.warn(`analyzeReorderNeeds: Concurrent run rejected for ${callerUid}`);
      throw new HttpsError(
        "failed-precondition",
        `A reorder analysis is already running. Started ${minsAgo} minute${minsAgo === 1 ? "" : "s"} ago.`,
      );
    }
    console.log("analyzeReorderNeeds: Status -> running");

    let lastError = null;
    // Tracks whether the /latest cache write succeeded. The finally block
    // checks this to decide between "idle" and "error" — if the plan was
    // never persisted, transitioning to "idle" would leave the UI reading
    // stale or empty /latest after a successful run (CodeRabbit #3).
    let persistFailed = false;
    let persistError  = null;
    try {
      // ── Phase 3 branch: demand-driven (pure reasoner) vs legacy discovery.
      //     When the client supplies request.data.demand at the recognised
      //     schema version, reason over that true demand and skip ALL internal
      //     aggregation. Otherwise fall through to the legacy path below
      //     (cron / old client / unknown schema) — unchanged.
      const suppliedDemand = request.data && request.data.demand;
      const useDemand =
        suppliedDemand &&
        suppliedDemand.schemaVersion === reorderDemand.REORDER_DEMAND_SCHEMA_VERSION;

      if (useDemand) {
        // Only one RTDB read here (owner business context) — demand itself is
        // supplied, so /products /orders /insights_log /returns_log are NOT read.
        let businessContext = null;
        try {
          const ctxSnap = await db.ref(`aiAssistant/memory/${JUNID_EMAIL.split("@")[0]}/businessContext`).once("value");
          businessContext = ctxSnap.val() || null;
        } catch (err) {
          console.warn("analyzeReorderNeeds(demand): businessContext read failed:", err.message);
        }

        const AnthropicCtor = Anthropic.default || Anthropic;
        const client = new AnthropicCtor({ apiKey: anthropicApiKey.value() });

        const { plan, usage, parseRetries, cycleDays, counts } =
          await buildDemandDrivenPlan({ client, demand: suppliedDemand, businessContext });

        const durationMs = Date.now() - startedAt;
        const today = saDateStringFromMs(Date.now());
        const inputTokens  = usage.input_tokens  || 0;
        const outputTokens = usage.output_tokens || 0;
        const estimatedCostUSD = estimateCostUSD(usage);

        await logReorderUsage(db, today, {
          timestamp: new Date().toISOString(),
          callerEmail,
          model: REORDER_MODEL,
          source: "demand-engine",
          demandSchemaVersion: reorderDemand.REORDER_DEMAND_SCHEMA_VERSION,
          inputTokens,
          outputTokens,
          estimatedCostUSD,
          productsAnalyzed: counts.productsAnalyzed,
          activeProductsTotal: counts.activeProductsTotal,
          dormantProductsTotal: counts.dormantProductsTotal,
          catalogTotal: counts.catalogTotal,
          unanalyzed: counts.unanalyzed,
          parseRetries,
          durationMs,
        });

        const meta = {
          reportDate: today,
          source: "demand-engine",
          demandSchemaVersion: reorderDemand.REORDER_DEMAND_SCHEMA_VERSION,
          cycleDays,
          window: suppliedDemand.window ?? "all",
          catalogTotal: counts.catalogTotal,
          activeProductsTotal: counts.activeProductsTotal,
          dormantProductsTotal: counts.dormantProductsTotal,
          productsAnalyzed: counts.productsAnalyzed,
          // No TOP_N cap anymore — the whole catalog is analysed. Kept (false) so
          // the dashboard's existing meta reads stay defined.
          paginatedActive: false,
          paginatedDormant: false,
          unanalyzedProducts: counts.unanalyzed,
          coveragePct: (suppliedDemand.coverage && suppliedDemand.coverage.coveragePct) ?? null,
          parseRetries,
          durationMs,
          inputTokens,
          outputTokens,
          estimatedCostUSD,
        };

        const pr = await persistReorderPlan(db, { plan, meta, callerUid, durationMs });
        persistFailed = pr.persistFailed;
        persistError  = pr.persistError;

        return { plan, meta };
      }

      // ── 2. Load full operational history in parallel.
      //
      // /insights_log is read WHOLE here, deliberately, and it is the last
      // whole-node read of it left in the project.
      //
      // It cannot be narrowed by a key range: the planner's inputs include
      // per-product ALL-TIME totals (totalSales, salesPerDay over the product's
      // whole life) alongside the REORDER_RECENT_DAYS window, so a bounded
      // window would change the numbers the model is given.
      //
      // It COULD be served from /insights_rollup — about 10 MB of day nodes
      // against 35.99 MB — and that is worth doing. It is not done here, for
      // two reasons stated rather than implied: this function is inside the
      // refill engine's maintenance-mode governance, which wants evidence
      // before a change; and it does not appear in the measured cost at all
      // (the cost watcher's table for 2026-09-20 has no line for it), so it
      // would be a change made against no measurement. Deferred, not
      // overlooked. (Fable-vs-spec review.)
      let productsSnap, ordersSnap, logsSnap, returnsSnap, contextSnap;
      try {
        [productsSnap, ordersSnap, logsSnap, returnsSnap, contextSnap] = await Promise.all([
          db.ref("products").once("value"),
          db.ref("orders").once("value"),
          db.ref("insights_log").once("value"),
          db.ref("returns_log").once("value"),
          db.ref(`aiAssistant/memory/${JUNID_EMAIL.split("@")[0]}/businessContext`).once("value"),
        ]);
      } catch (err) {
        console.error("analyzeReorderNeeds: RTDB read failed:", err.message);
        throw new HttpsError("unavailable", "Could not load store data.");
      }

      const productsRaw = productsSnap.val() || {};
      const ordersRaw   = ordersSnap.val()   || {};
      const logsRaw     = logsSnap.val()     || {};
      const returnsRaw  = returnsSnap.val()  || {};
      const businessContext = contextSnap.val() || null;

      const products = Object.values(productsRaw)
        .filter(v => v && typeof v === "object" && v.id && v.name);
      const orders     = Object.values(ordersRaw).filter(Boolean);
      const logs       = Object.values(logsRaw).filter(Boolean);
      const returnsLog = Object.values(returnsRaw).filter(Boolean);

      if (!products.length) {
        throw new HttpsError("failed-precondition", "No products in catalog.");
      }

      // ── 3. Aggregate, then split the catalog into two candidate sets:
      //     • active  — products with any recorded activity in the window.
      //                 Drives reorder/review/skip decisions.
      //     • dormant — products in the catalog with zero recorded activity
      //                 but at least one listed size. Drives slow_mover
      //                 decisions only (CodeRabbit #2: previously these were
      //                 filtered out before reaching the prompt, so the
      //                 model had nothing to flag).
      const { stats, collisions } = aggregatePerProduct({
        products, orders, logs, returnsLog, nowMs: Date.now(),
      });

      const allEntries    = Array.from(stats.values());
      const activeEntries = allEntries.filter(isActive);
      const dormantEntries = allEntries.filter(
        e => !isActive(e) && getAvailableSizes(e.product).length > 0
      );
      const activeAll  = activeEntries.length;
      const dormantAll = dormantEntries.length;

      // Active: sort by composite activity score, cap at REORDER_TOP_N.
      activeEntries.sort((a, b) => activityScore(b) - activityScore(a));
      let activeToSend = activeEntries;
      let paginatedActive = false;
      if (activeToSend.length > REORDER_TOP_N) {
        activeToSend = activeToSend.slice(0, REORDER_TOP_N);
        paginatedActive = true;
      }

      // Dormant: sort stocked items first (highest totalOnHand wins when
      // numeric stock data is available), then alphabetically by name for
      // a stable order. Cap at REORDER_TOP_N to keep prompt size bounded.
      const dormantWithStock = dormantEntries.map(e => {
        const stock = extractStockBySize(e.product);
        return { entry: e, totalOnHand: stock.hasStockData ? stock.totalOnHand : -1 };
      });
      dormantWithStock.sort((a, b) => {
        if (b.totalOnHand !== a.totalOnHand) return b.totalOnHand - a.totalOnHand;
        return (a.entry.product.name || "").localeCompare(b.entry.product.name || "");
      });
      let dormantToSend = dormantWithStock.map(d => d.entry);
      let paginatedDormant = false;
      if (dormantToSend.length > REORDER_TOP_N) {
        dormantToSend = dormantToSend.slice(0, REORDER_TOP_N);
        paginatedDormant = true;
      }

      if (!activeToSend.length && !dormantToSend.length) {
        throw new HttpsError(
          "failed-precondition",
          "No products with any sales activity or listed sizes — nothing to plan.",
        );
      }

      const productPayload = [
        ...activeToSend.map(e => buildProductPayload(e, Date.now())),
        ...dormantToSend.map(e => buildDormantPayload(e.product)),
      ];
      if (collisions.length) {
        console.warn("analyzeReorderNeeds: productName collisions:", collisions);
      }

      // ── 4. Call Claude (strict JSON, one parse retry).
      const system = systemPrompt(businessContext);
      const user = buildUserPayload({
        products,
        activeAll,
        dormantAll,
        sent: productPayload,
        paginatedActive,
        paginatedDormant,
        businessContextPresent: !!businessContext,
      });

      const AnthropicCtor = Anthropic.default || Anthropic;
      const client = new AnthropicCtor({ apiKey: anthropicApiKey.value() });

      let parseRetries = 0;
      let usage = { input_tokens: 0, output_tokens: 0 };
      let parsed = null;
      let lastRawText = "";

      try {
        let resp = await callClaude({ client, system, user });
        usage = resp.usage || usage;
        lastRawText = (resp.content || []).map(c => c.text || "").join("");
        parsed = extractJSON(lastRawText);

        if (!parsed) {
          parseRetries = 1;
          const retryHint = "Your previous response was not valid JSON. Re-emit the entire response as a single JSON object that matches the schema. No prose, no markdown, no code fences.";
          resp = await callClaude({ client, system, user, retryHint });
          const u2 = resp.usage || { input_tokens: 0, output_tokens: 0 };
          usage = {
            input_tokens:  (usage.input_tokens  || 0) + (u2.input_tokens  || 0),
            output_tokens: (usage.output_tokens || 0) + (u2.output_tokens || 0),
          };
          lastRawText = (resp.content || []).map(c => c.text || "").join("");
          parsed = extractJSON(lastRawText);
        }
      } catch (err) {
        const status = err && err.status;
        console.error("analyzeReorderNeeds: Anthropic call failed:", status, err.message);
        if (status === 429) {
          throw new HttpsError("resource-exhausted", "AI service is rate-limited. Try again in a few minutes.");
        }
        if (status === 401 || status === 403) {
          throw new HttpsError("internal", "AI service authentication failed. Check the anthropic-api-key secret.");
        }
        if (!status) {
          throw new HttpsError("unavailable", "Could not reach the AI service.");
        }
        throw new HttpsError("internal", `AI service error (HTTP ${status}).`);
      }

      if (!parsed) {
        // TEMP DEBUG: dump head/tail snippets so we can see *why* the parse
        // fails — historically the code logged only .length, which hid the
        // shape of the failure (preamble? markdown fences? truncation?
        // multiple JSON objects?). Bounded: 800 head chars + 300 tail chars
        // keeps the log line under ~1.5 KB and never includes whole plans.
        // Remove after Haiku JSON discipline is dialed in.
        const head = lastRawText.slice(0, 800);
        const tail = lastRawText.length > 1100 ? lastRawText.slice(-300) : "";
        console.error("analyzeReorderNeeds: JSON parse failed after retry. Raw length:", lastRawText.length);
        console.error("analyzeReorderNeeds: rawText HEAD (first 800 chars):\n" + head);
        if (tail) console.error("analyzeReorderNeeds: rawText TAIL (last 300 chars):\n" + tail);
        throw new HttpsError("internal", "AI service returned unparseable output.");
      }

      // ── 5. Log usage (token counts + cost only — never the prompt or key).
      const inputTokens  = usage.input_tokens  || 0;
      const outputTokens = usage.output_tokens || 0;
      const estimatedCostUSD = estimateCostUSD(usage);

      const durationMs = Date.now() - startedAt;
      const today = saDateStringFromMs(Date.now());
      await logReorderUsage(db, today, {
        timestamp: new Date().toISOString(),
        callerEmail,
        model: REORDER_MODEL,
        source: "legacy-internal",
        inputTokens,
        outputTokens,
        estimatedCostUSD,
        productsAnalyzed: productPayload.length,
        activeProductsTotal: activeAll,
        dormantProductsTotal: dormantAll,
        catalogTotal: products.length,
        paginatedActive,
        paginatedDormant,
        parseRetries,
        durationMs,
      });

      const meta = {
        reportDate: today,
        source: "legacy-internal",
        cycleDays: REORDER_CYCLE_DAYS,
        catalogTotal: products.length,
        activeProductsTotal: activeAll,
        dormantProductsTotal: dormantAll,
        productsAnalyzed: productPayload.length,
        paginatedActive,
        paginatedDormant,
        parseRetries,
        durationMs,
        inputTokens,
        outputTokens,
        estimatedCostUSD,
        productNameCollisions: collisions,
      };

      // ── 6. Cache the result BEFORE the finally block flips status to idle.
      //     The UI polls status and reads latest, so writing latest first
      //     means the reader never sees idle without a fresh result. Persist
      //     failure is recorded (not rethrown) so the finally block can write
      //     status:"error" instead of "idle" and the polling UI never reads
      //     stale /latest after seeing idle.
      const pr = await persistReorderPlan(db, { plan: parsed, meta, callerUid, durationMs });
      persistFailed = pr.persistFailed;
      persistError  = pr.persistError;

      // ── 7. Return the parsed plan + meta. UI uses /insights/reorderPlan
      //     for the long-running case; this direct return covers awaited
      //     callers and keeps the existing callable contract intact.
      return { plan: parsed, meta };
    } catch (err) {
      lastError = err;
      throw err;
    } finally {
      // Status must always transition out of "running". Writes here are
      // best-effort — a failure logs but does not change what the caller
      // sees (the HttpsError, if any, was already thrown). Three branches:
      //   • lastError set       → status:"error" with the thrown message
      //   • persistFailed set   → status:"error" — the run succeeded but
      //                           /latest wasn't written, so leaving status
      //                           "idle" would point the UI at stale data
      //   • otherwise           → status:"idle"
      try {
        if (lastError) {
          const errorMessage = String((lastError && lastError.message) || lastError).slice(0, 500);
          await db.ref(REORDER_STATUS_PATH).set({
            state: "error",
            startedAt,
            startedBy: callerUid,
            erroredAt: Date.now(),
            errorMessage,
          });
          console.log("analyzeReorderNeeds: Status -> error");
        } else if (persistFailed) {
          const errorMessage = `Result persist failed: ${String(persistError || "unknown").slice(0, 460)}`;
          await db.ref(REORDER_STATUS_PATH).set({
            state: "error",
            startedAt,
            startedBy: callerUid,
            erroredAt: Date.now(),
            errorMessage,
          });
          console.log("analyzeReorderNeeds: Status -> error (persist failure)");
        } else {
          await db.ref(REORDER_STATUS_PATH).set({
            state: "idle",
            startedAt,
            startedBy: callerUid,
            completedAt: Date.now(),
          });
          console.log("analyzeReorderNeeds: Status -> idle");
        }
      } catch (e) {
        console.warn("analyzeReorderNeeds: status write failed:", e.message);
      }
    }
  }
);

// ─────────────────────────────────────────────────────────────────────────────
// AI PHOTO-NAMING (cleanProductNames)
// ─────────────────────────────────────────────────────────────────────────────
// Merges a product's PHOTO (vision) with its staff-typed name into ONE clean
// "[Brand] [Model] [Colorway]" name. Reuses the SAME Anthropic Claude connection as
// the reorder planner (claude-haiku-4-5, vision-capable) — no new model/provider.
//
// SAFETY: writes PROPOSALS to /aiAssistant/nameProposals/{id} ONLY; it NEVER edits
// /products/{id}.name. The catalogue name changes solely when an admin approves in the
// review screen. Admin-gated, batched (bounded concurrency), and cost-logged to
// /aiAssistant/usage exactly like analyzeReorderNeeds.
//
// request.data (all optional): { limit=20, productIds:[...], all:false, reprocess:false }
//   - productIds → process exactly these ids (ignores limit/all).
//   - all:true   → every photo'd product still missing a proposal (ignores limit).
//   - limit      → otherwise the first `limit` photo'd products missing a proposal
//                  (default 20 — a small sample to eyeball quality before the full run).
//   - reprocess  → also include products that already have a proposal.
// Returns { processed, failed, total, totalCostUSD, sample:[{id,current,suggested,confidence}] }.

const NAMING_MODEL          = REORDER_MODEL;        // claude-haiku-4-5 — vision-capable, cheap
const NAMING_MAX_TOKENS     = 300;                  // one short name + a confidence number
const NAMING_CONCURRENCY    = 6;                    // photo'd products processed in parallel
const NAMING_DEFAULT_LIMIT  = 20;                   // default sample size
const NAMING_PROPOSALS_PATH = "aiAssistant/nameProposals";

const NAMING_SYSTEM = [
  "You clean up product names for a sneaker & clothing store catalogue.",
  "You are given a PRODUCT PHOTO and the staff-typed name. Identify the product from the",
  "photo and merge it with the typed name into ONE clean, consistent name.",
  "",
  'FORMAT (exact): "[Brand] [Model] [Colorway]"',
  '- Brand ALWAYS first, full and correctly spelled, NO abbreviations ("Jordan" not "J",',
  '  "Nike" not "Nke", "Air Force 1" not "AF1").',
  "- Use the PHOTO to fix/confirm the brand and the model.",
  "- Use the TYPED NAME to preserve the colorway and any detail the photo can't confirm.",
  "- If unsure of a detail, KEEP the typed wording rather than invent it.",
  "- If you CANNOT confidently identify the brand/model from the photo, DO NOT guess and DO NOT",
  '  write any placeholder ("Unable to determine", "Insufficient information", "Unknown", etc.).',
  "  Instead return the staff-typed name as the suggestion (tidy the capitalization only) with a",
  "  LOW confidence (<= 0.3).",
  '- State the brand ONCE only — never repeat it ("Jordan Air Jordan 4" is WRONG; use',
  '  "Air Jordan 4" or "Jordan 4").',
  "- Keep model codes and acronyms UPPERCASE (FG, SG, TF, AG, IC, OG, SE, GS, TD, SL, XXV, etc.)",
  '  — do not Title-Case them to "Fg".',
  '- The Nike Air Max Plus is known as the "TN". If the shoe is a TN / Air Max Plus, OR the typed',
  '  name contains "TN", KEEP "TN" in the name (e.g. "Nike Air Max Plus TN Black" or "Nike TN',
  '  Black"). NEVER drop a "TN" the typed name used, and never rename a TN to just "Air Max".',
  "- Title Case the rest. No size, price, quantity, SKU, barcode, emoji or extra words.",
  "",
  "Respond with STRICT JSON ONLY (no markdown, no commentary):",
  '{"suggested":"<one clean name>","confidence":<number 0-1>}',
  "confidence = how sure you are the suggested name is correct (1 = brand/model clearly visible).",
].join("\n");

// Belt-and-suspenders: if the model still emits a refusal/placeholder instead of a name,
// we keep the typed name at low confidence (never store these strings as a product name).
const NAMING_REFUSAL_RE = /unable to (?:determine|identify)|insufficient|cannot (?:determine|identify)|can'?t (?:determine|identify)|not enough info|unidentif|unknown product|indeterminate|no (?:clear )?product|placeholder|^n\/?a$/i;

// Fetch a product image and return { base64, mediaType } for an Anthropic image block.
async function fetchImageAsBase64(url) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`image fetch HTTP ${res.status}`);
  const ct = (res.headers.get("content-type") || "").toLowerCase();
  const mediaType =
    ct.includes("png")  ? "image/png"  :
    ct.includes("webp") ? "image/webp" :
    ct.includes("gif")  ? "image/gif"  : "image/jpeg";
  const buf = Buffer.from(await res.arrayBuffer());
  return { base64: buf.toString("base64"), mediaType };
}

// One product → { suggested, confidence, usage }. Falls back to the typed name if the
// model returns nothing usable (so a parse miss never blanks a name).
async function proposeOneName(client, product) {
  const { base64, mediaType } = await fetchImageAsBase64(product.photoUrl);
  const resp = await client.messages.create({
    model: NAMING_MODEL,
    max_tokens: NAMING_MAX_TOKENS,
    system: NAMING_SYSTEM,
    messages: [{
      role: "user",
      content: [
        { type: "image", source: { type: "base64", media_type: mediaType, data: base64 } },
        { type: "text", text: `Staff-typed name: "${product.name || ""}".\nProduct type: ${product.productType || "unknown"}.\nIdentify the product from the photo and return the cleaned name as JSON.` },
      ],
    }],
  });
  const text = (resp.content || []).filter((b) => b.type === "text").map((b) => b.text).join("");
  const parsed = extractJSON(text) || {};
  let suggested = typeof parsed.suggested === "string" ? parsed.suggested.trim() : "";
  let confidence = Number(parsed.confidence);
  if (!Number.isFinite(confidence)) confidence = 0;
  confidence = Math.max(0, Math.min(1, confidence));
  // Never store a blank or a refusal/placeholder — keep the typed name, low confidence.
  if (!suggested || NAMING_REFUSAL_RE.test(suggested)) {
    suggested = (product.name || "").trim();
    confidence = Math.min(confidence, 0.2);
  }
  return { suggested, confidence, usage: resp.usage || {} };
}

exports.cleanProductNames = onCall(
  {
    region: "europe-west1",
    secrets: [anthropicApiKey],
    memory: "512MiB",
    timeoutSeconds: 540,
  },
  async (request) => {
    assertAdmin(request);
    const db = admin.database();
    const data = request.data || {};
    const limit = Number.isFinite(+data.limit) && +data.limit > 0 ? Math.floor(+data.limit) : NAMING_DEFAULT_LIMIT;

    const [prodSnap, propSnap] = await Promise.all([
      db.ref("products").once("value"),
      db.ref(NAMING_PROPOSALS_PATH).once("value"),
    ]);
    const products = prodSnap.val() || {};
    const existing = propSnap.val() || {};

    // Build the work list.
    let ids;
    if (Array.isArray(data.productIds) && data.productIds.length) {
      ids = data.productIds.filter((id) => products[id] && products[id].photoUrl);
    } else {
      ids = Object.keys(products).filter((id) => {
        const p = products[id];
        if (!p || !p.photoUrl) return false;
        if (!data.reprocess && existing[id]) return false;
        return true;
      });
      ids.sort(); // stable order so repeated sample runs advance through the catalogue
      if (!data.all) ids = ids.slice(0, limit);
    }

    const AnthropicCtor = Anthropic.default || Anthropic;
    const client = new AnthropicCtor({ apiKey: anthropicApiKey.value() });

    let processed = 0, failed = 0, totalIn = 0, totalOut = 0;
    const sample = [];

    // Bounded-concurrency pass over the work list.
    let cursor = 0;
    async function worker() {
      while (cursor < ids.length) {
        const id = ids[cursor++];
        const p = products[id];
        try {
          const { suggested, confidence, usage } = await proposeOneName(client, p);
          totalIn  += usage.input_tokens  || 0;
          totalOut += usage.output_tokens || 0;
          await db.ref(`${NAMING_PROPOSALS_PATH}/${id}`).set({
            current: p.name || "",
            suggested,
            confidence,
            photoUrl: p.photoUrl,
            productType: p.productType || null,
            status: "pending",         // pending | approved | rejected (set by the review UI)
            at: Date.now(),
            by: request.auth.uid,
          });
          processed++;
          if (sample.length < 25) sample.push({ id, current: p.name || "", suggested, confidence });
        } catch (err) {
          failed++;
          console.warn(`cleanProductNames: ${id} failed:`, err && err.message);
        }
      }
    }
    await Promise.all(Array.from({ length: Math.min(NAMING_CONCURRENCY, ids.length || 1) }, worker));

    const usage = { input_tokens: totalIn, output_tokens: totalOut };
    const totalCostUSD = estimateCostUSD(usage);
    const today = new Date().toISOString().slice(0, 10);
    await logReorderUsage(db, today, {
      at: Date.now(), kind: "cleanProductNames", by: request.auth.uid,
      productsProcessed: processed, failed, usage, estimatedCostUSD: totalCostUSD,
    });

    return { processed, failed, total: ids.length, totalCostUSD, sample };
  }
);

// ─────────────────────────────────────────────────────────────────────────────
// AI PRODUCT PHOTOS (generateProductPhotos)
// ─────────────────────────────────────────────────────────────────────────────
// Re-shoots each product photo on a pure-white studio background via an image-EDIT
// model (keeps the REAL product), and saves it as a PROPOSAL — it NEVER overwrites
// the product's real photoUrl. Separate from cleanProductNames / analyzeReorderNeeds /
// chatStream. Admin-gated, bounded concurrency, cost-logged to /aiAssistant/usage.
//
// Provider is isolated behind generateWhiteBgImage() so the image model can be swapped
// later without touching the orchestration. Today: OpenAI gpt-image-1 (images.edit).
//
// Per product: server-fetch photoUrl → image edit → upload to
// products/{id}/photo_proposal.jpg (with a Firebase download token) → write
// /aiAssistant/photoProposals/{id} = { originalUrl, proposedUrl, status:"pending", ... }.
//
// request.data (all optional): { limit=12, productIds:[...], category, reprocess=false,
// style: "white" (default, existing behavior) | "house" (Marathon house-style scene,
// conditioned on the Style Kit reference images — see STYLE_KIT_PATH below),
// note: "…" (a per-run fix instruction folded into the prompt),
// sourceUrl: "https://…" (SINGLE-product calls only — the photo to re-shoot when
// it is not the record's hero; Shopify Publishing's photo set is its own list) }.
// Returns { processed, failed, total, estCostUSD, costByEngine, sample, failures }.

const openaiApiKey = defineSecret("OPENAI_API_KEY");
const geminiApiKey = defineSecret("GEMINI_API_KEY");

const PHOTO_MODEL          = "gpt-image-1";   // OpenAI image-edit model (vision in/out)
const PHOTO_SIZE           = "auto";          // match each product's aspect → no top/bottom crop
const PHOTO_DEFAULT_QUALITY = "medium";       // low|medium|high (request param overrides); cost ↑ with quality
const PHOTO_CONCURRENCY    = 3;               // image gen is slow + heavy → keep it low
const PHOTO_DEFAULT_LIMIT  = 12;              // small first batch to eyeball quality + cost
const PHOTO_MAX_BATCH      = 200;            // hard ceiling per call (cost / timeout safety)
const PHOTO_PROPOSALS_PATH = "aiAssistant/photoProposals";
// The bucket is declared ONCE, in lib/photo-scope.cjs, because the same value
// also builds the APP_STORAGE_PREFIX that gates an incoming sourceUrl.
const { STORAGE_BUCKET } = require("./lib/photo-scope.cjs");

// ── House-style ("Style Kit") config ──────────────────────────────────────────
// Reference-conditioned generations: every house-style call attaches the enabled
// Style Kit reference images for the product's template (sneaker | clothing) so
// the output matches the store's signature scene. The kit lives at
// /aiAssistant/styleKit/{template} = { prompt, refs: { refId: { url, enabled, … } } }
// and is managed from the AI Studio Style Kit panel — prompt + refs are re-read
// on every call, so edits take effect next generation with NO redeploy.
const STYLE_KIT_PATH = "aiAssistant/styleKit";

// Scoping decisions live in lib/ so they can be proved without a runtime, a
// secret or a paid image call — the same split every other function here uses.
const {
  resolveNamedIds, resolveSourceUrl, needsCatalogueScan, pickIds, mayRecordProposal,
} = require("./lib/photo-scope.cjs");
const HOUSE_MAX_REFS = 6;   // refs sent per generation (kit can hold more; more refs = more latency)

// gpt-image-1 token pricing (USD per 1M tokens) — used only for an ESTIMATE; the
// authoritative number is the OpenAI bill.
const OAI_TEXT_IN_PER_MTOK  = 5;
const OAI_IMAGE_IN_PER_MTOK = 10;
const OAI_IMAGE_OUT_PER_MTOK = 40;

// The white-bg prompt, the condition rule and the prompt composer live in
// lib/photo-prompt.cjs so the compliance rule can be unit-tested. PHOTO_PROMPT
// is used here ONLY as buildPhotoPrompt's base for the white path — never
// handed to an engine directly, since the raw body carries no condition rule.
// DEFAULT_WHITE_PROMPT is the composed one the adapters fall back to.
const { PHOTO_PROMPT, DEFAULT_WHITE_PROMPT, buildPhotoPrompt } = require("./lib/photo-prompt.cjs");

// DEFAULT house-style locked prompts — code fallbacks only, and since the
// Style Kit Catalogue (20 Nov 2026) ONE copy, in lib/style-kit-catalogue.mjs
// (HOUSE_PROMPT_SNEAKER / HOUSE_PROMPT_CLOTHING / HOUSE_PROMPT_GENERIC), which
// the Style Kit panel imports too. The live prompt is read from
// /aiAssistant/styleKit/{kit}/prompt when one is saved.
// The catalogue is an ES module; this file is CommonJS — loaded once, lazily.
let styleKitCatalogueMod = null;
const styleKitCatalogue = () => (styleKitCatalogueMod || (styleKitCatalogueMod = import("./lib/style-kit-catalogue.mjs")));
let styleKitDriftMod = null;
const styleKitDrift = () => (styleKitDriftMod || (styleKitDriftMod = import("./lib/style-kit-drift.mjs")));


// PROVIDER BOUNDARY: given image bytes + the per-product prompt, return { buffer,
// usage } of a white-bg re-shoot. Swap the body to change image providers.
async function generateWhiteBgImage(client, OpenAINS, imageBuffer, contentType, quality, size, prompt) {
  const toFile = OpenAINS.toFile || (OpenAINS.default && OpenAINS.default.toFile);
  const ext = contentType.includes("png") ? "png" : contentType.includes("webp") ? "webp" : "jpg";
  const file = await toFile(imageBuffer, `product.${ext}`, { type: contentType });
  const res = await client.images.edit({
    model: PHOTO_MODEL,
    image: file,
    prompt: prompt || DEFAULT_WHITE_PROMPT,
    size: size || PHOTO_SIZE,
    quality,
    output_format: "jpeg",   // match the .jpg/image-jpeg upload (gpt-image-1 defaults to PNG)
  });
  const b64 = res && res.data && res.data[0] && res.data[0].b64_json;
  if (!b64) throw new Error("image model returned no image");
  return { buffer: Buffer.from(b64, "base64"), usage: res.usage || {} };
}

function estimateImageCostUSD(usage) {
  const d = (usage && usage.input_tokens_details) || {};
  const textIn  = d.text_tokens  || 0;
  const imageIn = d.image_tokens || ((usage && usage.input_tokens) || 0); // fall back to total input
  const out     = (usage && usage.output_tokens) || 0;
  return +(
    (textIn  / 1e6) * OAI_TEXT_IN_PER_MTOK +
    (imageIn / 1e6) * OAI_IMAGE_IN_PER_MTOK +
    (out     / 1e6) * OAI_IMAGE_OUT_PER_MTOK
  ).toFixed(6);
}

// ── GEMINI engines — "Nano Banana" family ──────────────────────────────────────
// Raw REST (Node-22 global fetch — no SDK dependency). The image comes back as
// base64 inline_data SOMEWHERE in candidates[0].content.parts — we ITERATE the
// parts (don't assume an index), since a response may also carry text.
//
// White-bg workhorse: gemini-3.1-flash-image ("Nano Banana 2") — the forced
// replacement for gemini-2.5-flash-image, which Google retires on 2026-10-02.
// GA id (verified on the v1beta models endpoint alongside its -preview alias;
// GA gets longer deprecation notice, so preferred for this high-volume path).
// Same request/response shape; ~$0.067 per 1K image (was $0.039).
// The Gemini transport (models, rates, timeout, generateContent call) lives in
// lib/gemini-image.cjs, moved there unchanged so the lookbook shares it.
const {
  GEMINI_MODEL, GEMINI_OUT_PER_MTOK, GEMINI_FLAT_IMAGE_USD,
  NBPRO_MODEL, NBPRO_OUT_PER_MTOK, NBPRO_FLAT_IMAGE_USD,
  GEMINI_FETCH_TIMEOUT_MS, geminiGenerateImage, inlineImagePart,
} = require("./lib/gemini-image.cjs");

async function generateWhiteBgImageGemini(apiKey, imageBuffer, contentType, prompt) {
  return geminiGenerateImage(apiKey, GEMINI_MODEL, [
    { text: prompt || DEFAULT_WHITE_PROMPT },
    inlineImagePart(imageBuffer, contentType),
  ], { outPerMtok: GEMINI_OUT_PER_MTOK, flatUsd: GEMINI_FLAT_IMAGE_USD });
}

// House-style generation on Nano Banana Pro: the product photo (+ its box shot,
// for sneakers) and the Style Kit references go in as SEPARATE, text-labelled
// images so the model can't confuse which item to render and which scene to
// copy. Square 2K output — the catalogue grid is square, and 2K costs the same
// as 1K on this model.
async function generateHouseStyleImage(apiKey, prompt, product, box, refs) {
  const parts = [
    { text: prompt },
    { text: "PRODUCT — the item to place in the scene:" },
    inlineImagePart(product.buffer, product.contentType),
  ];
  if (box) {
    parts.push({ text: "PRODUCT'S BOX — reproduce this exact box:" });
    parts.push(inlineImagePart(box.buffer, box.contentType));
  }
  if (refs.length) {
    parts.push({ text: "STYLE REFERENCES — match this exact scene, backdrop, lighting and layout:" });
    for (const r of refs) parts.push(inlineImagePart(r.buffer, r.contentType));
  }
  return geminiGenerateImage(apiKey, NBPRO_MODEL, parts, {
    outPerMtok: NBPRO_OUT_PER_MTOK, flatUsd: NBPRO_FLAT_IMAGE_USD,
    imageConfig: { aspectRatio: "1:1", imageSize: "2K" },
  });
}

// ── Pluggable engine adapter ───────────────────────────────────────────────────
// One interface, two providers. generate(buffer, contentType, { quality, size }) →
// { buffer, costUSD, mime }. Add an engine here; the orchestration never special-
// cases a provider. `makeEngine` is lazy + cached per call.
function makeEngine(name, openaiClient, OpenAINS) {
  if (name === "gemini") {
    const key = geminiApiKey.value();
    return { name: "gemini", generate: (buf, ct, { prompt } = {}) => generateWhiteBgImageGemini(key, buf, ct, prompt) };
  }
  if (name === "nbpro") {
    // House-style only — multi-reference conditioning on Nano Banana Pro.
    // opts.box / opts.refs are { buffer, contentType } (refs: array).
    const key = geminiApiKey.value();
    return {
      name: "nbpro",
      generate: (buf, ct, { prompt, box, refs } = {}) =>
        generateHouseStyleImage(key, prompt, { buffer: buf, contentType: ct }, box, refs || []),
    };
  }
  return {
    name: "openai",
    async generate(buf, ct, { quality, size, prompt } = {}) {
      const { buffer, usage } = await generateWhiteBgImage(openaiClient, OpenAINS, buf, ct, quality, size, prompt);
      return { buffer, costUSD: estimateImageCostUSD(usage), mime: "image/jpeg" };
    },
  };
}

// DEFAULT engine per product, by category (overridable per call via data.engine):
//   Footwear + Clothing → Gemini (clean edges, strong professional studio look).
//   Accessories / Perfume default OpenAI for now.
function defaultEngineFor(product) {
  const c = product && product.category;
  return c === "Footwear" || c === "Clothing" ? "gemini" : "openai";
}

const PHOTO_MAX_BYTES = 15 * 1024 * 1024; // 15 MB cap on a product image
async function fetchImageBuffer(url) {
  let u;
  try { u = new URL(String(url)); } catch { throw new Error("invalid image url"); }
  // SSRF guard: only https Google Storage hosts (where our photoUrls live); no redirects.
  if (u.protocol !== "https:" || !/\.googleapis\.com$/.test(u.hostname)) throw new Error("untrusted image host");
  const res = await fetch(url, { redirect: "error" });
  if (!res.ok) throw new Error(`image fetch HTTP ${res.status}`);
  const declared = Number(res.headers.get("content-length") || 0);
  if (declared && declared > PHOTO_MAX_BYTES) throw new Error("image too large");
  const buffer = Buffer.from(await res.arrayBuffer());
  if (buffer.length > PHOTO_MAX_BYTES) throw new Error("image too large");
  const ct = (res.headers.get("content-type") || "image/jpeg").toLowerCase();
  return { buffer, contentType: ct.startsWith("image/") ? ct : "image/jpeg" };
}

// Upload a buffer to Storage with a Firebase download token; return the public-style
// URL. `mime` matches the engine's output (OpenAI → jpeg; Gemini → usually png) so
// the stored object + content-type are honest and the browser renders it correctly.
async function uploadProposalImage(id, buffer, mime = "image/jpeg") {
  const token = require("crypto").randomUUID();
  const ext = mime.includes("png") ? "png" : mime.includes("webp") ? "webp" : "jpg";
  // Unique per generation so a later reprocess can't mutate an already-approved live
  // image (which points at this object) before its own approval.
  const path = `products/${id}/photo_proposal_${token}.${ext}`;
  await admin.storage().bucket(STORAGE_BUCKET).file(path).save(buffer, {
    resumable: false,
    contentType: mime,
    // Long-cache so the browser reuses the image instead of re-downloading it on
    // every admin re-mount (cuts Storage egress; stops the photo "reload"). Safe:
    // each generation writes a unique path, so cached copies never go stale.
    metadata: { cacheControl: "public, max-age=31536000, immutable", metadata: { firebaseStorageDownloadTokens: token } },
  });
  return `https://firebasestorage.googleapis.com/v0/b/${STORAGE_BUCKET}/o/${encodeURIComponent(path)}?alt=media&token=${token}`;
}

// Trim the white border then CENTRE the product on a uniform white SQUARE canvas
// with a consistent margin — so every catalogue image is the same size + scale and
// a grid of them looks even (fixes "some zoomed in, some further back, some cut
// off"). Best-effort: on any failure, return the engine's raw output unchanged.
const CATALOGUE_CANVAS = 1500;   // output square, px
const CATALOGUE_FILL   = 0.86;   // product fills ~86% of the canvas
const CATALOGUE_TRIM   = 15;     // trim tolerance from pure white (handles near-white 252-254 the model can emit)
// Gentle contrast applied as out = in*slope + intercept (clamped 0-255), tuned so
// the FIXED POINT sits high (~240): pure white (255) clamps back to 255 → the
// background stays perfectly white, and pale/off-white products (~235+, e.g. the
// Edge Runner Off-White reference) barely move and stay separated from the bg —
// while everything below deepens, so black/charcoal/navy products read RICH and
// DARK instead of washing out to grey on white.
const DARK_SLOPE = 1.10, DARK_INTERCEPT = -24;

// Place an (already-cropped) product image CENTRED on a uniform white square at the
// fixed fill ratio + run the dark-strengthen pass. Every catalogue image goes
// through this, so they all share the SAME canvas size, scale and margin → an even grid.
// FRAME HEADROOM (Junid, 1 Dec 2026): the product's lowest point stays above the WhatsApp group frame's safe line
// (lib/frame-headroom.mjs — for a square, 87.3% of the height): the fill box keeps its top margin and its width,
// and its bottom is held at the line, the product centred in what is left. Every catalogue image gets the same box,
// so the grid stays even. → { buffer (PNG, before the finish), placed (fractions) }
async function placeOnWhiteSquare(sharp, innerBuffer) {
  const white = { r: 255, g: 255, b: 255 };
  const { safeBottomFor } = await import("./lib/frame-headroom.mjs");
  const box = Math.round(CATALOGUE_CANVAS * CATALOGUE_FILL);
  const top0 = Math.round((CATALOGUE_CANVAS - box) / 2);
  const bottomMax = Math.floor(safeBottomFor(CATALOGUE_CANVAS, CATALOGUE_CANVAS) * CATALOGUE_CANVAS) - Math.round(CATALOGUE_CANVAS * 0.005);
  const boxH = Math.min(box, bottomMax - top0);
  const fit = await sharp(innerBuffer).resize(box, boxH, { fit: "inside", withoutEnlargement: false }).toBuffer({ resolveWithObject: true });
  const left = Math.round((CATALOGUE_CANVAS - fit.info.width) / 2), top = top0 + Math.round((boxH - fit.info.height) / 2);
  const buffer = await sharp({ create: { width: CATALOGUE_CANVAS, height: CATALOGUE_CANVAS, channels: 3, background: white } })
    .composite([{ input: fit.data, left, top }])
    .linear(DARK_SLOPE, DARK_INTERCEPT)
    .png({ compressionLevel: 1 })
    .toBuffer();
  const C = CATALOGUE_CANVAS;
  return { buffer, placed: { left: left / C, top: top / C, right: (left + fit.info.width) / C, bottom: (top + fit.info.height) / C } };
}

// THE FRAME FINISH (Junid, 1 Dec 2026) on every publisher photo: the product's place against the WhatsApp frame's
// safe area noted (nothing is ever added or blurred, 11 Dec) and the shared crisp
// enhancement (lib/frame-headroom.mjs, the same function the frame renderer runs), one JPEG q92 4:4:4.
// placed: where code put the product (white); else the product's outline is looked for (house). Best-effort: a
// failure keeps the photo as it was.
async function frameFinishPublisher(buffer, { placed = null, outline = false } = {}) {
  try {
    const { finishForFrame } = await import("./lib/frame-headroom.mjs");
    const fin = await finishForFrame(buffer, {
      placed, outline: outline ? require("./lib/product-outline.cjs").outlineMask : null, quality: 92,
      log: (m) => console.log(`generateProductPhotos: ${m}`),
    });
    // The bottom-blur gate: if our own finish left the bottom soft and the plain photo does not, keep the plain one.
    const { safeBottomBlur } = await import("./lib/bottom-blur.mjs");
    if ((await safeBottomBlur(fin.buffer)).blurred) {
      const plain = await require("sharp")(buffer).jpeg({ quality: 92, chromaSubsampling: "4:4:4" }).toBuffer();
      if (!(await safeBottomBlur(plain)).blurred) return { buffer: plain, mime: "image/jpeg", headroom: { ...fin.headroom, plainMaster: "the finish blurred the bottom" } };
    }
    return { buffer: fin.buffer, mime: "image/jpeg", headroom: fin.headroom };
  } catch (e) {
    console.warn("frame finish failed, photo kept as it was:", e && e.message);
    const sharp = require("sharp");
    return { buffer: await sharp(buffer).jpeg({ quality: 92, chromaSubsampling: "4:4:4" }).toBuffer(), mime: "image/jpeg", headroom: { checked: false, why: "the finish failed" } };
  }
}

async function normalizeForCatalogue(buffer, fallbackMime) {
  const sharp = require("sharp");
  const white = { r: 255, g: 255, b: 255 };
  // 1. Flatten alpha onto white + trim the near-white border to a tight crop, so
  //    every product fills the SAME proportion of the canvas (fixes "some zoomed,
  //    some further back"). If trim fails, fall back to the flattened raw — we
  //    still square it below, so the output is NEVER a raw rectangle.
  let inner = null;
  try {
    inner = await sharp(buffer).flatten({ background: white }).trim({ background: white, threshold: CATALOGUE_TRIM }).toBuffer();
  } catch (e) {
    console.warn("normalizeForCatalogue trim failed, squaring untrimmed:", e && e.message);
  }
  // 2. Always emit a uniform 1500² square (this is what keeps the grid even — a raw
  //    1024×1536 passthrough was what made it look uneven and wasted generations).
  try {
    const src = inner || await sharp(buffer).flatten({ background: white }).toBuffer();
    const sq = await placeOnWhiteSquare(sharp, src);
    return frameFinishPublisher(sq.buffer, { placed: sq.placed });
  } catch (e) {
    console.warn("normalizeForCatalogue failed, using raw output:", e && e.message);
    return { buffer, mime: fallbackMime || "image/jpeg" };
  }
}

// House-style outputs keep their generated scene — the white-bg pipeline's
// trim/white-square/dark-strengthen passes would mangle the grid backdrop, so
// they are deliberately BYPASSED. Just cap the size for the catalogue (the
// model already returns square via imageConfig). Best-effort like the white path.
async function normalizeHouseStyle(buffer, fallbackMime) {
  try {
    const sharp = require("sharp");
    const out = await sharp(buffer)
      .resize(CATALOGUE_CANVAS, CATALOGUE_CANVAS, { fit: "inside", withoutEnlargement: true })
      .png({ compressionLevel: 1 })
      .toBuffer();
    return frameFinishPublisher(out, { outline: true });
  } catch (e) {
    console.warn("normalizeHouseStyle failed, using raw output:", e && e.message);
    return { buffer, mime: fallbackMime || "image/jpeg" };
  }
}

// Load the Style Kit for house-style runs: per-template locked prompt (custom
// from RTDB else the code default) + the enabled reference images, capped at
// HOUSE_MAX_REFS (oldest first — the curated core of the kit). Ref buffers are
// fetched ONCE and shared by every product in the batch.
// (The SOCIAL generator's view: sneaker + clothing only. Product photos use
// makeKitResolver below, which routes by the Catalogue.)
async function loadStyleKit(db) {
  const snap = await db.ref(STYLE_KIT_PATH).once("value");
  const node = snap.val() || {};
  const cat = await styleKitCatalogue();
  const out = {};
  for (const template of cat.BASE_KITS) {
    const { prompt } = cat.promptFor(node, template);
    const refEntries = cat.enabledRefs(node, template).slice(0, HOUSE_MAX_REFS);
    const refs = (await Promise.all(refEntries.map(async (r) => {
      try { return await fetchImageBuffer(r.url); }
      catch (err) { console.warn(`styleKit ref ${template}/${r.id} fetch failed:`, err && err.message); return null; }
    }))).filter(Boolean);
    out[template] = { prompt, refs };
  }
  return out;
}

// THE CATALOGUE ROUTER (Junid, 20 Nov 2026): every house-style generation uses
// the kit for the product's catalogue category — its own assignment, else its
// category's kit, then the parent kit, then the house-style default (the old
// sneaker/clothing choice). The kit node is read ONCE per call (a small config
// node) and each kit's reference photos are fetched once and shared.
// → kitFor(product, pid) → { kit, label, chain, dedicated, prompt, promptFamily, refs: [{buffer, contentType}] }
async function makeKitResolver(db) {
  const cat = await styleKitCatalogue();
  const node = (await db.ref(STYLE_KIT_PATH).once("value")).val() || {};
  const refCache = new Map();
  const refsOf = (kit) => {
    if (!refCache.has(kit)) {
      refCache.set(kit, Promise.all(cat.enabledRefs(node, kit).slice(0, HOUSE_MAX_REFS).map(async (r) => {
        try { return await fetchImageBuffer(r.url); }
        catch (err) { console.warn(`styleKit ref ${kit}/${r.id} fetch failed:`, err && err.message); return null; }
      })).then((xs) => xs.filter(Boolean)));
    }
    return refCache.get(kit);
  };
  return async (product, pid) => {
    const r = cat.resolveKit(product, pid, node);
    const refs = await refsOf(r.kit);
    if (refs.length || !r.dedicated) return { ...r, refs };
    // A dedicated kit whose photos could not be fetched never fails the product: the next kit in its chain
    // with photos that load, else the house-style default — the same as the shared generator.
    for (const k of r.chain.slice(r.chain.indexOf(r.kit) + 1)) {
      const got = await refsOf(k);
      if (got.length || k === r.chain[r.chain.length - 1]) {
        const { prompt, family } = cat.promptFor(node, k);
        return { ...r, kit: k, label: cat.kitDefs(node)[k]?.label || k, dedicated: !cat.BASE_KITS.includes(k), prompt, promptFamily: family, refs: got };
      }
    }
    return { ...r, refs };
  };
}

// The product cut out of its own photo, centred on the catalogue's white
// square — the drift fallback: the REAL product, never a drifted one.
async function cutoutOnWhite(buffer) {
  const c = await require("./lib/lookbook-render.cjs").cutout(buffer, { edge: 2048 });
  if (!c || !c.png) throw new Error("the product could not be cut out of its photo");
  // Its own pixels, untouched: flattened on white and centred on the 1500² square
  // (no dark-strengthen pass — the fallback exists to show the product as it is).
  const sharp = require("sharp");
  const box = Math.round(CATALOGUE_CANVAS * CATALOGUE_FILL);
  const fit = await sharp(c.png).flatten({ background: "#ffffff" }).resize(box, box, { fit: "inside" }).toBuffer({ resolveWithObject: true });
  const out = await sharp({ create: { width: CATALOGUE_CANVAS, height: CATALOGUE_CANVAS, channels: 3, background: "#ffffff" } })
    .composite([{ input: fit.data, left: Math.round((CATALOGUE_CANVAS - fit.info.width) / 2), top: Math.round((CATALOGUE_CANVAS - fit.info.height) / 2) }])
    .jpeg({ quality: 92, chromaSubsampling: "4:4:4" }).toBuffer();
  return { buffer: out, mime: "image/jpeg" };
}

// Map a raw per-product error into a short, aggregatable reason the Studio UI can
// show (so a failed run isn't silent). Keeps the common cases legible; falls back
// to a truncated raw message for anything unrecognised.
function classifyPhotoError(msg, engName) {
  const m = String(msg || "").trim();
  // ── OUR OWN CAP IS NOT THE PROVIDER'S ────────────────────────────────────
  // FIRST, and deliberately so. The daily image-generation cap's message
  // contains the word "generated", and "generated" contains "rate" — so the
  // provider branch below matched it and reported a refusal we made
  // ourselves, for free, as "AI credits depleted — check Gemini billing".
  // That is the worst possible misdirection: it sends the reader to a billing
  // page to fix a limit that is in this repository.
  //
  // (The `rate` alternative below is now anchored to a real rate LIMIT for the
  // same reason — a bare /rate/ matches "generated", "accelerate" and
  // "moderate", and an error classifier that guesses is worse than one that
  // quotes.)
  if (/daily image-generation (cap|budget)/i.test(m)) return m.slice(0, 140);
  const provider = engName === "openai" ? "OpenAI" : "Gemini";  // gemini + nbpro → Gemini
  // 402 FIRST, and on its own (10 Nov 2026). Gemini answers a dry prepaid
  // balance with HTTP 402 and status RESOURCE_EXHAUSTED. Folded into the 429
  // line, five days of "credits depleted" read as a possible rate limit, which
  // is the kind of thing one waits out rather than pays.
  if (/HTTP 402|credits are depleted|prepayment credits/i.test(m)) {
    return `AI credits depleted (402) — top up ${provider} prepaid credits`;
  }
  if (/HTTP 429|\brate[ -]?limit|quota|RESOURCE_EXHAUSTED/i.test(m)) {
    return `AI rate-limited or over quota (429) — check ${provider} billing`;
  }
  const kit = m.match(/no usable ([\w-]+) Style Kit references/i);
  if (kit) return `No ${kit[1]} Style Kit references — add & enable refs for that kit`;
  if (/image fetch HTTP|untrusted image host|invalid image url/i.test(m)) return "Couldn't fetch the product image";
  if (/image too large/i.test(m)) return "Product image too large";
  if (/timed out/i.test(m)) return "AI request timed out";
  if (/returned no image/i.test(m)) return "AI returned no image";
  if (/HTTP 5\d\d/i.test(m)) return "AI service error (5xx) — try again";
  return (m || "failed").slice(0, 140);
}

exports.generateProductPhotos = onCall(
  {
    region: "europe-west1",
    secrets: [openaiApiKey, geminiApiKey],
    memory: "2GiB", // the Concrete look runs the background-removal matte (studio.js: ~2 GiB with a 4K photo)
    timeoutSeconds: 540,
  },
  async (request) => {
    // Its OWN permission, not the blanket admin gate — see assertPhotoGeneration.
    await assertPhotoGeneration(request);
    const db = admin.database();
    const data = request.data || {};
    // Hard cap so a large/duplicated request can't fan out a huge, expensive run.
    const wanted = Number.isFinite(+data.limit) && +data.limit > 0 ? Math.floor(+data.limit) : PHOTO_DEFAULT_LIMIT;
    const limit = Math.min(wanted, PHOTO_MAX_BATCH);
    const quality = ["low", "medium", "high"].includes(data.quality) ? data.quality : PHOTO_DEFAULT_QUALITY;
    // Per-call engine OVERRIDE (studio "compare" / per-product re-run). When absent,
    // each product is auto-routed by category (defaultEngineFor): Footwear → Gemini,
    // everything else → OpenAI.
    const engineOverride = ["openai", "gemini"].includes(data.engine) ? data.engine : null;
    // style:"house" = Marathon house-style scene (Style Kit references + Nano
    // Banana Pro, engine override ignored). Anything else = the classic white-bg
    // pipeline, byte-for-byte unchanged.
    // style:"concrete" (Junid, 30 Nov 2026) = the fixed Concrete plate: Gemini steams the garment onto white and
    // code hangs it on the approved plate (concretePlates/forProduct.cjs) — clothing; bags, caps and accessories are
    // cleaned onto white and stood on PLATE-BAG's plinth (newArrivals/studio/concrete.mjs).
    const style = data.style === "house" ? "house" : data.style === "concrete" ? "concrete" : "white";
    // Optional per-run instruction (the studio "regenerate note" / fix chips) — a
    // short, sanitised hint appended to the prompt so the engine knows what to fix.
    const note = typeof data.note === "string"
      ? data.note.replace(/[^\x20-\x7E\u00A0-\uFFFF]+/g, " ").replace(/\s+/g, " ").trim().slice(0, 240)
      : "";

    // ── SCOPE, WITHOUT READING THE CATALOGUE FOR ONE PRODUCT ─────────────────
    // A named-ids call (the Studio's Regenerate, and every call from the
    // Shopify product page) used to read ALL of /products and ALL of
    // /aiAssistant/photoProposals to re-shoot ONE photo — 4,275 records and
    // ~3,500 proposal nodes off the wire for a single image. Those two reads
    // exist for the unattended sweep, which genuinely has to scan to find the
    // next N products missing a photo; a caller that already knows the id
    // needs neither. Fetch exactly the named records instead.
    let products, existing = {};
    const namedIds = resolveNamedIds(data, PHOTO_MAX_BATCH);
    // NO UNATTENDED SWEEP (Junid, 3 Oct): photos are made only for products a
    // person picked. A call naming no products used to scan the catalogue and
    // generate the next N on its own — refused; the generator itself stays.
    if (needsCatalogueScan(namedIds)) {
      throw new HttpsError("invalid-argument", "Pick the products to generate — photos are only made for products you choose.");
    }
    if (!needsCatalogueScan(namedIds)) {
      const snaps = await Promise.all(namedIds.map((id) => db.ref(`products/${id}`).once("value")));
      products = {};
      snaps.forEach((s, i) => { const v = s.val(); if (v) products[namedIds[i]] = v; });
    } else {
      const [prodSnap, propSnap] = await Promise.all([
        db.ref("products").once("value"),
        db.ref(PHOTO_PROPOSALS_PATH).once("value"),
      ]);
      products = prodSnap.val() || {};
      existing = propSnap.val() || {};
    }

    // ── THE PHOTO TO RE-SHOOT ────────────────────────────────────────────────
    // Normally the product record's hero. Shopify Publishing needs an override
    // because its photo set is NOT the record's: the reviewer taps a slot in
    // the publishing strip and expects that image re-shot, and a custom
    // publishing set may not contain the hero at all. Single-product calls
    // only — a source photo means nothing applied across a batch. Untrusted
    // input, so it is bounded here and fetched through fetchImageBuffer's
    // existing SSRF guard (https + *.googleapis.com, no redirects) like any
    // other URL.
    const sourceUrl = resolveSourceUrl(data, namedIds);

    // Named ids keep the caller's order; the sweep filters, sorts and caps.
    // Both branches live in lib/photo-scope.cjs and are node-tested.
    const ids = pickIds({ namedIds, products, existing, sourceUrl, data, limit });

    const OpenAINS = require("openai");
    const OpenAI = OpenAINS.default || OpenAINS;
    const openaiClient = new OpenAI({ apiKey: openaiApiKey.value() });
    // Lazy, cached engines — only the providers actually used get built.
    const engineCache = {};
    const getEngine = (name) => (engineCache[name] || (engineCache[name] = makeEngine(name, openaiClient, OpenAINS)));

    // House style: load the Style Kit (locked prompts + enabled refs) once —
    // the ref buffers are shared across every product in this batch.
    // Routed per product by the Style Kit Catalogue (makeKitResolver).
    const kitFor = style === "house" ? await makeKitResolver(db) : null;
    const drift = style === "house" ? await styleKitDrift() : null;
    const cat = style === "house" ? await styleKitCatalogue() : null;
    const fh = await import("./lib/frame-headroom.mjs"); // the frame + crisp lines (1 Dec 2026)
    const { GLOVE_PROMPT_LINE } = await import("./lib/glove-rule.mjs"); // the new-glove rule (S92-GLOVE)
    const sharpLib = style === "house" ? require("sharp") : null;

    let processed = 0, failed = 0, estCostUSD = 0;
    const costByEngine = { openai: 0, gemini: 0, nbpro: 0 };
    const sample = [];
    const failures = [];   // { id, name, reason } — surfaced to the Studio UI (capped)

    let cursor = 0;
    async function worker() {
      while (cursor < ids.length) {
        const id = ids[cursor++];
        const p = products[id];
        const isClothing = p.category === "Clothing" || p.productType === "clothing";
        const engName = style === "house" || style === "concrete" ? "nbpro" : (engineOverride || defaultEngineFor(p));
        try {
          if (style === "concrete") {
            const srcUrlC = sourceUrl || require("./newArrivals/sourcePhoto.cjs").currentSourceUrl(id, p);
            if (!srcUrlC) throw new Error("no original photo to work from (its photo is an AI photo and no original was kept)");
            let made;
            try {
              made = await require("./concretePlates/forProduct.cjs").concreteForProduct({ db, bucket: admin.storage().bucket(STORAGE_BUCKET), apiKey: geminiApiKey.value(), pid: id, product: p, sourceUrl });
            } catch (err) {
              if (err && err.costUSD) { estCostUSD += err.costUSD; costByEngine.nbpro = +(costByEngine.nbpro + err.costUSD).toFixed(6); }
              throw err;
            }
            estCostUSD += made.usd;
            costByEngine.nbpro = +(costByEngine.nbpro + made.usd).toFixed(6);
            if (mayRecordProposal(sourceUrl)) {
              await db.ref(`${PHOTO_PROPOSALS_PATH}/${id}`).set({
                originalUrl: srcUrlC, proposedUrl: made.url, name: p.name || "", productType: p.productType || null,
                engine: engName, costUSD: +made.usd.toFixed(6), status: "pending", at: Date.now(), by: request.auth.uid,
                style: "concrete", houseStyle: "concrete", plate: made.res.plate, plateVersion: made.res.plateVersion || null,
                ...(made.res.qualityFlag ? { qualityFlag: made.res.qualityFlag, note: made.res.note || null } : {}),
              });
            }
            processed++;
            if (sample.length < 20) sample.push({ id, name: p.name || "", proposedUrl: made.url, engine: engName, sourceUrl: srcUrlC, style: "concrete", ...(made.res.qualityFlag ? { qualityFlag: made.res.qualityFlag } : {}) });
            continue;
          }
          // The override when the caller named one, else the product's ORIGINAL photo (Junid, 29 Nov 2026:
          // every generation and regeneration starts from the original, never an approved AI photo —
          // newArrivals/sourcePhoto.cjs, the one source rule). No original left → this product is refused.
          const srcUrl = sourceUrl || require("./newArrivals/sourcePhoto.cjs").currentSourceUrl(id, p);
          if (!srcUrl) throw new Error("no original photo to work from (its photo is an AI photo and no original was kept)");
          const { buffer, contentType } = await fetchImageBuffer(srcUrl);
          // OpenAI uses a portrait frame for tall garments; Gemini ignores size.
          const size = isClothing ? "1024x1536" : PHOTO_SIZE;
          // THE KIT FOR THIS PRODUCT'S CATEGORY (Catalogue): its own, else its
          // category's, else the parent's, else the house-style default.
          const kit = kitFor ? await kitFor(p, id) : null;
          const template = kit ? kit.kit : (isClothing ? "clothing" : "sneaker");
          // Never write a style:"house" proposal that isn't actually reference-
          // conditioned: if the kit has no enabled refs (or every ref fetch
          // failed), fail this product loudly instead of burning an NB Pro gen on
          // an ungrounded result. The Style Kit panel warns when a kit is empty.
          if (kit && !kit.refs.length) {
            throw new Error(`house style: no usable ${template} Style Kit references`);
          }
          // THE GARMENT FINISH + CHECK (Junid, 21 Nov 2026): clothing gets the garment finish after its kit's prompt,
          // and the drift check also judges lines, wrinkles, tilt and colour; its retry is told the fix.
          const garment = !!(kit && cat && (kit.promptFamily === "clothing" || cat.isGarment(p)));
          // A garment (Junid, 29 Nov 2026): the STEAM first, the kit's prompt, then only what stays — no condition clause.
          const basePrompt = kit ? (garment ? `${kit.prompt} ${cat.GARMENT_KEEP}` : kit.prompt) : null;
          // name-aware + optional per-run fix note; house swaps in the template's locked prompt
          // + THE FRAME + CRISP LINES (Junid, 1 Dec 2026) on a Gemini engine: the house scene (square) leaves its bottom
          // clear for the WhatsApp group frame; white is placed by code, so it gets the crisp line only.
          const framing = [engName === "openai" ? "" : [kit ? fh.headroomPromptLine(1, 1) : "", fh.CRISP_PROMPT_LINE].filter(Boolean).join(" "), GLOVE_PROMPT_LINE].filter(Boolean).join(" "); // (the new-glove rule goes to every engine: S92-GLOVE)
          const composeWith = (n) => [buildPhotoPrompt(p.name, n, basePrompt || PHOTO_PROMPT, garment ? { garmentSteam: cat.GARMENT_STEAM } : {}), framing].filter(Boolean).join("\n\n");
          const prompt = composeWith(note);
          // Sneaker house shots include the product's own box photo when one is
          // saved (photoBoxUrl). Best-effort: a broken box URL downgrades to the
          // no-box prompt path instead of failing the product.
          // (The sneaker family keeps its box; a generic kit — perfume — shows
          // its box when it has one; clothing never had one.)
          let box = null;
          if (kit && kit.promptFamily !== "clothing" && p.photoBoxUrl) {
            try { box = await fetchImageBuffer(p.photoBoxUrl); }
            catch (err) { console.warn(`generateProductPhotos: ${id} box photo fetch failed:`, err && err.message); }
          }
          // The quality retry's fix (garments) joins the run's own note; the condition rule still comes last.
          const withFix = (fixNote) => [note, fixNote].map((x) => String(x || "").trim()).filter(Boolean).join(" — ");
          const runOnce = (fixNote = null) => getEngine(engName)
            .generate(buffer, contentType, { quality, size, prompt: fixNote ? composeWith(withFix(fixNote)) : prompt, box, refs: kit ? kit.refs : undefined });
          let { buffer: rawBuf, costUSD, mime: rawMime } = await runOnce();
          // ── THE DRIFT CHECK (house style): the result against the ORIGINAL
          // photo. Drifted → ONE retry; drifted again → the product's own
          // cut-out on white. A check that cannot run never counts as a drift.
          let driftInfo = null, driftFallback = false;
          // The drift check judges against the TRUE original photograph: when the hero was itself an
          // approved generation, photoUrlOriginal is the real staff photo (best-effort; else the input).
          let truth = buffer;
          if (kit && !sourceUrl && p.photoUrlOriginal && p.photoUrlOriginal !== srcUrl) {
            try { truth = (await fetchImageBuffer(p.photoUrlOriginal)).buffer; } catch { truth = buffer; }
          }
          if (kit) {
            const d1 = await drift.checkDrift({ original: truth, generated: rawBuf }, { apiKey: geminiApiKey.value(), sharp: sharpLib, garment });
            driftInfo = { first: d1.checked ? (d1.drift ? "drifted" : "same") : "unchecked", issues: d1.issues || "", ...(garment ? { check: "garment", faults: d1.faults || [] } : {}) };
            if (d1.drift) {
              console.warn(`generateProductPhotos: ${id} drifted (${d1.issues}) — retrying once`);
              let second = null;
              // A retry that fails outright never costs the product: the cut-out stands in for the drifted photo.
              try { second = await runOnce(garment ? cat.garmentFixNote(d1.faults) : null); costUSD += second.costUSD; }
              catch (err) { console.warn(`generateProductPhotos: ${id} drift retry failed:`, err && err.message); driftInfo.retry = "failed"; driftFallback = true; }
              if (second) {
                const d2 = await drift.checkDrift({ original: truth, generated: second.buffer }, { apiKey: geminiApiKey.value(), sharp: sharpLib, garment });
                driftInfo.retry = d2.checked ? (d2.drift ? "drifted" : "same") : "unchecked";
                if (d2.drift) { driftInfo.retryIssues = d2.issues || ""; if (garment) driftInfo.retryFaults = d2.faults || []; driftFallback = true; }
                else { rawBuf = second.buffer; rawMime = second.mime; }
              }
            }
          }
          // White: trim + centre on a uniform white square so the catalogue grid is
          // consistent. House: keep the generated scene — resize only. Drifted
          // twice: the real product cut out of its photo.
          // (No clean cut-out: the generated photo is kept — it was paid for — and the record says it drifted.)
          let cut = null;
          if (driftFallback) {
            // The REAL product (the staff photo the check judged against), never an earlier generated hero.
            try { cut = await cutoutOnWhite(truth); }
            catch (err) {
              console.warn(`generateProductPhotos: ${id} no cut-out for the drift fallback:`, err && err.message);
              // A garment that failed the check twice is never proposed (Junid, 21 Nov 2026: never post a failed image).
              if (garment) {
                estCostUSD += costUSD;
                costByEngine[engName] = +(costByEngine[engName] + costUSD).toFixed(6);
                throw new Error("failed the quality check twice and the product could not be cut out cleanly");
              }
              driftFallback = false; driftInfo.fallback = "no-cutout";
            }
          }
          const { buffer: outBuf, mime } = cut
            ? cut
            : kit
              ? await normalizeHouseStyle(rawBuf, rawMime)
              : await normalizeForCatalogue(rawBuf, rawMime);
          const proposedUrl = await uploadProposalImage(id, outBuf, mime);
          // THE BOTTOM-BLUR GATE (11 Dec 2026): a blurred bottom is flagged — "Approve all" leaves it out.
          const blurGate = await import("./lib/bottom-blur.mjs");
          const blurred = blurGate.blurFields(await blurGate.safeBottomBlur(outBuf));
          estCostUSD += costUSD;
          costByEngine[engName] = +(costByEngine[engName] + costUSD).toFixed(6);
          // ── A sourceUrl CALL WRITES NO PROPOSAL NODE ─────────────────────
          // /aiAssistant/photoProposals is keyed by product id and written
          // with .set() — a whole-node REPLACE. It belongs to the AI Studio
          // review lane, and a caller that re-shoots one slot of a Shopify
          // publishing set must not write into it, for two reasons that both
          // end in real damage:
          //
          //   · It would silently destroy an unreviewed AI Studio candidate
          //     for the same product — already generated, already paid for.
          //   · Worse, `originalUrl` on that node is what AI Studio's approve
          //     writes into products/{id}/photoUrlOriginal. A publishing photo
          //     can itself be a generated image, so approving such a proposal
          //     in the OTHER surface would overwrite the record's pointer to
          //     the TRUE original with a generated one — the file survives in
          //     Storage with nothing left referencing it. "Originals are never
          //     overwritten" has to hold across both surfaces, not one.
          //
          // So the image is returned and nothing is recorded. It stays in
          // Storage as an immutable object; if the caller discards it, it is
          // an orphan, which is the honest price of not corrupting a lane that
          // belongs to somebody else.
          if (mayRecordProposal(sourceUrl)) {
            await db.ref(`${PHOTO_PROPOSALS_PATH}/${id}`).set({
              // Unchanged, and deliberately so: this branch only runs when NO
              // sourceUrl was named, so p.photoUrl is what was read. Prefer the
              // TRUE original — if this product was already approved once,
              // p.photoUrl is itself a generated image, and photoUrlOriginal is
              // the record's only pointer back to the real photograph.
              // The photo this was made from — always the original now (srcUrl), never an AI photo, so AI Studio's
              // approve can no longer write an AI photo into photoUrlOriginal.
              originalUrl: srcUrl,
              proposedUrl,
              // The house style (Junid, 30 Nov 2026): this branch is Marathon's (white or house scene).
              houseStyle: "marathon",
              name: p.name || "",
              productType: p.productType || null,
              engine: engName,                 // which engine made THIS proposal
              costUSD: +costUSD.toFixed(6),     // its per-image cost
              status: "pending",          // pending | approved | rejected (set by the review UI)
              at: Date.now(),
              by: request.auth.uid,
              // House-style provenance (absent on white runs — their records are unchanged).
              ...(kit ? { style: "house", template, kit: kit.kit, kitLabel: kit.label, refsUsed: kit.refs.length } : {}),
              ...(driftInfo ? { drift: driftInfo } : {}),
              ...(driftFallback ? { driftFallback: "cutout" } : {}),
              ...blurred,
            });
          }
          processed++;
          // `sourceUrl` echoes back the image this generation was ACTUALLY made
          // from. A caller that asked for a specific photo can compare it and
          // refuse to show a side-by-side against a different one — which is
          // what a deployed build older than this argument would produce, and
          // what a rollback would produce again.
          if (sample.length < 20) sample.push({ ...(blurred.qualityFlag ? { qualityFlag: blurred.qualityFlag } : {}), id, name: p.name || "", proposedUrl, engine: engName, sourceUrl: srcUrl,
            ...(kit ? { kit: kit.kit, kitLabel: kit.label } : {}), ...(driftInfo ? { drift: driftInfo } : {}), ...(driftFallback ? { driftFallback: "cutout" } : {}) });
        } catch (err) {
          failed++;
          if (failures.length < 50) failures.push({ id, name: p.name || "", reason: classifyPhotoError(err && err.message, engName) });
          console.warn(`generateProductPhotos: ${id} (${engName}) failed:`, err && err.message);
        }
      }
    }
    await Promise.all(Array.from({ length: Math.min(PHOTO_CONCURRENCY, ids.length || 1) }, worker));

    estCostUSD = +estCostUSD.toFixed(4);
    const today = new Date().toISOString().slice(0, 10);
    // ── THE SPEND LEDGER ────────────────────────────────────────────────────
    // Already written for every run; `byEmail` is new. `by` is a Firebase uid,
    // which is unreadable to a human — a ledger that says
    // "oBvHU5gjelRbnyFW2KnNLP9Rofy2 spent $4.02" answers nobody's question
    // without a second lookup. The email is stamped at write time because the
    // account it names may be renamed or deleted later, and a spend record must
    // still say who spent it. There is no cap here on purpose (owner decision
    // 2026-08-23): this is visibility, not a control.
    await logReorderUsage(db, today, {
      at: Date.now(), kind: "generateProductPhotos",
      by: request.auth.uid, byEmail: request.auth.token?.email || null,
      imagesGenerated: processed, failed, quality, estimatedCostUSD: estCostUSD,
      engine: style === "house" ? "nbpro" : (engineOverride || "auto"), style, costByEngine,
    });

    return { processed, failed, total: ids.length, estCostUSD, costByEngine, sample, failures };
  }
);

// ─────────────────────────────────────────────────────────────────────────────
// Chat proxy (marathon-ai frontend → Anthropic) — Phase 3 backend
// ─────────────────────────────────────────────────────────────────────────────
// chatStream is the server-side proxy for marathon-ai's chat view. The
// frontend cannot call Anthropic directly because doing so would bundle the
// API key into a publicly-fetchable JS file on marathon-club-ai.web.app
// (Firebase Hosting is static, no auth gate on assets). This function keeps
// the key inside Secret Manager and exposes a thin SSE streaming endpoint.
//
// Flow on each request:
//   1. Verify the Firebase ID token in the Authorization header. Reject if
//      missing/invalid OR if the verified email isn't a super admin's.
//   2. Read /orders, /insights_log, /insights/reorderPlan/latest. Take the
//      most recent CHAT_CONTEXT_RECENT_LIMIT entries from orders + logs
//      (full plan is small enough to send whole).
//   3. Build the system prompt with the spec'd Marathon-business preamble
//      plus the live context as compact JSON.
//   4. Open an Anthropic streaming session and pipe text deltas to the
//      client as SSE events.
//
// SSE event shape (all events are JSON in the `data:` field):
//   { type: "context", summary: { ordersSent, logsSent, planGeneratedAt } }
//   { type: "token",   text: "..." }
//   { type: "done",    usage: { input_tokens, output_tokens } }
//   { type: "error",   message: "..." }
//
// CORS: allowlist (production hosting + Vite dev ports). Preflight handled.
// Body: { messages: [{ role, content }, ...] } — Anthropic message format.
// ─────────────────────────────────────────────────────────────────────────────

const CHAT_MODEL                  = "claude-sonnet-4-6";
const CHAT_MAX_TOKENS             = 4096;
const CHAT_CONTEXT_RECENT_LIMIT   = 100;
// How many rows the bounded read pulls before the newest CHAT_CONTEXT_RECENT_LIMIT
// are picked out of them by timestamp. Twenty times the slice — about two days
// of trading — so the key/timestamp disagreement on this node cannot change
// which hundred the model sees.
const CHAT_CONTEXT_FETCH          = 2000;
const CHAT_ALLOWED_ORIGINS = new Set([
  "https://marathon-club-ai.web.app",
  "http://localhost:5174",
  "http://localhost:5173",
]);

function chatSystemPrompt({ orders, logs, plan }) {
  const recent = (obj, limit) => {
    const arr = Object.values(obj || {}).filter(v => v && typeof v === "object");
    arr.sort((a, b) => String(b.timestamp || "").localeCompare(String(a.timestamp || "")));
    return arr.slice(0, limit);
  };
  const recentOrders = recent(orders, CHAT_CONTEXT_RECENT_LIMIT);
  const recentLogs   = recent(logs,   CHAT_CONTEXT_RECENT_LIMIT);

  return `You are an AI business assistant for Marathon, a sneaker retail store in Durban, South Africa with 3 locations (Pine, PE, Trophy). You have access to the store's current data including orders, stock depletions, and AI reorder analysis. Answer questions about inventory, sales patterns, reorder decisions, and business strategy. Be direct and specific — this is a working tool, not a demo.

LIVE STORE DATA (snapshot at the start of this turn):

Recent orders (most recent ${recentOrders.length} of ${Object.keys(orders || {}).length} total):
${JSON.stringify(recentOrders)}

Recent insights events (most recent ${recentLogs.length} of ${Object.keys(logs || {}).length} total):
${JSON.stringify(recentLogs)}

Latest AI reorder plan${plan?.generatedAt ? ` (generated ${new Date(plan.generatedAt).toISOString()})` : ""}:
${plan ? JSON.stringify(plan) : "No plan has been generated yet."}`;
}

exports.chatStream = onRequest(
  {
    region: "europe-west1",
    secrets: [anthropicApiKey],
    timeoutSeconds: 540,
    memory: "512MiB",
  },
  async (req, res) => {
    // ── CORS — manual because SSE responses need streaming-friendly headers.
    const origin = req.headers.origin || "";
    if (CHAT_ALLOWED_ORIGINS.has(origin)) {
      res.set("Access-Control-Allow-Origin", origin);
      res.set("Access-Control-Allow-Headers", "Authorization, Content-Type");
      res.set("Access-Control-Allow-Methods", "POST, OPTIONS");
      res.set("Vary", "Origin");
    }
    if (req.method === "OPTIONS") {
      res.set("Access-Control-Max-Age", "3600");
      return res.status(204).send("");
    }
    if (req.method !== "POST") {
      return res.status(405).json({ error: "Method not allowed" });
    }

    // ── Auth: verify Firebase ID token + email allowlist.
    const authHeader = req.headers.authorization || "";
    const idToken = authHeader.startsWith("Bearer ") ? authHeader.slice(7) : null;
    if (!idToken) {
      return res.status(401).json({ error: "Missing Authorization bearer token." });
    }
    let decoded;
    try {
      decoded = await admin.auth().verifyIdToken(idToken);
    } catch (err) {
      console.warn("chatStream: token verification failed:", err.code || err.message);
      return res.status(401).json({ error: "Invalid or expired token." });
    }
    if (!isSuperAdminToken(decoded)) { // verified email only (CodeRabbit, PR #896)
      console.warn(`chatStream: forbidden caller ${decoded.email}`);
      return res.status(403).json({ error: "Forbidden." });
    }

    // ── Validate body.
    const messages = req.body && req.body.messages;
    if (!Array.isArray(messages) || messages.length === 0) {
      return res.status(400).json({ error: "messages must be a non-empty array." });
    }

    // ── Load live context. RTDB reads under Admin SDK bypass security rules.
    //
    // /insights_log is read BOUNDED. This used to be once("value") on the whole
    // node — 35.99 MB, per chat turn — to hand the model its newest 100 rows.
    // The Admin SDK bypasses the rule that would refuse that shape, but the
    // egress is the same egress, and this project's largest bill is egress.
    //
    // limitToLast(CHAT_CONTEXT_FETCH) by KEY, then the same sort-by-timestamp
    // and slice the prompt builder always did. Key order and timestamp order
    // disagree by up to a few minutes on this node, so the fetch is twenty
    // times the slice — two days of trading against a hundred rows — and the
    // hundred that come out are the same hundred.
    const db = admin.database();
    let ordersSnap, logsSnap, planSnap, totalsSnap;
    try {
      [ordersSnap, logsSnap, planSnap, totalsSnap] = await Promise.all([
        db.ref("orders").once("value"),
        db.ref("insights_log").orderByKey().limitToLast(CHAT_CONTEXT_FETCH).once("value"),
        db.ref("insights/reorderPlan/latest").once("value"),
        db.ref("insights_rollup/meta/logTotals").once("value"),
      ]);
    } catch (err) {
      console.error("chatStream: context read failed:", err.message);
      return res.status(503).json({ error: "Could not load store context." });
    }

    const orders = ordersSnap.val() || {};
    const logs   = logsSnap.val()   || {};
    const plan   = planSnap.val()   || null;
    const ordersCount = Object.keys(orders).length;
    // "of N total" in the prompt. The bounded read cannot know it, so it comes
    // from the rollup's running counter; with no counter the prompt says how
    // many rows it is looking at rather than inventing a total.
    const logTotals = totalsSnap.val();
    const logsCount   = Number(logTotals && logTotals.n) || Object.keys(logs).length;
    const ordersSent  = Math.min(ordersCount, CHAT_CONTEXT_RECENT_LIMIT);
    const logsSent    = Math.min(logsCount,   CHAT_CONTEXT_RECENT_LIMIT);

    // ── Open the SSE stream. From here on, errors are reported as SSE events
    // (HTTP headers have already been sent, so 4xx/5xx is no longer an option).
    res.set("Content-Type", "text/event-stream");
    res.set("Cache-Control", "no-cache");
    res.set("Connection", "keep-alive");
    res.set("X-Accel-Buffering", "no"); // tell any intermediate proxy not to buffer
    res.flushHeaders?.();

    const sse = (event) => {
      res.write(`data: ${JSON.stringify(event)}\n\n`);
    };

    sse({
      type: "context",
      summary: {
        ordersTotal:           ordersCount,
        ordersSent,
        insightsLogTotal:      logsCount,
        insightsLogSent:       logsSent,
        reorderPlanGeneratedAt: plan?.generatedAt || null,
        reorderPlanPresent:    !!plan,
      },
    });

    const system = chatSystemPrompt({ orders, logs, plan });

    const AnthropicCtor = Anthropic.default || Anthropic;
    const client = new AnthropicCtor({ apiKey: anthropicApiKey.value() });

    try {
      const stream = await client.messages.stream({
        model: CHAT_MODEL,
        max_tokens: CHAT_MAX_TOKENS,
        system,
        messages,
      });

      for await (const event of stream) {
        if (event.type === "content_block_delta" && event.delta?.type === "text_delta") {
          sse({ type: "token", text: event.delta.text });
        }
      }

      const final = await stream.finalMessage();
      const usage = final?.usage || {};
      sse({
        type: "done",
        usage: {
          input_tokens:  usage.input_tokens  || 0,
          output_tokens: usage.output_tokens || 0,
        },
      });
      console.log(`chatStream: completed for ${decoded.email}, tokens in/out: ${usage.input_tokens || 0}/${usage.output_tokens || 0}`);
    } catch (err) {
      const status = err && err.status;
      console.error("chatStream: Anthropic call failed:", status, err.message);
      // Errors after headers flushed must come back as SSE events, not HTTP.
      sse({ type: "error", message: err.message || `AI service error${status ? ` (HTTP ${status})` : ""}.` });
    }

    res.end();
  }
);

// ─────────────────────────────────────────────────────────────────────────────
// Staff user management (super-admin only)
// ─────────────────────────────────────────────────────────────────────────────
// Three callable functions for super-admin-only staff user lifecycle. The
// Firebase Auth client SDK can't create or delete users — only this admin
// SDK path can — so the UI at /#admin/users calls these instead of touching
// auth directly. /users/{uid} reads/writes for permission edits go straight
// to RTDB from the client (no Cloud Function needed); these only handle
// auth-side operations + paired /users record creation/deletion.
//
// Auth gate: assertAdmin (mirrors analyzeReorderNeeds + broadcast functions).
// Token transforms: toAuthPassword + usernameToEmail from ./lib/auth-utils.cjs
// (the same module Login.jsx imports its ES-module mirror from).

// Every permission the staff editor can grant. MUST stay a superset of the
// client catalog in src/components/permissionCatalog.js — createStaffUser rejects
// any permission not listed here, so a missing key silently blocks account
// creation (that is exactly how Warehouse users became un-creatable: their
// default set includes stock_management/stock_add/barcode, which used to be
// absent from this list). `display_refills` is retained as a legacy no-op so
// old records that still carry it don't fail validation on edit.
const VALID_PERMISSIONS = [
  "store_assistant", "warehouse",     "source",        "place_orders",
  "product_admin",   "insights",      "broadcast",     "customer_data",
  "stock_management","stock_add",     "barcode",       "user_management",
  "display_checks",  // Display Checks module (clothing) — mirrors permissionCatalog.js
  // Online & Content — surfaces that used to be gated on stockRole "admin" and
  // so could only be granted by handing out stock-write over the whole estate.
  // Both mirror permissionCatalog.js; see permFlagsFor there for why each one
  // also needs a flag in /users/{uid}/permFlags before a RULE can read it.
  "shopify_publish",  // Shopify Publishing (writes /shopify_publish)
  "photo_generation", // generateProductPhotos — SPENDS MONEY per image
  // Engine Policy card + setCategoryPolicy (owner request 2026-08-27). Granting
  // it opens the category map for the WHOLE network; it grants no RTDB write of
  // its own — the callable writes with the Admin SDK.
  "engine_policy",
  // Card Recon (2026-08-28): capture the FNB terminal's batch slip and see the
  // variance against the POS tender ledger. Gates the phone screen and the
  // cardBatchCapture callable (cardRecon/cardRecon.js) via the permFlags
  // scalar; spends a Gemini OCR call per capture. NOT a stock permission.
  "card_recon",
  "display_refills", // legacy no-op — kept for back-compat only
];

// Server-side twin of permFlagsFor() in src/components/permissionCatalog.js.
// The two cannot share a module (that one is ESM in the bundle, this is CJS in
// functions), so the shape is duplicated deliberately and pinned by a test that
// runs both over the same inputs and requires identical output.
function permFlagsFor(permissions) {
  const flags = {};
  for (const key of Array.isArray(permissions) ? permissions : []) {
    if (typeof key === "string" && key) flags[key] = true;
  }
  return Object.keys(flags).length ? flags : null;
}
const VALID_ROLES = ["admin", "store_assistant", "warehouse"];
// Stock role gates inventory WRITES in the RTDB rules, separate from the app
// role. createStaffUser accepts an optional stockRole so a Warehouse account is
// write-capable the moment it's created (no separate second step). "" / absent
// clears it (no stock-write access).
const VALID_STOCK_ROLES = ["", "store", "warehouse", "pos", "admin"];
// Sensible stockRole per app role when the client doesn't send one explicitly.
const DEFAULT_STOCK_ROLE = { admin: "admin", warehouse: "warehouse", store_assistant: "" };

// ─── PICKUP-BOARD VOICE (natural TTS) ─────────────────────────────────────────
// One callable, pluggable engines for the TV pickup board's spoken announcements:
//   • openai      — tts-1 (bound OPENAI_API_KEY), voice nova/coral/…
//   • elevenlabs  — most human; key read at RUNTIME from Secret Manager so the
//                   function deploys BEFORE the key exists and ACTIVATES the moment
//                   ELEVENLABS_API_KEY is created (no redeploy). Absent ⇒ inactive.
//   • browser     — client-side speechSynthesis (handled on the TV, not here).
// Each generated clip is CACHED in Storage per engine+voice+text, so after the
// first generation an announcement replays instantly and free. Text is locked to
// the pickup-announcement shape so it can't be abused for arbitrary paid TTS.
const OPENAI_TTS_MODEL = "tts-1";
const OPENAI_TTS_COST_PER_MCHAR = 15;                 // $15 / 1M chars (tts-1)
const ELEVEN_MODEL = "eleven_turbo_v2_5";
const ELEVEN_DEFAULT_VOICE = "EXAVITQu4vr4xnSDxMaL";  // "Sarah" — clear, friendly
const ELEVEN_COST_PER_KCHAR = 0.10;                   // ≈ turbo pricing (approx, for logging)
const VOICE_TEXT_RE = /^(Order number .{1,24}, (ready for collection|out of stock|scheduled for tomorrow)\.?|Pickup announcements on\.?)$/;

// Fixed vocabulary the TV pickup board preloads and plays LOCALLY (digit-by-digit
// number reading). token → exact words. MUST match VOICE_VOCAB in src/App.jsx.
const VOICE_VOCAB = {
  order_number: "Order number",
  d0: "zero", d1: "one", d2: "two",   d3: "three", d4: "four",
  d5: "five", d6: "six", d7: "seven", d8: "eight", d9: "nine",
  ready:    "ready for collection",
  oos:      "out of stock",
  tomorrow: "scheduled for tomorrow",
  enabled:  "Pickup announcements on",
};

function ttsCacheKey(engine, voice, text) {
  const t = String(text).toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "");
  const v = String(voice || "default").replace(/[^a-z0-9]+/gi, "").toLowerCase();
  return `${engine}_${v}_${t}`.slice(0, 100);
}

// Runtime ElevenLabs key (NOT a bound secret — lets the function deploy before the
// key exists). Cached per instance; null when the secret is absent/unreadable.
let _elevenKey = null; let _elevenCheckedAt = 0;
async function getElevenKey() {
  if (_elevenKey) return _elevenKey;                      // found → cache for the instance lifetime
  if (Date.now() - _elevenCheckedAt < 60000) return null; // absent → re-check at most once/min (so activation is near-immediate, no hammering)
  _elevenCheckedAt = Date.now();
  try {
    const { SecretManagerServiceClient } = require("@google-cloud/secret-manager");
    const client = new SecretManagerServiceClient();
    const [v] = await client.accessSecretVersion({ name: "projects/marathon-club/secrets/ELEVENLABS_API_KEY/versions/latest" });
    _elevenKey = (v.payload.data.toString("utf8") || "").trim() || null;
  } catch { _elevenKey = null; }
  return _elevenKey;
}

async function ttsTokenUrl(file, path) {
  const [md] = await file.getMetadata();
  let token = md.metadata && md.metadata.firebaseStorageDownloadTokens;
  token = token ? String(token).split(",")[0] : null;
  if (!token) { token = require("crypto").randomUUID(); await file.setMetadata({ metadata: { firebaseStorageDownloadTokens: token } }); }
  return `https://firebasestorage.googleapis.com/v0/b/${STORAGE_BUCKET}/o/${encodeURIComponent(path)}?alt=media&token=${token}`;
}

// Get (cache-hit) or generate+cache one OpenAI TTS clip. Deterministic Storage path
// keyed by voice+text, so re-requesting the same word is free and idempotent. Used
// by the vocab preload (and the legacy single-clip path). chars = billable chars
// generated this call (0 on a cache hit).
async function openaiTtsUrl(bucket, voice, text) {
  const path = `tts/${ttsCacheKey("openai", voice, text)}.mp3`;
  const file = bucket.file(path);
  const [exists] = await file.exists();
  if (exists) return { url: await ttsTokenUrl(file, path), cached: true, chars: 0 };
  const res = await fetch("https://api.openai.com/v1/audio/speech", {
    method: "POST",
    headers: { "Authorization": `Bearer ${openaiApiKey.value()}`, "Content-Type": "application/json" },
    body: JSON.stringify({ model: OPENAI_TTS_MODEL, voice: voice || "nova", input: text, response_format: "mp3" }),
  });
  if (!res.ok) throw new HttpsError("internal", `openai tts ${res.status}: ${(await res.text().catch(() => "")).slice(0, 120)}`);
  const buf = Buffer.from(await res.arrayBuffer());
  const token = require("crypto").randomUUID();
  await file.save(buf, { resumable: false, contentType: "audio/mpeg", metadata: { metadata: { firebaseStorageDownloadTokens: token } } });
  const url = `https://firebasestorage.googleapis.com/v0/b/${STORAGE_BUCKET}/o/${encodeURIComponent(path)}?alt=media&token=${token}`;
  return { url, cached: false, chars: text.length };
}

exports.pickupVoice = onCall(
  { region: "europe-west1", secrets: [openaiApiKey], memory: "256MiB", timeoutSeconds: 120 },
  async (request) => {
    if (!request.auth) throw new HttpsError("unauthenticated", "Sign-in required.");
    const data = request.data || {};

    // Status probe for the admin selector: which engines are usable right now.
    if (data.status) {
      return { engines: { browser: true, openai: true, elevenlabs: !!(await getElevenKey()) } };
    }

    // Vocab preload for the TV: generate (or cache-hit) the whole fixed vocabulary in
    // one OpenAI voice and return { token → url }. The board fetches + decodes these
    // once at startup and plays announcements locally. Idempotent: after the first
    // generation every call is cache hits. Fixed internal wordlist, so it bypasses
    // VOICE_TEXT_RE (it can't be abused for arbitrary paid TTS).
    if (data.vocab) {
      const vvoice = String(data.voice || "nova").trim().slice(0, 40) || "nova";
      const bucket = admin.storage().bucket(STORAGE_BUCKET);
      const entries = Object.entries(VOICE_VOCAB);
      const results = await Promise.all(entries.map(async ([tok, words]) => {
        const { url, chars } = await openaiTtsUrl(bucket, vvoice, words);
        return [tok, url, chars];
      }));
      const urls = {};
      let genChars = 0;
      for (const [tok, url, chars] of results) { urls[tok] = url; genChars += chars; }
      if (genChars) {
        try { await logReorderUsage(admin.database(), new Date().toISOString().slice(0, 10), { at: Date.now(), kind: "pickupVoiceVocab", by: request.auth.uid, engine: "openai", chars: genChars, costUSD: +((genChars / 1e6) * OPENAI_TTS_COST_PER_MCHAR).toFixed(6) }); } catch { /* best-effort */ }
      }
      return { urls, voice: vvoice };
    }

    const text = String(data.text || "").trim();
    const engine = ["openai", "elevenlabs"].includes(data.engine) ? data.engine : "openai";
    const voice = String(data.voice || "").trim().slice(0, 40);
    if (!VOICE_TEXT_RE.test(text)) throw new HttpsError("invalid-argument", "Unsupported announcement text.");

    const bucket = admin.storage().bucket(STORAGE_BUCKET);
    const path = `tts/${ttsCacheKey(engine, voice, text)}.mp3`;
    const file = bucket.file(path);

    const [exists] = await file.exists();
    if (exists) return { url: await ttsTokenUrl(file, path), engine, cached: true, costUSD: 0 };

    let buf, costUSD = 0;
    if (engine === "elevenlabs") {
      const k = await getElevenKey();
      if (!k) throw new HttpsError("failed-precondition", "elevenlabs_inactive"); // TV falls back to Browser
      const vid = voice || ELEVEN_DEFAULT_VOICE;
      const res = await fetch(`https://api.elevenlabs.io/v1/text-to-speech/${vid}?output_format=mp3_44100_128`, {
        method: "POST",
        headers: { "xi-api-key": k, "Content-Type": "application/json" },
        body: JSON.stringify({ text, model_id: ELEVEN_MODEL }),
      });
      if (!res.ok) throw new HttpsError("internal", `elevenlabs ${res.status}: ${(await res.text().catch(() => "")).slice(0, 120)}`);
      buf = Buffer.from(await res.arrayBuffer());
      costUSD = +((text.length / 1000) * ELEVEN_COST_PER_KCHAR).toFixed(6);
    } else {
      const res = await fetch("https://api.openai.com/v1/audio/speech", {
        method: "POST",
        headers: { "Authorization": `Bearer ${openaiApiKey.value()}`, "Content-Type": "application/json" },
        body: JSON.stringify({ model: OPENAI_TTS_MODEL, voice: voice || "nova", input: text, response_format: "mp3" }),
      });
      if (!res.ok) throw new HttpsError("internal", `openai tts ${res.status}: ${(await res.text().catch(() => "")).slice(0, 120)}`);
      buf = Buffer.from(await res.arrayBuffer());
      costUSD = +((text.length / 1e6) * OPENAI_TTS_COST_PER_MCHAR).toFixed(6);
    }

    const token = require("crypto").randomUUID();
    await file.save(buf, { resumable: false, contentType: "audio/mpeg", metadata: { metadata: { firebaseStorageDownloadTokens: token } } });
    const url = `https://firebasestorage.googleapis.com/v0/b/${STORAGE_BUCKET}/o/${encodeURIComponent(path)}?alt=media&token=${token}`;
    try { await logReorderUsage(admin.database(), new Date().toISOString().slice(0, 10), { at: Date.now(), kind: "pickupVoice", by: request.auth.uid, engine, chars: text.length, costUSD }); } catch { /* best-effort */ }
    return { url, engine, cached: false, costUSD };
  }
);

exports.createStaffUser = onCall(
  { region: "europe-west1" },
  async (request) => {
    assertAdmin(request);

    const { username, displayName, pin, role, permissions, stockRole } = request.data || {};

    // ── Validate ──────────────────────────────────────────────────────────
    if (typeof username !== "string" || !/^[a-z0-9_]{1,30}$/.test(username)) {
      throw new HttpsError("invalid-argument", "Username must be 1-30 chars, lowercase letters/digits/underscore only.");
    }
    if (typeof displayName !== "string" || displayName.trim().length < 1 || displayName.length > 50) {
      throw new HttpsError("invalid-argument", "Display name must be 1-50 chars.");
    }
    if (typeof pin !== "string" || !/^\d{4}$/.test(pin)) {
      throw new HttpsError("invalid-argument", "PIN must be exactly 4 digits.");
    }
    if (!VALID_ROLES.includes(role)) {
      throw new HttpsError("invalid-argument", `Role must be one of: ${VALID_ROLES.join(", ")}.`);
    }
    if (!Array.isArray(permissions) || permissions.some((p) => typeof p !== "string" || !VALID_PERMISSIONS.includes(p))) {
      throw new HttpsError("invalid-argument", `Permissions must be an array of: ${VALID_PERMISSIONS.join(", ")}.`);
    }
    // stockRole is optional. If omitted, fall back to a sensible default for the
    // role so a Warehouse/Admin account can write stock immediately.
    const resolvedStockRole = (stockRole === undefined || stockRole === null)
      ? (DEFAULT_STOCK_ROLE[role] || "")
      : stockRole;
    if (typeof resolvedStockRole !== "string" || !VALID_STOCK_ROLES.includes(resolvedStockRole)) {
      throw new HttpsError("invalid-argument", `Stock role must be one of: ${VALID_STOCK_ROLES.filter(Boolean).join(", ")} (or empty).`);
    }
    const cleanDisplayName = displayName.trim();

    // ── Username collision check via Firebase Auth ───────────────────────
    const email = usernameToEmail(username);
    let collision = false;
    try {
      await admin.auth().getUserByEmail(email);
      collision = true;
    } catch (err) {
      if (err.code !== "auth/user-not-found") {
        console.error("createStaffUser: getUserByEmail unexpected error:", err);
        throw new HttpsError("internal", "Could not verify username availability.");
      }
    }
    if (collision) {
      throw new HttpsError("already-exists", `Username "${username}" is already taken.`);
    }

    // ── Create the Firebase Auth user. The getUserByEmail preflight above
    //    closes the common case, but it's racy: two concurrent creates with
    //    the same username can both pass the preflight, then one createUser
    //    fails with auth/email-already-exists. Preserve the already-exists
    //    contract here so the UI can render the right field-level error. ──
    let userRecord;
    try {
      userRecord = await admin.auth().createUser({
        email,
        password: toAuthPassword(pin),
        displayName: cleanDisplayName,
      });
    } catch (err) {
      if (err.code === "auth/email-already-exists") {
        throw new HttpsError("already-exists", `Username "${username}" is already taken.`);
      }
      console.error("createStaffUser: createUser failed:", err);
      throw new HttpsError("internal", "Could not create Firebase Auth user.");
    }

    // ── Write the /users/{uid} record. On failure, roll back the auth user
    //    so we never leave an orphan account that can sign in but has no
    //    permissions record. ──────────────────────────────────────────────
    try {
      await admin.database().ref(`users/${userRecord.uid}`).set({
        username,
        displayName: cleanDisplayName,
        role,
        permissions,
        // The rules-readable mirror, written in the SAME set() as the array it
        // mirrors. Without it a brand-new account granted shopify_publish would
        // see the card (the client reads the array) and then be refused by RTDB
        // on its first write (the rule reads the map) — the worst kind of
        // permission bug, because it looks granted.
        permFlags: permFlagsFor(permissions),
        createdAt: admin.database.ServerValue.TIMESTAMP,
      });
    } catch (err) {
      console.error("createStaffUser: /users write failed — rolling back auth user:", err);
      try { await admin.auth().deleteUser(userRecord.uid); }
      catch (rollbackErr) { console.error("createStaffUser: rollback also failed:", rollbackErr); }
      throw new HttpsError("internal", "Could not persist user record.");
    }

    return { uid: userRecord.uid, username, displayName: cleanDisplayName };
  }
);

exports.deleteStaffUser = onCall(
  { region: "europe-west1" },
  async (request) => {
    assertAdmin(request);

    const { uid } = request.data || {};
    if (typeof uid !== "string" || !uid) {
      throw new HttpsError("invalid-argument", "uid is required.");
    }

    // ── Self-deletion guard. The super-admin uses a Google account with a
    //    super-admin address (Junid or Jafer); if anyone ever tampers with /users to include
    //    that email, this stops a UI mis-click from locking the org out. ──
    let target;
    try {
      target = await admin.auth().getUser(uid);
    } catch (err) {
      if (err.code === "auth/user-not-found") {
        throw new HttpsError("not-found", "User not found.");
      }
      console.error("deleteStaffUser: getUser failed:", err);
      throw new HttpsError("internal", "Could not look up user.");
    }
    if (isSuperAdmin(target.email)) {
      throw new HttpsError("failed-precondition", "Cannot delete the super-admin account.");
    }

    // ── /users record first, auth user second. If auth-delete fails after
    //    the RTDB delete, the user can no longer access role-gated views
    //    (no /users record → no permissions). ──────────────────────────
    try {
      await admin.database().ref(`users/${uid}`).remove();
    } catch (err) {
      console.error("deleteStaffUser: /users remove failed:", err);
      throw new HttpsError("internal", "Could not remove user record.");
    }
    try {
      await admin.auth().deleteUser(uid);
    } catch (err) {
      console.error("deleteStaffUser: deleteUser failed (but /users already removed):", err);
      throw new HttpsError("internal", "Could not delete Firebase Auth user. The /users record was already removed; manual cleanup may be required.");
    }

    return { success: true };
  }
);

exports.updateStaffPassword = onCall(
  { region: "europe-west1" },
  async (request) => {
    assertAdmin(request);

    const { uid, pin } = request.data || {};
    if (typeof uid !== "string" || !uid) {
      throw new HttpsError("invalid-argument", "uid is required.");
    }
    if (typeof pin !== "string" || !/^\d{4}$/.test(pin)) {
      throw new HttpsError("invalid-argument", "PIN must be exactly 4 digits.");
    }

    try {
      await admin.auth().updateUser(uid, { password: toAuthPassword(pin) });
    } catch (err) {
      if (err.code === "auth/user-not-found") {
        throw new HttpsError("not-found", "User not found.");
      }
      console.error("updateStaffPassword: updateUser failed:", err);
      throw new HttpsError("internal", "Could not update PIN.");
    }

    return { success: true };
  }
);

// ─── AUTOMATED REFILL ENGINE ──────────────────────────────────────────────────
// 15-min health scan: targets vs stock vs open intents → refill requests /
// R### orders / exception dashboard. Logic in lib/refill-engine.cjs (pure,
// node-tested); I/O wrapper in refill-scan.cjs. Deploy scoped:
//   firebase deploy --only functions:refillHealthScan
exports.refillHealthScan = require("./refill-scan.cjs").refillHealthScan;

// ── UNVERIFIED UNITS CLEAR ON A REAL CONFIRMATION (Junid, 5 Dec 2026) ─────────
// Reversed reject write-offs are kept off the website as unverified
// (/online_unverified, lib/unverified-stock.cjs). A person's till sale,
// transfer out or count adjustment of that size at that location clears the
// mark; nothing a system writes does. One point read per movement that could
// clear (most movements return before any read).
//   firebase deploy --only functions:unverifiedStockConfirm
exports.unverifiedStockConfirm = onValueCreated(
  {
    ref:            "/stock_movements/{mvId}",
    instance:       "marathon-club-default-rtdb",
    region:         "europe-west1",
    memory:         "256MiB",
    timeoutSeconds: 60,
    retry:          true,
  },
  async (event) => {
    const { clearOnMovement } = require("./lib/unverified-stock.cjs");
    await clearOnMovement(
      { db: admin.database(), increment: (n) => admin.database.ServerValue.increment(n), log: (l) => console.log(l) },
      { mvId: event.params.mvId, movement: event.data.val() },
    );
  }
);

// ─── "WRITTEN OFF AFTER REFUSAL" — DAILY DIGEST TO JUNID ─────────────────────
// Once a day, after the last refill scan (19:00), everything the scan wrote
// off since the previous digest goes to Junid in one message. Channels are the
// only extension point (lib/writeoff-digest.cjs): email today, through the
// existing alarm route (log marker → Cloud Monitoring → email; install with
// scripts/refill/install-writeoff-digest-alarm.mjs). A WhatsApp channel is one
// more entry in this list — the engine and the scan never change. Deploy scoped:
//   firebase deploy --only functions:refusalWriteoffDigest
// "Sent" used to mean only "the marker was logged" (23 Sep: logged, never
// arrived). Every run now asks Google whether the alert — the email — actually
// left, and records the verdict where the card reads it (lib/writeoff-digest.cjs
// confirmDelivery). A run that throws is recorded too.
exports.refusalWriteoffDigest = onSchedule(
  { schedule: "40 19 * * *", timeZone: "Africa/Johannesburg", region: "europe-west1", memory: "256MiB", timeoutSeconds: 540 },
  async () => {
    const digest = require("./lib/writeoff-digest.cjs");
    // JUNID'S QUIET RULE (26 Nov 2026): a daily report — archived for the
    // Health card, emailed by NO route (not the mini's outbox, not the
    // Monitoring alert, whose policy is disabled). The emailing run was
    // runDigestAndConfirm with channels [emailViaMiniOutbox, emailViaAlertLog].
    await digest.runDigestHeld({ db: admin.database(), nowMs: Date.now() });
  }
);

// ─── STRANDED-TRANSIT SWEEP ──────────────────────────────────────────────────
// Hourly: every unit parked in stock/in_transit by the central→hub hold lane
// lands at its destination on its own once its window is past (or holding is
// off), and anything that cannot be credited is reported — never a unit that
// waits forever for a tap (FULFIL-CREDIT-GAP.md). Not the refill engine: a
// separate function with one job. Deploy scoped:
//   firebase deploy --only functions:strandedTransitSweep
exports.strandedTransitSweep = require("./strandedTransitSweep.cjs").strandedTransitSweep;

// ─── STORE ORDER → STAFF PUSH NOTIFICATION ───────────────────────────────────
// Tells the people who pick and dispatch that a shop has placed an order, on a
// phone that is locked with the app closed.
//
// ONE trigger covers EVERY creation path because they converge on one write:
// the store app's checkout (AssistantView.placeOrders), the store app's refill
// cart (placeRefillRequests), and the refill engine's own store legs
// (refill-scan.cjs) all end at /orders/{id}. Hooking the node rather than any
// producer means none can be missed, and a future producer is covered on the
// day it ships. The POS never creates an order — it only marks one collected
// (marathon-pos-app/src/sale/markOrderCollected.js), so it needs no coverage
// here and gets none.
//
// ── WHY createdAt AND NOT THE ORDER NODE ────────────────────────────────────
// onValueCreated fires on null → value only, and an order id is NOT unique:
// both counters reset daily and cycle 001–999 while the nodes persist (2,942
// live nodes on 2026-09-06, 2,377 of them R-keys back to July; R040-1 had been
// rewritten over an August record that morning). Most new orders are therefore
// a set() over an EXISTING node, which onValueCreated does not see at all —
// silently, with no error and nobody told. A createdAt write whose value
// changes is exactly "a new order has taken this id" under both cases, and the
// ordinary lifecycle (status, readyAt, dispatch, collection) never touches it,
// so the invocation count stays near one per order placed.
//
// The record is RE-READ rather than taken from the event payload — the house
// rule for RTDB triggers here — and the re-read record's createdAt is checked
// against the one the event fired on, so a node already replaced by the NEXT
// order at that recycled id is left to its own event.
//
// ── retry: false, ON PURPOSE ────────────────────────────────────────────────
// The engine sweep can create hundreds of orders in one run. A retry storm
// across that many invocations, each of which may hold a flush window open, is
// a real cost and a real risk to the function's concurrency budget — while the
// thing being protected is a convenience notification, not a customer message
// and not a stock movement. The core is idempotent regardless (the window's
// `seen` map survives the window closing), so redelivery is handled where it is
// cheap rather than by re-driving the whole trigger.
//
// timeoutSeconds must exceed MAX_FLUSH_WAIT_MS (240s) plus the send. The
// claimer waits for the burst to go QUIET rather than for a fixed delay, and
// the engine's apply loop is time-boxed at 200s, so the ceiling has to clear
// that or a large sweep would arrive as several notifications instead of one.
// 300 leaves a minute for a slow multicast to a few dozen devices without the
// claimer being killed mid-flush.
//
// Only the ONE claiming invocation per burst waits; every other order for that
// store transacts and exits in milliseconds. And the wait ends when the burst
// does — a single order placed by hand costs one tick (12s), not the ceiling.
//
// ── THE KNOWN GAPS, STATED PLAINLY ──────────────────────────────────────────
// Each of these is accepted, not overlooked. Every one costs at most a late or
// a duplicate NOTIFICATION; none of them loses an order, which is on the queue
// and on screen regardless.
//
// 1. Recovery from a killed claimer is REACTIVE: an abandoned window's count is
//    carried forward by the NEXT order at that store, and a failed send
//    restores its count for the same next order to flush. Both need a next
//    order to exist. If a claimer dies on the last cart of the day at a quiet
//    store and nothing else is placed there, that burst is never announced.
//    Closing it completely means a scheduled sweep over the destination stores,
//    which is a SECOND function; this feature was scoped to one.
//
// 2. A REDELIVERY is recognised as a replay and returns before the
//    carry-forward runs, so a redelivered last-order-of-the-day cannot revive
//    an abandoned window either. Same shape as (1), same cost.
//
// 3. A redelivery arriving after REPLAY_TTL_MS (30 min), or after the id has
//    been evicted from the capped `seen` map by a burst larger than MAX_SEEN,
//    is no longer recognised. At worst that is one extra "1 new order"; it
//    cannot duplicate a burst.
//
// 4. An order that has already advanced past "incoming" by the time the
//    re-read happens is skipped. That is deliberate — somebody has already
//    picked it — but it does mean a very fast fulfil suppresses the alert.
//
// 5. A transient failure of the re-read itself drops that one order's
//    contribution (retry:false, and no window was claimed yet to restore).
//    It logs PUSH_ALARM so the loss is visible rather than merely survivable.
//
// Every guard, the burst window, the replay memory and the dead-token pruning
// live in lib/order-push.cjs (node-tested, mutation-proven).
//   firebase deploy --only functions:orderPlacedPush
exports.orderPlacedPush = onValueWritten(
  {
    ref:            "/orders/{orderId}/createdAt",
    instance:       "marathon-club-default-rtdb",
    region:         "europe-west1",
    memory:         "256MiB",
    timeoutSeconds: 300,
    retry:          false,
  },
  async (event) => {
    // A DELETE (the shadow sweep clearing stale artifacts, a manual tidy) is
    // not an order arriving.
    const after = event.data && event.data.after;
    if (!after || !after.exists()) return;
    const orderId = event.params.orderId;
    const db = admin.database();
    // RE-READ. Never the event payload: delivery is at-least-once and can be
    // minutes late, and this path's ids are recycled — the truth about what
    // order lives at this key right now is only in the database.
    //
    // WRAPPED, because this read happens BEFORE any window is claimed. Every
    // later failure self-heals — a failed send puts its count back for the next
    // order to flush — but a throw here leaves nothing behind at all: with
    // retry:false the invocation is dropped and this order's contribution to
    // the count simply vanishes, silently. The alarm marker is the same one the
    // send path uses, so one Monitoring rule sees both.
    let record = null;
    try {
      record = (await db.ref(`orders/${orderId}`).get()).val();
    } catch (err) {
      console.error(`PUSH_ALARM orderPlacedPush could not re-read orders/${orderId}:`, err && err.message);
      return;
    }
    const res = await notifyOrderPlaced({
      db,
      messaging: admin.messaging(),
      orderId,
      record,
      createdAt: after.val(),
      // Google's clock, not a device's — the whole reason serverNowMs() exists
      // on the client is to avoid trusting a till's clock, and here there is no
      // till in the loop at all.
      nowMs:     Date.now(),
      sleep:     (ms) => new Promise((r) => setTimeout(r, ms)),
      // Hub names, which hubs a link may open and each hub's section come from
      // the network registry — one small cached node, the built-in registry if
      // it cannot be read.
      registry:  await require("./lib/network-load.cjs").loadNetwork(db),
    });
    if (res.sent) {
      console.log(
        `orderPlacedPush: ${res.hub} ${res.count} order(s) -> ${res.delivered}/${res.tokens} devices`
        + (res.pruned ? `, pruned ${res.pruned} dead token(s)` : ""),
      );
    }
    // Visibility only (S114): which token failed and why, and why nothing was sent.
    for (const f of res.failures || []) {
      console.warn(`orderPlacedPush token-fail: ${JSON.stringify({
        hub: res.hub, uid: String(f.uid || "").slice(0, 6), tokenId: String(f.tokenId || "").startsWith("t_") ? "t_" : String(f.tokenId || "").slice(0, 8), // a t_ id is built from the token itself
        device: f.device, code: f.code, message: f.message, pruned: f.pruned,
      })}`);
    }
    if (!res.sent && ["no_recipients", "all_muted", "other_section", "no_tokens", "send_failed"].includes(res.skipped)) {
      const line = `orderPlacedPush skipped: ${JSON.stringify({
        orderId, hub: res.hub, count: res.count, skipped: res.skipped, error: res.error,
      })}`;
      if (res.skipped === "no_tokens" || res.skipped === "no_recipients") console.error(`PUSH_ALARM ${line}`);
      else console.log(line);
    }
  }
);

// ─── DISPLAY CHECKS — onClothingSale (PR 2: dormant trigger, writes only) ─────
// Clothing `sold` movements at enabled stores become display checks in the
// displayChecks* namespaces. Pure logic in displayChecks/lib.cjs (node-tested);
// trigger I/O in displayChecks/onClothingSale.js. Sale source proven in
// docs/display-checks-sale-source.md. Deploy scoped:
//   firebase deploy --only functions:onClothingSale
exports.onClothingSale = require("./displayChecks/onClothingSale.js").onClothingSale;
// A sale at a store whose shelf does not deduct yet (Concrete, Pine) writes no
// movement for an untrusted line — this puts those lines on the display check
// from the sale itself (displayChecks/onDisplaySale.js, owner 8 Oct 2026).
//   firebase deploy --only functions:onDisplaySale
exports.onDisplaySale = require("./displayChecks/onDisplaySale.js").onDisplaySale;

// ─── closeDisplayRowOnSale — the display record closes itself at the till ─────
// Gen-2 RTDB onCreate on /stock_movements/{movementId}, the SAME node
// onClothingSale watches. A `sold` movement at Marathon PE or Trophy closes the
// open display row for that product at that store, matched on the row's own
// CAPTURED SIZE. A sale out of a HUB cell (which is how sneakers sell) closes
// one only when the evidence leaves no alternative — see the module header.
// A shop→hub transfer is deliberately NOT treated as a display return: a
// display stays booked at its hub, so it is not in the shop's cell and a
// transfer out of a shop can never be the display pair.
// Idempotent (a lease under /settings/displayRows_meta, plus the
// structural guarantee that only OPEN rows are ever closed), and it needs no
// change to marathon-pos-app — the till already writes the movement.
// See functions/displayRows/closeDisplayRowOnSale.js for the whole contract.
// DEPLOY (scoped): firebase deploy --only functions:closeDisplayRowOnSale
exports.closeDisplayRowOnSale = require("./displayRows/closeDisplayRowOnSale.js").closeDisplayRowOnSale;

// ─── DISPLAY CHECKS — wakeHeldChecks (scheduled hold→wake sweep, no UI) ────────
// Every 5 min (Africa/Johannesburg), walks the active index
// /displayChecks_active/{store} and moves held checks through stock_seen → grace
// → open IN PLACE (never-null model: a check never changes address, so no
// relocation race), and reaps completed tombstones from a prior SA day. Pure
// decision in displayChecks/lib.cjs; sweep IO in displayChecks/wakeHeldChecks.js.
//   firebase deploy --only functions:wakeHeldChecks
exports.wakeHeldChecks = require("./displayChecks/wakeHeldChecks.js").wakeHeldChecks;

// ─── DISPLAY CHECKS — completeDisplayCheck (PR 7: staff completion, write path) ─
// Callable: a signed-in staff member closes an OPEN check with "confirmed" or
// "no_stock". Server-authoritative write-once + no-stock soft-block; completion
// COPIES to the day node and flips the active record to a `completed` tombstone
// IN PLACE — never deletes (the invariant the cold-cache close depends on). Pure
// decision in displayChecks/lib.cjs; IO in displayChecks/completeCheck.js.
//   firebase deploy --only functions:completeDisplayCheck
exports.completeDisplayCheck = require("./displayChecks/completeCheck.js").completeDisplayCheck;

// ─── DISPLAY CHECKS — getDisplayChecksFeed (read only: any staff, any store) ──
// The feed + the per-store switches for staff the database rules do not let
// read another store's nodes. IO + pure diffing in displayChecks/readFeed.js.
//   firebase deploy --only functions:getDisplayChecksFeed
exports.getDisplayChecksFeed = require("./displayChecks/readFeed.js").getDisplayChecksFeed;

// ─── SHELF CHECKS + CENTRAL'S WEBSITE STRIP (Junid, 24 Nov 2026) ──────────────
// Each shop and hub works a short daily list of its riskiest shelves (Found /
// Not found / the real number, never typed); Central's website-orders strip is
// listed for the Source screen. Rules in webShelf/lib.cjs, IO in webShelf/index.js.
//   firebase deploy --only functions:webShelfList,functions:webShelfAnswer,functions:webShelfProgress
exports.webShelfList = require("./webShelf/index.js").webShelfList;
exports.webShelfAnswer = require("./webShelf/index.js").webShelfAnswer;
exports.webShelfProgress = require("./webShelf/index.js").webShelfProgress;
// Every ten minutes: stock on the way (a refill credited but not landed is never counted as missing) and, from
// commit 3, the rejections that are not website orders (Junid, 24 Nov 2026 evening).
//   firebase deploy --only functions:shelfChecksTick
exports.shelfChecksTick = require("./webShelf/tick.js").shelfChecksTick;

// ─── ALL-STORE ACCESS — logStoreSwitch (audit of every active-shop switch) ─────
// Junid, 20 Nov 2026. Append-only /store_switch_log/{saDate}/{pushId}; the
// client never writes that path. IO + pure shaping in storeSwitch/logStoreSwitch.js.
//   firebase deploy --only functions:logStoreSwitch
exports.logStoreSwitch = require("./storeSwitch/logStoreSwitch.js").logStoreSwitch;

// ─── STYLE CODE — resolveStyleCode (sneaker intake identity lookup) ───────────
// Sneakers arrive without boxes, so there is no box barcode. The manufacturer
// style code on the inside-tongue label is the canonical identity key instead.
// This callable turns a code into a product identity behind ONE signature and a
// three-tier provider chain — /sneaker_models cache, the KicksDB catalog API,
// and a reserved web-search stub — so a tier can be swapped without touching a
// caller. Pure normalisation in lib/style-code.cjs, providers in
// lib/style-code-providers.cjs (both node-tested); IO in
// styleCode/resolveStyleCode.js.
//
// SECRET: KICKSDB_API_KEY. The key is read inside the function and NEVER ships
// to the client — the browser only ever calls this callable.
//   firebase functions:secrets:set KICKSDB_API_KEY
//   firebase deploy --only functions:resolveStyleCode
exports.resolveStyleCode = require("./styleCode/resolveStyleCode.js").resolveStyleCode;

// ─── STYLE CODE — readStyleCodeLabel (the four-tier label funnel) ─────────────
// Photo of an inside-tongue label → a validated style code. A FUNNEL, not one
// model call: Cloud Vision DOCUMENT_TEXT_DETECTION + regex first (cheap,
// deterministic), escalating to Gemini 3.6 Flash with structured JSON ONLY on
// the residual — zero or ambiguous candidates. Confusable-character retry is
// tier 3 and lives in resolveStyleCode (lookup only, no second vision call);
// manual entry is tier 4 and is never removed.
//
// Results cache on a hash of the IMAGE BYTES so a retake never re-bills, and the
// cache row holds the extracted CODES ONLY — never the Vision payload, which is
// tens of KB of bounding boxes per photo.
//
// REQUIRES: vision.googleapis.com enabled on the project. SECRET: GEMINI_API_KEY.
//   firebase deploy --only functions:readStyleCodeLabel
exports.readStyleCodeLabel = require("./styleCode/readStyleCodeLabel.js").readStyleCodeLabel;

// ─── STYLE CODE — reapStyleCodeOcrCache (the 90-day TTL's other half) ────────
// readStyleCodeLabel expires cache rows lazily (never serves a stale one), but a
// photo taken once and never retaken is never re-read, so its row would live
// forever. This bounded, cursored daily sweep is what actually removes them —
// bounded because "read the whole node once a day" is the same bandwidth
// mistake in a different costume.
//   firebase deploy --only functions:reapStyleCodeOcrCache
exports.reapStyleCodeOcrCache = require("./styleCode/reapOcrCache.js").reapStyleCodeOcrCache;

// ─── STYLE CODE — processStyleCodeCapture (the capture queue worker) ──────────
// Fires on a new /style_code_captures/{captureId}. The displayChecks subtree is
// READ-ONLY to the client (it has .read rules and no .write rule anywhere), so
// the display-check UI cannot write its capture there — it enqueues here
// instead, the same shape as pos/storeCreditQueue, and this trigger decides.
//
// THE GUARANTEE: capturing a code on an EXISTING product writes the CODE, the
// label photo and the resolved data into PENDING fields. It NEVER overwrites the
// live name, image or category. The pure decision is in
// lib/style-code-capture.cjs, where a test asserts the forbidden fields cannot
// appear in the product patch. One vision comparison of the catalogue image
// against the product's own image auto-confirms on agreement and queues for
// admin review on disagreement — BOTH outcomes logged, because a silent
// auto-confirm is indistinguishable from a function that stopped running.
//
// SECRET: GEMINI_API_KEY (the image comparison).
//   firebase deploy --only functions:processStyleCodeCapture
exports.processStyleCodeCapture = require("./styleCode/processCapture.js").processStyleCodeCapture;

// ─── PRODUCT MERGE — mergeProducts (two records, one shoe) ────────────────────
// Admin-only callable that joins a duplicated product into its survivor: cells
// transfer at their own locations (summed on collision, per-location totals
// conserved), the loser becomes a hidden redirect (`mergedInto`), its barcodes
// and style-code claims repoint to the survivor, the matching
// /duplicate_candidates row closes, and the full before-state is recorded at
// /product_merges/{mergeId}. One atomic multi-path update; NO location refuses a
// merge (the Pine/hub3 refusal was removed 2026-08-22), but a concurrent write
// to either party's cells does. All logic in lib/product-merge.cjs (node-tested); auth + IO in
// productMerge/mergeProducts.js.
//   firebase deploy --only functions:mergeProducts
exports.mergeProducts = require("./productMerge/mergeProducts.js").mergeProducts;

// ─── DUPLICATES — duplicatesResolve (decide one group on the Duplicates card) ─
// [S127-DUPLICATES] Same access as mergeProducts. Dismisses / excludes / closes a
// group of /config/duplicates/ready; the dismissed pairs are never suggested
// again. Pure plan in lib/duplicates-resolve.cjs. Never touches /products or /stock.
//   firebase deploy --only functions:duplicatesResolve
exports.duplicatesResolve = require("./duplicates/duplicatesResolve.js").duplicatesResolve;

// ─── LABEL ALIASES — labelAlias (fuzzy label identity: match / add) ──────────
// A label reading is an ALIAS, not a key: identity is assigned once at
// registration and every later scan is a fuzzy token-overlap LOOKUP with a
// three-band outcome (silent / ask-the-human / never-registered). The ONLY
// reader/writer of /label_aliases (Admin SDK — no client rules). Pure logic in
// lib/label-alias.cjs (node-tested); auth + IO in labelAlias/labelAlias.js.
//   firebase deploy --only functions:labelAlias
exports.labelAlias = require("./labelAlias/labelAlias.js").labelAlias;

// ─── PRODUCT IDENTITY — productIdentity (every code and alias, in one map) ────
// READ-ONLY. Folds /label_aliases and /style_code_index into
// { productId: { c: [codes], a: [[tokens]] } } so a browser can answer two
// questions it previously could not: "is this product REGISTERED?" (the
// Leftovers rule — a registered product is never a leftover) and "what codes
// does it answer to?" (the code line the count, register, detail and leftovers
// screens now show). Pure fold in lib/label-identity.cjs; auth + IO in
// productIdentity/productIdentity.js.
//   firebase deploy --only functions:productIdentity
exports.productIdentity = require("./productIdentity/productIdentity.js").productIdentity;

// ─── STYLE CODE SIBLINGS — styleCodeSibling (the collision question, answered) ─
// One printed style code can legitimately own SEVERAL colourway products — the
// standard Nike tongue label carries no colourway text, so the label cannot
// tell black from white (owner evidence 2026-08-07, HF5509-002). When a
// registration collides with an existing claim, the UI asks "same shoe, or a
// different colourway?" and THIS callable records the answer: same-shoe routes
// to the existing merge flow via /duplicate_candidates; different-colourway
// registers a SIBLING under /style_code_index/{code}/siblings (Admin SDK only —
// the client claim rule never permits that child, by design). Velocity and
// repeat answers are logged to /style_code_sibling_events, never acted on.
// Pure logic in lib/style-code-siblings.cjs (node-tested).
//   firebase deploy --only functions:styleCodeSibling
exports.styleCodeSibling = require("./styleCode/styleCodeSibling.js").styleCodeSibling;

// ── storefrontSearch — the PUBLIC, read-only storefront search endpoint ──────
// Shopify's own search cannot find these products: every brand, sub-label and
// silhouette term is stripped before a product is pushed, so the words a
// shopper types are exactly the words the Shopify catalogue does not contain.
// This matches on the app's TRUE data (an index at /search_index, built by
// scripts/shopify/build-search-index.mjs) and answers with Shopify handles.
// The brand is used to FIND a product and never travels back out — the response
// is an allow-list, and the query is not echoed.
// DEPLOY SCOPED, BY NAME:  firebase deploy --only functions:storefrontSearch
exports.storefrontSearch = require("./storefrontSearch/storefrontSearch.js").storefrontSearch;

// ── cleanProductPhoto — REMOVED (2026-08-20) ────────────────────────────────
// The per-photo "clean background" action is gone, and the callable with it.
// It was not broken: the truthfulness gate in the browser compared the product
// region pixel-for-pixel and discarded any result where the model had redrawn
// the item. The trouble was that on real shop photographs — a shoe on a rack
// against a painted backdrop — replacing that much of the frame IS a re-render,
// and a re-render never survives a pixel comparison. Measured on 2026-08-19:
// seven generations, one deliberately tampered (correctly discarded) and six
// honest ones (all discarded). The action was safe and it produced nothing.
//
// What replaced it is the AI Studio regenerator, already in this file as
// generateProductPhotos, now reachable from the Shopify product page with a
// `sourceUrl` naming the publishing photo to re-shoot. Its guard is not a pixel
// gate — a house-style re-shoot changes the whole scene by design — it is an
// explicit human accept against a side-by-side, which is how AI Studio has
// always worked.
//
// THE DEPLOYED FUNCTION MUST STILL BE DELETED. Removing the export stops it
// being redeployed; it does NOT remove the running instance, which still holds
// the GEMINI_API_KEY secret binding and is still callable by any admin:
//   firebase functions:delete cleanProductPhoto --region europe-west1

// ─── CARD RECON — cardBatchCapture (the FNB batch slip becomes evidence) ─────
// Managers photograph the card terminal's own Batch Report; the callable OCRs
// it (Gemini 3.6 Flash structured JSON — the readStyleCodeLabel tier-2
// plumbing, same GEMINI_API_KEY secret), refuses unsound reads (unmapped TID,
// duplicate batch, low confidence, line-count shortfall, TSN gaps), computes
// expected card takings for the till over the slip's OWN Opened→Closed window
// from /pos/paymentEvents tender legs (Admin SDK — the browser never reads POS
// money), and writes slip + expected + variance APPEND-ONLY at
// /card_batches (top-level, owner-only read). Nobody types the card total
// anywhere, bar Junid on a half-printed slip (readDeclaredTotal). Gated by the
// dedicated card_recon permission flag, not stockRole. Cost logged to
// /aiAssistant/usage. Model + docs: functions/lib/card-recon.cjs,
// lib/card-expected.cjs, docs/CARD-RECON.md.
//   firebase deploy --only functions:cardBatchCapture
exports.cardBatchCapture = require("./cardRecon/cardRecon.js").cardBatchCapture;
// The manager's slip is RECEIVED by the callable and READ here, in the
// background, with retries (Junid, 7 Oct 2026) — see handleReceive/processReadJob.
//   firebase deploy --only functions:cardBatchReadJob,functions:cardBatchReadRetry
exports.cardBatchReadJob = require("./cardRecon/cardRecon.js").cardBatchReadJob;
exports.cardBatchReadRetry = require("./cardRecon/cardRecon.js").cardBatchReadRetry;
// Junid types a till's batch figures by hand, from the POS report — any till,
// any day; owner-only; an ordinary record marked capturedVia "manual".
//   firebase deploy --only functions:cardBatchManualEntry
exports.cardBatchManualEntry = require("./cardRecon/cardBatchManual.js").cardBatchManualEntry;

// ─── CARD RECON — cardTerminalAdmin (the terminal settings sheet) ────────────
// Owner-only add / edit / retire / reinstate / replace of /config/cardTerminals,
// through the Admin SDK — the Card machines screen's settings sheet is its only
// caller. Decisions in lib/card-terminal-admin.cjs.
//   firebase deploy --only functions:cardTerminalAdmin
exports.cardTerminalAdmin = require("./cardRecon/cardTerminalAdmin.js").cardTerminalAdmin;

// ─── DEVICE ENROLMENT — enrolDevice (a phone types its 4-digit code) ─────────
// A login marked /users/{uid}/deviceCodeRequired needs a code per device. This
// checks the code (rate-limited per device, per network and per login), records
// the device against the person, and returns a custom token for the SAME uid
// that carries the device's own identity for the database rules to check.
// Decisions in lib/device-enrolment.cjs.
//   firebase deploy --only functions:enrolDevice
exports.enrolDevice = require("./deviceEnrolment/deviceEnrolment.js").enrolDevice;

// ─── DEVICE ENROLMENT — deviceEnrolmentAdmin (the Device codes screen) ───────
// Junid, or an enrolled device whose person may make codes (MC): list people
// and devices, make a code (shown once), revoke a device, revoke a person.
//   firebase deploy --only functions:deviceEnrolmentAdmin
exports.deviceEnrolmentAdmin = require("./deviceEnrolment/deviceEnrolment.js").deviceEnrolmentAdmin;

// ─── DEVICE ENROLMENT — deviceEnrolmentEmail (Junid's email) ─────────────────
// Every 5 min: new enrolments, codes reaching their limit, a full code typed
// again and lockouts, as ONE DEVICE_ENROLMENT_ALERT line → Cloud Monitoring
// log-match policy → email (scripts/device-enrolment/install-enrolment-alarm.mjs).
//   firebase deploy --only functions:deviceEnrolmentEmail
exports.deviceEnrolmentEmail = require("./deviceEnrolment/deviceEnrolment.js").deviceEnrolmentEmail;

// ─── PRODUCT TYPE — setProductType (the edit page's Sneaker / Clothing toggle)
// Manager-only (Junid, or MC's enrolled code-making device) once a product has
// stock or sales; refuses a switch to Clothing that would strand Hub 1 units;
// logs every change on the product under typeLog. lib/product-type.cjs.
//   firebase deploy --only functions:setProductType
exports.setProductType = require("./productType/setProductType.js").setProductType;

// ─── PRODUCT NAME — setProductName (the edit page's Name: Edit → Save) ───────
// Same rule and logging as setProductType; see functions/productType/setProductName.js.
//   firebase deploy --only functions:setProductName
exports.setProductName = require("./productType/setProductName.js").setProductName;

// ─── ADD PRODUCT, FINISHED ON THE SERVER — createProduct ─────────────────────
// The phone sends one small payload and is free at once; this reserves the
// SKU and barcodes, builds the record with the form's own builder, and writes
// the product, its barcodes and its opening stock in one atomic update.
// Idempotent on the phone's key. See functions/createProduct/createProduct.js.
//   firebase deploy --only functions:createProduct
exports.createProduct = require("./createProduct/createProduct.js").createProduct;

// ─── AFTER AN INSTANT SAVE (S25-FASTSAVE, Junid 5 Dec 2026) ──────────────────
// productThumbReady: the till thumbnail made in the cloud when a product has
// none (iPhones cannot make one). productSaveIssues: the Add Product screen's
// "needs a person" list. Deploy BY NAME:
//   firebase deploy --only functions:productThumbReady,functions:productSaveIssues
{
  const ps = require("./productSave/productSave.js");
  exports.productThumbReady = ps.productThumbReady;
  exports.productSaveIssues = ps.productSaveIssues;
}

// ─── SHOPIFY PUBLISHING — mediaHashClaim (the wrong-photo guard) ─────────────
// Every new publishing photo/video is hashed on the phone and claimed here
// before upload; an exact file already on a DIFFERENT product is refused and
// that product named. Index: /shopify_sync/_mediaHash/{sha256}. lib/media-hash.cjs.
//   firebase deploy --only functions:mediaHashClaim
exports.mediaHashClaim = require("./mediaHash/mediaHashClaim.js").mediaHashClaim;

// ─── CARD RECON — syncCardReconClaim (the permission becomes a token claim) ──
// Slip photos under Storage cardRecon/** carry masked PANs, auth codes and RRNs
// for every transaction in a batch. Storage rules cannot read RTDB, so the
// card_recon permission is mirrored into a Firebase Auth custom claim and
// storage.rules reads that. Hung off the permFlags LEAF so every grant path —
// UserManagement, createStaffUser, a script — mirrors by construction, and
// retried because a dropped REVOKE is the failure that matters.
//   firebase deploy --only functions:syncCardReconClaim
exports.syncCardReconClaim = require("./cardRecon/cardReconClaim.js").syncCardReconClaim;

// ─── CARD RECON — cardReconHealthScan (the poller's dead-man switch) ─────────
// On 2026-08-31 the Mac mini's launchd silently stopped firing the mailbox
// poller at 01:16 — no error, no reboot — and payments sat unread for nine
// hours because the only witness was a heartbeat panel the owner has to open.
// This scan is the poller's voice when the poller has none: it runs on
// Google's scheduler (never on the mini — an alarm must not run on the
// machinery it watches), reads the heartbeat the poller writes every tick at
// /card_batch_poll_status, and when it has been silent for 15+ minutes prints
// the CARD_RECON_ALARM marker that Cloud Monitoring turns into an email
// (scripts/cardrecon/install-cardrecon-alarm.mjs — the same machinery as the
// social engine's silence alarm). One email per outage, a reminder every six
// hours while it lasts, and the decision itself is pure and tested
// (lib/poller-health.cjs, test/poller-health.test.cjs).
//
// THE MARKER IS LOAD-BEARING: renaming the string in pollerAlarmLine without
// re-running the installer disconnects the alarm while every green check
// stays green. The installer's --verify pins the two together.
//   firebase deploy --only functions:cardReconHealthScan
const { assessPollerHealth } = require("./lib/poller-health.cjs");
const tillSilence = require("./lib/till-silence.cjs");

function pollerAlarmLine(verdict) {
  const silence = verdict.staleMinutes === null
    ? "has NEVER written a heartbeat"
    : `has not ticked for ${verdict.staleMinutes} minutes`;
  return `CARD_RECON_ALARM The card recon mailbox poller ${silence}. `
    + `Card slips AND EFT payment notifications are NOT being read. `
    + `Check the Mac mini: is it on and on the network? Then: `
    + `launchctl kickstart -k gui/$(id -u)/com.marathon.cardreconpoll — `
    + `and read ~/marathon-store-app/logs/card-recon-poll.log.`;
}

exports.cardReconHealthScan = onSchedule(
  { schedule: "*/10 * * * *", timeZone: "Africa/Johannesburg", region: "europe-west1", memory: "256MiB", timeoutSeconds: 60 },
  async () => {
    const db = admin.database();
    const [beatSnap, healthSnap, tillCheckSnap] = await Promise.all([
      db.ref("card_batch_poll_status/lastRunAt").once("value"),
      db.ref("card_batch_poll_health").once("value"),
      db.ref("card_till_silence/checkedAt").once("value"),
    ]);
    const health = healthSnap.val() || {};
    // THE MORNING TILL CHECK'S OWN DEAD-MAN SWITCH. cardTillSilenceScan runs
    // once a day; if its scheduler never fires it prints nothing, so it is
    // watched from here, every ten minutes, by the stamp it writes. The line
    // carries ITS marker (CARD_TILL_SILENT_ALARM) and goes out through its
    // policy, whose filter names this service too. At most once a day.
    const tillStale = tillSilence.staleCheckLine({
      nowMs: Date.now(), checkedAt: tillCheckSnap.val(), lastStaleAlarmAt: health.tillSilenceStaleAlarmAt,
    });
    if (tillStale) {
      console.error(tillStale);
      await db.ref("card_batch_poll_health/tillSilenceStaleAlarmAt").set(Date.now());
    }
    const verdict = assessPollerHealth({
      nowMs: Date.now(),
      lastRunAt: beatSnap.val(),
      lastAlarm: health.lastAlarm || null,
    });
    // Written on EVERY run, healthy or not — a watchdog that only writes when
    // it is unhappy is indistinguishable from a watchdog that has stopped.
    const update = { checkedAt: Date.now(), ok: verdict.ok, staleMinutes: verdict.staleMinutes };
    if (verdict.alarm) update.lastAlarm = { at: Date.now(), signature: verdict.signature };
    if (verdict.ok && health.lastAlarm) update.lastAlarm = null; // recovery: the next outage is new
    await db.ref("card_batch_poll_health").update(update);
    if (verdict.alarm) {
      console.error(pollerAlarmLine(verdict));
    } else if (verdict.recovered) {
      console.log(`cardReconHealthScan: the poller is back (heartbeat ${verdict.staleMinutes} min old) — the outage alerted on is over.`);
    } else {
      console.log(`cardReconHealthScan: ${verdict.ok ? "ok" : `stale ${verdict.staleMinutes} min (already alerted)`}`);
    }
  },
);

// ─── CARD RECON — cardReconWatchdog (Junid, 27 Nov 2026: "Till 2 must never break again") ─
// 19:00 SAST, every day, on Google's scheduler. For each active till that took
// POS card money today, ONE email to gunidmoh@gmail.com — ONLY when something
// is wrong — one line per till: no slip/report arrived; a slip arrived but no
// total was read and none was typed; or an upload/ingest error in the last
// 24 h (lib/card-recon-errors.cjs). Delivered by the Mac mini's mailbox poller
// as a notice of kind "watchdog" (scripts/cardrecon/email-poller.mjs). Never
// WhatsApp. Bounded reads only (lib/card-recon-watchdog.cjs). A run that fails
// writes its own error record, which tomorrow's run reports.
//   firebase deploy --only functions:cardReconWatchdog
exports.cardReconWatchdog = onSchedule(
  { schedule: "0 19 * * *", timeZone: "Africa/Johannesburg", region: "europe-west1", memory: "256MiB", timeoutSeconds: 120 },
  async () => {
    const db = admin.database();
    const nowMs = Date.now(); // the server's own clock
    const watchdog = require("./lib/card-recon-watchdog.cjs");
    const { NOTICES_PATH } = require("./lib/card-unread.cjs");
    const { recordCardReconError } = require("./lib/card-recon-errors.cjs");
    try {
      const verdict = watchdog.assessWatchdog({ nowMs, ...(await watchdog.readWatchdogInputs(db, { nowMs })) });
      const notice = watchdog.watchdogNotice(verdict, nowMs);
      if (notice) {
        // Once per day: a re-run never sends the day's email twice.
        await db.ref(`card_recon_watchdog_sent/${verdict.dayYmd}`).transaction((cur) => (cur ? undefined : nowMs)).then(async (t) => {
          if (t.committed) await db.ref(`${NOTICES_PATH}/watchdog~${verdict.dayYmd}`).set(notice);
        });
        console.warn(`CARD_RECON_WATCHDOG ${verdict.dayYmd}: ${verdict.lines.length} problem(s) — emailed: ${verdict.lines.join(" | ")}`);
      } else {
        console.log(`cardReconWatchdog ${verdict.dayYmd}: every till that took card money has its figure — no email.`);
      }
      await db.ref("card_recon_watchdog").set({ checkedAt: nowMs, dayYmd: verdict.dayYmd, problems: verdict.lines.length ? verdict.lines : null });
    } catch (err) {
      console.error(`CARD_RECON_WATCHDOG_FAILED: ${err && err.stack || err}`);
      await recordCardReconError(db, { kind: "watchdog-failed", message: err && err.message }, nowMs);
    }
  },
);

// ─── CARD RECON — cardTillSilenceScan (a till that took card money, no batch) ─
// Junid, 25 Oct 2026: "Two consecutive silent days on a till that took card
// money should never again be something Junid discovers himself."
// cardReconHealthScan above watches the MAILBOX; this watches the TILLS. Every
// morning at 07:30 SAST, on Google's scheduler (never on the Mac mini), it
// judges the last seven days: any till a registered machine stood on that took
// card money on a day no /card_batches record covers — counted back from
// yesterday, skipping days with no card money — is named in ONE line carrying
// the CARD_TILL_SILENT_ALARM marker, which Cloud Monitoring emails to
// junidmoh@gmail.com with the line's own text (the till, its terminal, the
// days, the card money; scripts/cardrecon/install-till-silence-alarm.mjs). A
// till still silent tomorrow is named again, its day count higher. The
// decision is pure and tested (lib/till-silence.cjs,
// test/till-silence.test.cjs); scripts/cardrecon/till-silence-report.mjs runs
// the same reads read-only.
//
// THE MARKER IS LOAD-BEARING: the installer's --verify pins it to the lib.
// cardReconHealthScan watches this check's own `checkedAt` and emails (same
// marker) when it goes 26 hours without running.
//   firebase deploy --only functions:cardTillSilenceScan,functions:cardReconHealthScan

exports.cardTillSilenceScan = onSchedule(
  { schedule: "30 7 * * *", timeZone: "Africa/Johannesburg", region: "europe-west1", memory: "256MiB", timeoutSeconds: 120 },
  async () => {
    const db = admin.database();
    const nowMs = Date.now(); // the server's own clock — no client clock reaches a scheduled run
    let verdict;
    try {
      const inputs = await tillSilence.readTillSilenceInputs(db, { nowMs });
      verdict = tillSilence.assessTillSilence({ nowMs, ...inputs });
    } catch (err) {
      // A check that dies must say so through the same email, never quietly.
      console.error(tillSilence.failureLine(err));
      return;
    }
    // THE ALARM FIRST, the state write second: a write that throws must not
    // swallow a silent till's email. (CodeRabbit, #799.)
    // JUNID'S QUIET RULE (26 Nov 2026): a silent till is a business event,
    // not an outage — logged WITHOUT the marker, so the "Card till silence
    // alarm" policy never emails it (the line is kept on /card_till_silence
    // below). What still emails: this check FAILING (failureLine above) and
    // this check STOPPING (cardReconHealthScan's staleCheckLine).
    if (verdict.silent.length) {
      console.log(`cardTillSilenceScan (quiet rule, not emailed): ${tillSilence.alarmLine(verdict.silent).replace(tillSilence.MARKER, "").trim()}`);
    } else {
      console.log(`cardTillSilenceScan: every till that took card money ${verdict.days.at(-1)} → ${verdict.days[0]} has a batch.`);
    }
    // Written on EVERY run, silent or not — cardReconHealthScan alarms when
    // this stamp goes stale, which is how a scheduler that never fires (or a
    // write that keeps failing) is heard. No money here beyond what the
    // owner-only node already holds.
    await db.ref("card_till_silence").set({
      checkedAt: nowMs,
      days: verdict.days,
      silent: verdict.silent.length ? verdict.silent : null,
    });
  },
);

// ─── SHOPIFY STOCK TRUTH — shopifyInventoryHealthScan (the sync's dead-man switch)
// On 2026-10-11 Junid found the website selling sizes the app holds none of
// (docs/SHOPIFY-STOCK-TRUTH.md). The sync on the Mac mini now stamps
// /shopify_inventory_health/lastPassAt after every clean inventory pass, and
// the nightly stock-truth sweep writes /shopify_inventory_health/lastSweep.
// This scan runs on Google's scheduler — never on the mini it watches — and
// prints the SHOPIFY_STOCK_ALARM marker, which Cloud Monitoring emails to
// Junid with the line's text (scripts/shopify/install-stock-alarm.mjs), when:
//   · no clean pass for 15+ minutes during the reconciler's day, or
//   · the nightly sweep found anything oversellable (and says what it fixed), or
//   · the nightly sweep has not reported for 26+ hours.
// One email per incident, a reminder every six hours while it lasts; the
// decision is pure and tested (lib/shopify-inventory-health.cjs,
// test/shopify-inventory-health.test.cjs). Email only — never WhatsApp.
//
// THE MARKER IS LOAD-BEARING: the installer's --verify pins it to this file.
//   firebase deploy --only functions:shopifyInventoryHealthScan
const shopifyInventoryHealth = require("./lib/shopify-inventory-health.cjs");

exports.shopifyInventoryHealthScan = onSchedule(
  { schedule: "*/5 * * * *", timeZone: "Africa/Johannesburg", region: "europe-west1", memory: "256MiB", timeoutSeconds: 60 },
  async () => {
    const db = admin.database();
    const health = (await db.ref("shopify_inventory_health").once("value")).val() || {};
    const nowMs = Date.now();
    const verdict = shopifyInventoryHealth.assessInventoryHealth({ nowMs, health });
    // Written on EVERY run, healthy or not — a watchdog that only writes when
    // it is unhappy is indistinguishable from one that has stopped.
    await db.ref("shopify_inventory_health/watchdog").set({
      ...verdict.state, ok: verdict.ok, passAgeMinutes: verdict.passAgeMinutes, inWindow: verdict.inWindow,
    });
    // JUNID'S QUIET RULE (26 Nov 2026): only an OUTAGE pages — the sync has
    // stopped passing ([pass]) or the nightly sweep has stopped reporting
    // ([sweepStale]). What the sweep FOUND ([sweep], oversell fixed) and
    // products stuck on their own ([stuck]) are business, logged WITHOUT the
    // marker so Cloud Monitoring never emails them.
    for (const alarm of verdict.alarms) {
      if (shopifyInventoryHealth.isOutageAlarm(alarm)) console.error(shopifyInventoryHealth.alarmLine(alarm));
      else console.log(`shopifyInventoryHealthScan (quiet rule, not emailed): [${alarm.kind}] ${alarm.message}`);
    }
    if (!verdict.alarms.length) {
      console.log(`shopifyInventoryHealthScan: ${verdict.ok ? "ok" : "not ok (already alerted)"} · last pass ${verdict.passAgeMinutes ?? "never"} min ago`);
    }
  },
);

// ─── EFT POOL — the till's window on an owner-only node ──────────────────────
// /eft_pool (payment notifications the mailbox poller verified) is owner-only
// by rule; the POS settles EFT sales against it through these callables, which
// read with the Admin SDK and return only the search's projection — staff
// never gain client read on other customers' payment data. eftPoolSettle is
// the consume-once transition (unmatched → used, exactly one till wins);
// eftPoolReverse is the owner's unwind that keeps both records. Decisions are
// pure in lib/eft-settle.cjs; the two-tills race is pinned in
// test/eft-pool-settle.test.cjs.
// The remainder of a partially-applied payment becomes store credit (or a
// visible /eft_unallocated hold); eftRemainderScan is the 5-minute sweep that
// finishes any remainder whose follow-up IO crashed — pending never means lost.
// eftEnforcementStatus is the till's read of /eft_enforcement — which stores
// must match every EFT sale (Trophy + Marathon PE + Pine by default, Concrete by the node; lib/eft-enforce.cjs)
// — and the owner's edit of it; the scan also flags breaches.
// eftPoolManualEntry is JUNID'S escape hatch (owner account alone, checked
// server-side): a typed reference + amount becomes a spendable pool record,
// consumed once through the same settle, and shown at the till exactly like a
// bank-confirmed payment (the provenance stays with Junid).
// eftPoolManualApprove (29 Oct 2026) is Junid's proof-of-payment ledger: an
// uploaded proof is read by the same per-bank reader the poller uses and its
// identity registered as approved by hand, so the bank's later notification
// is filed as settled and never floated again. It floats nothing; manual
// entry stays instant and proof-free. Reads the EFT_ALLOWED_ACCOUNTS secret.
//   firebase deploy --only functions:eftPoolSearch,functions:eftPoolSettle,functions:eftPoolReverse,functions:eftRemainderScan,functions:eftEnforcementStatus,functions:eftPoolManualEntry,functions:eftPoolManualApprove
exports.eftPoolSearch = require("./eftPool/eftPool.js").eftPoolSearch;
exports.eftPoolSettle = require("./eftPool/eftPool.js").eftPoolSettle;
exports.eftPoolReverse = require("./eftPool/eftPool.js").eftPoolReverse;
exports.eftRemainderScan = require("./eftPool/eftPool.js").eftRemainderScan;
exports.eftEnforcementStatus = require("./eftPool/eftPool.js").eftEnforcementStatus;
exports.eftPoolManualEntry = require("./eftPool/eftPool.js").eftPoolManualEntry;
exports.eftPoolManualApprove = require("./eftPool/eftPool.js").eftPoolManualApprove;

// ─── ENGINE POLICY — setCategoryPolicy ────────────────────────────────────────
// The ONLY supported way to change /config/refillEngine/categoryPolicy: the
// owner-armed map that says what each category keeps at each location, and when
// the engine asks for more. Reached from the Engine Policy card.
//
// Everything it does — the caller check, validation, the drift check, the
// rollback snapshot, the audit entry, the post-verify and the dry-run preview —
// lives in lib/category-policy-write.cjs, injected with `db` and the caller's
// identity so every branch is unit-testable without firebase-admin. This is the
// wrapper and nothing else.
//
// WHO MAY CALL IT (changed 2026-08-27): the owner's email, OR an account
// carrying the `engine_policy` permission flag. See assertEnginePolicy above
// for why the flag and not the permissions array.
//
// GATE 3 OF 3, and read the module header for the honest limits of it: live
// RTDB rules already gate /config/refillEngine on stockRole 'admin' (as does
// the repo's own database.rules.json — an earlier comment here claimed
// otherwise, repeating an unverified premise from the brief). So four staff
// accounts can write the policy node directly through the SDK today and never
// reach this function. It becomes a real boundary when the console rule printed
// by scripts/print-engine-policy-rule.mjs narrows those four to one.
//
// DEPLOY BY NAME. functions/ is shared with marathon-pos-app:
//   firebase deploy --only functions:setCategoryPolicy
// 300s, not 120: the redesign added three actions that page the catalogue —
// the explicit-row list, the derived size run, and the model that runs before a
// group may be armed (which walks every member). 120s was chosen when the only
// heavy path was the census; a timeout here reads to the owner as "the screen
// is broken", not "that took a while".
exports.setCategoryPolicy = onCall(
  { region: "europe-west1", timeoutSeconds: 300, memory: "512MiB" },
  async (request) => {
    // assertEnginePolicy ALSO runs here, above the module, so the gate survives
    // a refactor of either side. The module's own check is the one the mutation
    // proof breaks; this one is belt to its braces. Both read the same flag,
    // and both refuse when the read fails.
    await assertEnginePolicy(request);
    try {
      return await applyCategoryPolicy({
        db: admin.database(),
        callerEmail: request.auth?.token?.email,
        callerUid: request.auth?.uid || null,
        adminEmail: SUPER_ADMIN_EMAILS,
        data: request.data,
        // Server clock. serverNowMs() is the CLIENT's corrected clock and does
        // not exist here; inside a Cloud Function Date.now() IS server time.
        nowMs: Date.now(),
      });
    } catch (e) {
      if (e && e.httpsCode) throw new HttpsError(e.httpsCode, e.message, e.details);
      throw e;
    }
  }
);

// ─────────────────────────────────────────────────────────────────────────────
// SOCIAL CONTENT ENGINE — THE GENERATOR
// ─────────────────────────────────────────────────────────────────────────────
// Picks products worth posting and produces the post: an image, a caption, the
// platforms and a slot in the schedule. Everything it makes lands in
// /social_posts as a DRAFT. It cannot create an approved post, it never talks
// to Instagram, Facebook or TikTok, and nothing it writes is sent until Junid
// has approved that specific item in the queue.
//
// ── WHAT IT REUSES, AND WHY IT LIVES IN THIS FILE ────────────────────────────
// The paid parts of this already exist: the Nano Banana Pro engine, the Style
// Kit loader, the SSRF-guarded image fetcher, the Storage uploader and the
// usage ledger were all built for generateProductPhotos and are module-scope
// helpers here. Reimplementing any of them in a separate module would fork the
// photo pipeline in two. So the orchestration sits beside its sibling and the
// PURE parts — what is worth posting, what a caption should say — live in
// functions/lib/social-select.cjs, social-caption.cjs and social-signal.cjs
// where they are node-tested.
//
// ── THE READ PLAN (no whole-node reads) ──────────────────────────────────────
//   1. /shopify_publish, ONE indexed query on state == "live". That is the set
//      of products actually on the storefront — a few hundred rows, the same
//      read the publishing page has made since #365.
//   2. The sell-through signal, from a CACHE at /social_signal/sellThrough,
//      recomputed at most once a day by paging /insights_log BACKWARDS through
//      its push-key range (social-signal.cjs). /social_signal is written and
//      read only by this function through the Admin SDK, so it needs no
//      database rule and never appears in the browser.
//   3. /products/{pid} and /stock/{loc}/{pid} for the SHORTLIST only — the top
//      CANDIDATE_DEPTH rows by a preliminary node-only score, not for all 700.
//      The stock read is per location per product precisely so that "is it in
//      stock" never becomes a read of the /stock node.
//   4. /social_style_refs, one bounded newest-first page, for the look.
//
// ── PHOTO POLICY ─────────────────────────────────────────────────────────────
// Junid's painted backdrop is the default (style "house": the scene is
// CONDITIONED on the Style Kit's photographs of the real backdrop, never
// described in words). Clean white is available and is for advertising only —
// it must be asked for explicitly. Nothing existing is regenerated: every
// generation writes a NEW Storage object and touches no product record, no
// publishing set and no photo proposal.
const socialSelect = require("./lib/social-select.cjs");
const socialCaption = require("./lib/social-caption.cjs");
const socialSignal = require("./lib/social-signal.cjs");

const SOCIAL_POSTS_PATH = "social_posts";
const SOCIAL_REFS_PATH = "social_style_refs";
const SOCIAL_SIGNAL_PATH = "social_signal/sellThrough";
// The shortlist depth. Deep enough that a flat-lay can spread across
// categories and an outfit can find four different slots; shallow enough that
// the per-product reads stay in the hundreds rather than the thousands.
const SOCIAL_CANDIDATE_DEPTH = 80;
// Style references sent with one generation. The same ceiling the Style Kit
// uses for the product pipeline (HOUSE_MAX_REFS) — more references means more
// latency and, past a handful, no more fidelity.
const SOCIAL_MAX_REFS = 6;
// How many reference rows are fetched to find SOCIAL_MAX_REFS enabled ones.
const SOCIAL_REF_PAGE = 150;
// Hard ceiling on one call, so a repeated tap or a bad client cannot fan out an
// expensive run. Four posts at ~$0.134 is well under a dollar.
const SOCIAL_MAX_POSTS = 4;
// Social output geometry. 1080×1350 is Instagram's 4:5 portrait, and it is
// also inside TikTok's photo ceiling (each image must fit within 1080×1920) —
// one size that all three platforms accept, so the queue never holds an asset
// one platform will reject after Junid approved it.
const SOCIAL_W = 1080, SOCIAL_H = 1350;
// A story or a reel is 9:16, not 4:5 — Instagram's own vertical canvas, and
// the same 1080-wide geometry social-design.cjs's CANVAS.story/CANVAS.reel
// already author overlays for. feedOnly() below is what actually decides
// which one a given post gets.
const SOCIAL_VERTICAL_W = 1080, SOCIAL_VERTICAL_H = 1920;
// The public storefront. Same host scripts/shopify/print-menu-plan.mjs prints.
const SOCIAL_STOREFRONT = "https://marathonclub.co.za";

// Multi-product scene on Nano Banana Pro. The sibling of generateHouseStyleImage:
// same model, same reference-conditioning, but N products instead of one, each
// attached as its own text-labelled image so the model cannot confuse which
// item is which. The aspect ratio follows the post's FORMAT: 4:5 for a feed
// card, 9:16 for a story or a reel — a reel is a still here too (see the
// header of scripts/social/reel-media.mjs for why the video is encoded later,
// at publish time, on the mini).
async function generateSocialScene(apiKey, prompt, productImages, refs, format = "feed") {
  const parts = [{ text: prompt }];
  productImages.forEach((p, i) => {
    parts.push({ text: `PRODUCT ${i + 1} — ${p.name}. Render THIS item:` });
    parts.push(inlineImagePart(p.buffer, p.contentType));
  });
  if (refs.length) {
    parts.push({ text: "STYLE REFERENCES — match this exact scene, backdrop, lighting and mood:" });
    for (const r of refs) parts.push(inlineImagePart(r.buffer, r.contentType));
  }
  const aspectRatio = format === "feed" ? "4:5" : "9:16";
  try {
    const gen = await geminiGenerateImage(apiKey, NBPRO_MODEL, parts, {
      outPerMtok: NBPRO_OUT_PER_MTOK, flatUsd: NBPRO_FLAT_IMAGE_USD,
      imageConfig: { aspectRatio, imageSize: "2K" },
    });
    return { ...gen, engine: "nbpro" };
  } catch (err) {
    // ── PRO IS OVERLOADED: THE SAME REQUEST ON FLASH ─────────────────────────
    // 7 Oct 2026: Nano Banana Pro answered 503 "experiencing high demand" for
    // over an hour, and the day's reels went with it. The Flash image model
    // takes the same parts (the references included) and is a separate pool.
    // Its picture is a little softer, which is better than no post. Only a 5xx
    // falls back. A 429 or a bad request would fail the same way on either.
    if (!socialRecovery.isUnbilledProviderError(err && err.message)) throw err;
    console.warn(`social: ${NBPRO_MODEL} unavailable (${String(err.message).slice(0, 60)}) — retrying on ${GEMINI_MODEL}`);
    const gen = await geminiGenerateImage(apiKey, GEMINI_MODEL, parts, {
      outPerMtok: GEMINI_OUT_PER_MTOK, flatUsd: GEMINI_FLAT_IMAGE_USD,
      imageConfig: { aspectRatio },
    });
    // Recorded on the post, so a softer Flash picture is traceable.
    return { ...gen, engine: "nb2" };
  }
}

// Fitting the photograph to its canvas, measuring it, and compositing the type
// over it — including the second, 1080x1350 render a twinned story carries —
// live in lib/social-render.cjs, so the tests and scripts/social/proof-safe-zone.mjs
// run exactly this code without Firebase. See docs/SOCIAL-SAFE-ZONE.md.
const { normalizeSocialImage, compositeSocialDesign } = require("./lib/social-render.cjs");

// Generated post media goes to its OWN Storage path, under the aiStudio prefix
// the Style Kit already owns (public read, super-admin write — the access these
// files need, with no Storage rule change). Never under products/{id}/: a
// social scene is not a product photograph and must never be reachable by
// anything that walks a product's folder.
async function uploadSocialImage(postId, index, buffer, mime = "image/jpeg") {
  const token = require("crypto").randomUUID();
  const ext = mime.includes("png") ? "png" : mime.includes("webp") ? "webp" : "jpg";
  const path = `aiStudio/social/posts/${postId}/${index}_${token}.${ext}`;
  await admin.storage().bucket(STORAGE_BUCKET).file(path).save(buffer, {
    resumable: false,
    contentType: mime,
    metadata: { cacheControl: "public, max-age=31536000, immutable", metadata: { firebaseStorageDownloadTokens: token } },
  });
  return `https://firebasestorage.googleapis.com/v0/b/${STORAGE_BUCKET}/o/${encodeURIComponent(path)}?alt=media&token=${token}`;
}

// The sell-through signal, cached. Recomputed only when the cache is missing or
// older than its TTL — paging /insights_log on every Generate tap would be the
// expensive mistake the cache exists to prevent. A recompute that fails is NOT
// fatal: the generator falls back to a stale signal, or to no sales signal at
// all (ranking then on newness alone), and says which in the run report. A
// caption engine being down must not make the shop unable to post.
async function loadSellThroughSignal(db, nowMs) {
  const cached = (await db.ref(SOCIAL_SIGNAL_PATH).once("value")).val();
  // The freshness test is `computedAt` ALONE. It used to also require
  // `cached.unitsByPid`, which looks like a sanity check and is a trap: RTDB
  // does not store empty objects, so a window in which no sale carried a
  // productId writes a node with NO unitsByPid child — the check then read
  // every cache hit as a miss and re-paged /insights_log and /returns_log on
  // every single Generate tap, forever. Exactly the cost this cache exists to
  // avoid. An absent map is a real, valid answer: "nothing was attributable".
  if (cached && Number(cached.computedAt) > nowMs - socialSignal.SIGNAL_TTL_MS) {
    return { unitsByPid: {}, ...cached, source: "cache" };
  }
  try {
    const { startKey, startMs } = socialSignal.recentDaysStartKey(socialSignal.WINDOW_DAYS, nowMs);
    const fromIso = new Date(startMs + socialSignal.PAD_MS).toISOString();
    const toIso = new Date(nowMs + 60000).toISOString();
    const dbRef = (p) => db.ref(p);
    const [ready, returns] = await Promise.all([
      socialSignal.pageBackwards(dbRef, "insights_log", startKey, "ready"),
      socialSignal.pageBackwards(dbRef, "returns_log", startKey, null),
    ]);
    const tally = socialSignal.tallyUnits(ready.rows, returns.rows, fromIso, toIso);
    const record = {
      unitsByPid: tally.unitsByPid,
      totalUnits: tally.totalUnits,
      attributedUnits: tally.attributedUnits,
      coverage: +tally.coverage.toFixed(4),
      events: tally.events,
      windowDays: socialSignal.WINDOW_DAYS,
      fromIso,
      toIso,
      pagesTruncated: ready.truncated || returns.truncated,
      computedAt: nowMs,
    };
    if (record.pagesTruncated) {
      // A partial window ranks on a fraction of the tills and looks perfect
      // doing it — `coverage` measures ATTRIBUTION, not completeness, so a
      // truncated read can report 99.7% and still have missed half the sales.
      console.warn(`social: sell-through paging hit its ${socialSignal.MAX_PAGES}-page bound — the ranking is a FLOOR, not a total.`);
    }
    await db.ref(SOCIAL_SIGNAL_PATH).set(record);
    return { ...record, source: "computed" };
  } catch (err) {
    console.warn("social: sell-through signal failed:", err && err.message);
    if (cached && cached.unitsByPid) return { ...cached, source: "stale", staleReason: String(err && err.message) };
    return { unitsByPid: {}, coverage: 0, source: "unavailable", staleReason: String(err && err.message) };
  }
}

// Which products have appeared in a post recently, so the generator does not
// propose the same three best-sellers every week. Read from the posts that are
// still meaningful — anything not discarded — through the status index, so this
// is a handful of bounded queries and never a read of the posts node.
async function loadPostedAtByPid(db) {
  const out = {};
  // "discarded" is IN this list on purpose. Junid throwing a draft away is the
  // strongest signal there is that he does not want that product posted, and
  // leaving it out meant the next run re-proposed it and spent another $0.134
  // on the very thing he had just rejected — every day, forever.
  const states = ["draft", "approved", "posting", "posted", "failed", "discarded"];
  const snaps = await Promise.all(states.map((s) =>
    db.ref(SOCIAL_POSTS_PATH).orderByChild("status").equalTo(s).limitToLast(300).once("value")));
  for (const snap of snaps) {
    for (const post of Object.values(snap.val() || {})) {
      const at = Number(post && (post.createdAt || post.scheduledAt)) || 0;
      for (const p of (post && post.products) || []) {
        if (!p || !p.pid) continue;
        if (!out[p.pid] || out[p.pid] < at) out[p.pid] = at;
      }
    }
  }
  return out;
}

// A bounded page of the Style Reference Library, newest first, enabled only.
// The buffers are fetched once per RUN and shared by every post in it.
async function loadSocialStyleRefs(db) {
  // limitToLast is applied by the server BEFORE this code can filter, so the
  // page must be wide enough that switching off a batch of recent references
  // does not hide every enabled one behind them. 40 was the cap AND the page,
  // which meant uploading 40 references for an experiment and then disabling
  // them all made every house-style post fail with "add photos to the Style
  // library" while dozens of enabled ones sat one page deeper.
  const snap = await db.ref(SOCIAL_REFS_PATH).orderByChild("addedAt").limitToLast(SOCIAL_REF_PAGE).once("value");
  const rows = Object.entries(snap.val() || {})
    .map(([id, r]) => ({ id, ...r }))
    .filter((r) => r && r.enabled !== false)
    .sort((a, b) => (b.addedAt || 0) - (a.addedAt || 0));
  // VIDEO references contribute their NOTE and their poster frame, never a
  // video body — the image model takes stills, and a 200 MB download in a
  // Cloud Function to extract one frame we already captured in the browser
  // would be absurd. The poster is what was stored; the poster is what is sent.
  const usable = rows.filter((r) => r.thumbUrl || r.type === "image");
  const chosen = usable.slice(0, SOCIAL_MAX_REFS);
  const buffers = (await Promise.all(chosen.map(async (r) => {
    try { return { ...(await fetchImageBuffer(r.thumbUrl || r.url)), note: r.note || "", id: r.id }; }
    catch (err) { console.warn(`social: style ref ${r.id} fetch failed:`, err && err.message); return null; }
  }))).filter(Boolean);
  return { refs: buffers, notes: rows.map((r) => r.note).filter(Boolean).slice(0, 6), total: rows.length };
}

// The caption. Anthropic, because the key is already a secret this project
// holds and chatStream proves the model id works against this account. A
// failure here NEVER loses a paid image: socialCaption.fallbackCaption() puts a
// plain, honest line on the post, the record is marked captionSource
// "fallback", and Junid rewrites it in ten seconds if he cares to.
async function writeSocialCaption({ kind, picks, link, styleNotes }) {
  const prompt = socialCaption.buildCaptionPrompt({
    kind,
    // displayName is the TRUE product name ("Lacoste L12 100ML"); `name` is the
    // brand-stripped storefront title ("Fragrance 100ML") that exists for the
    // payment gateway scanning Shopify. Captions are read by people and must be
    // able to say Lacoste — owner ruling 2026-08-23. Falls back to `name` for
    // any row that predates displayName.
    products: picks.map((p) => ({ name: p.displayName || p.name, retailPrice: p.retailPrice, slot: p.slot })),
    link,
    styleNotes,
  });
  try {
    const AnthropicCtor = Anthropic.default || Anthropic;
    const client = new AnthropicCtor({ apiKey: anthropicApiKey.value() });
    const msg = await client.messages.create({
      model: CHAT_MODEL,
      max_tokens: 700,
      messages: [{ role: "user", content: prompt }],
    });
    const text = (msg.content || []).filter((b) => b.type === "text").map((b) => b.text).join("");
    const read = socialCaption.readCaption(text);
    if (read.ok) return { caption: read.caption, source: "ai", reason: null };
    return { caption: socialCaption.fallbackCaption({ kind, products: picks }), source: "fallback", reason: read.reason };
  } catch (err) {
    console.warn("social: caption call failed:", err && err.message);
    return {
      caption: socialCaption.fallbackCaption({ kind, products: picks }),
      source: "fallback",
      reason: String(err && err.message).slice(0, 160),
    };
  }
}

/**
 * Everything a generation run needs to know about the catalogue: the scored,
 * filtered candidate list plus the signal/style-kit/library context that fed
 * it. Shared between the Generate tab's onCall handler and the daily
 * autopilot's onSchedule job — both read the SAME shortlist once per run, so
 * (for the autopilot, which makes several posts in one run) a product picked
 * for the day's reel is scored identically when the day's story asks again.
 */
async function loadSocialGenerationContext(db, { nowMs, style }) {
  // ── 1. The storefront's live set — one indexed query ─────────────────────
  const liveSnap = await db.ref("shopify_publish").orderByChild("state").equalTo("live").once("value");
  const liveNodes = liveSnap.val() || {};

  // ── 2. Signals ───────────────────────────────────────────────────────────
  const [signal, postedAtByPid, styleKit, library] = await Promise.all([
    loadSellThroughSignal(db, nowMs),
    loadPostedAtByPid(db),
    style === "house" ? loadStyleKit(db) : Promise.resolve(null),
    loadSocialStyleRefs(db),
  ]);

  // ── 3. The shortlist, then its records ───────────────────────────────────
  // A PRELIMINARY rank on node-only fields (sales + liveAt) decides which
  // products are worth reading in full. Ranking on the node first is what
  // keeps step 4 at ~80 products instead of ~700.
  const prelim = Object.entries(liveNodes)
    .filter(([, n]) => n && n.state === "live" && n.liveState === "on" && n.cleanName)
    .map(([pid, n]) => ({
      pid,
      units: Number(signal.unitsByPid?.[pid]) || 0,
      liveAt: Number(n.liveAt) || 0,
      cooled: Number(postedAtByPid[pid]) || 0,
    }))
    .filter((r) => !(r.cooled && nowMs - r.cooled < socialSelect.REPOST_COOLDOWN_DAYS * 86400000))
    .sort((a, b) => (b.units - a.units) || (b.liveAt - a.liveAt) || (a.pid < b.pid ? -1 : 1));

  // Take the best sellers AND the newest, not just the head of one list — a
  // pure sales sort would starve "new arrivals" of anything to show, because
  // a product that went live on Tuesday has sold nothing yet.
  const byNew = [...prelim].sort((a, b) => b.liveAt - a.liveAt || (a.pid < b.pid ? -1 : 1));
  // ── EACH LIST GETS ITS OWN BUDGET ────────────────────────────────────────
  // Draining `prelim` first and then topping up from `byNew` looked like a
  // merge and was dead code: `prelim` is the whole live+on set (~580 rows),
  // so it filled all 80 places every time and `byNew` contributed nothing.
  // The effect was exactly what the merge existed to prevent — the shortlist
  // became the top-80 sellers, and since a product that went live on Tuesday
  // has sold nothing, "new arrivals" found no fresh candidate and reported
  // "0 products went live recently" forever.
  //
  // So the two lists are interleaved against separate budgets. Newness gets
  // a smaller share because it is the thinner signal, but a guaranteed one.
  const NEW_BUDGET = Math.floor(SOCIAL_CANDIDATE_DEPTH * 0.3);
  const shortlist = [];
  const seen = new Set();
  const take = (list, budget) => {
    let taken = 0;
    for (const r of list) {
      if (taken >= budget || shortlist.length >= SOCIAL_CANDIDATE_DEPTH) break;
      if (seen.has(r.pid)) continue;
      seen.add(r.pid);
      shortlist.push(r.pid);
      taken++;
    }
  };
  take(byNew, NEW_BUDGET);
  take(prelim, SOCIAL_CANDIDATE_DEPTH);   // the rest, best sellers first
  take(byNew, SOCIAL_CANDIDATE_DEPTH);    // and top up if sales ran short

  // /locations is a ~10-row config node, so this is a whole-node read of a
  // node that is a constant in practice. It is the one read in this function
  // that does not fit the partial-read rule, and it is called out rather than
  // hidden.
  //
  // ONLY the locations that do not count toward online availability are
  // dropped, and that list is ONLINE_EXCLUDED_LOCATIONS — the same one the
  // Shopify inventory push uses (in_transit, plus hub3 and marathon-pine
  // whose counts are not trusted, owner decision 2026-09-08). Dropping them
  // HERE rather than only inside availableUnits also saves the point reads:
  // cells that could not change the answer are never fetched.
  //
  // An earlier version also dropped `active: false` locations to save reads.
  // That quietly re-opened the very divergence the stock-parity test exists
  // to close, one level ABOVE where that test can see it: the retired
  // `studio` and `base` buckets still hold real /stock counts, networkTotals
  // counts them, and so social would have seen LESS stock than Shopify
  // sells. Safe in direction (a missed post, not a sold-out link) and wrong
  // in principle — the two must answer identically, and a saving of a few
  // hundred point reads is not worth a second source of truth.
  const locationsSnap = await db.ref("locations").once("value");
  const locations = Object.keys(locationsSnap.val() || {})
    .filter((id) => !socialSelect.ONLINE_EXCLUDED_LOCATIONS.has(id));
  const products = {}, stockByPid = {};
  const READ_BATCH = 20;
  for (let i = 0; i < shortlist.length; i += READ_BATCH) {
    const slice = shortlist.slice(i, i + READ_BATCH);
    await Promise.all(slice.map(async (pid) => {
      const [rec, ...cells] = await Promise.all([
        db.ref(`products/${pid}`).once("value"),
        ...locations.map((loc) => db.ref(`stock/${loc}/${pid}`).once("value")),
      ]);
      const v = rec.val();
      if (!v) return;
      products[pid] = v;
      const tree = {};
      locations.forEach((loc, j) => { const c = cells[j].val(); if (c) tree[loc] = c; });
      stockByPid[pid] = tree;
    }));
  }

  const shortNodes = {};
  for (const pid of shortlist) if (liveNodes[pid]) shortNodes[pid] = liveNodes[pid];
  const candidates = socialSelect.buildCandidates({
    liveNodes: shortNodes, products, stockByPid,
    salesByPid: signal.unitsByPid || {}, postedAtByPid, nowMs,
  });

  return { candidates, styleKit, library, signal };
}

/**
 * Generate and write ONE post — the shared body between the Generate tab's
 * onCall handler and the daily autopilot's onSchedule job. Everything about
 * picking the products, paying for the scene, compositing the design and
 * writing the record lives here exactly once; the two callers differ only in
 * what STATUS they write (draft vs. approved) and how they pick `scheduledAt`.
 *
 * `used` and `candidates` are shared ACROSS every call in one run — passed in
 * and mutated by the caller's loop — so two items in the same batch (say, the
 * day's reel and its story) do not pick the same product.
 *
 * @returns { ok: true, created } or { ok: false, skipped }
 */
// ── THE DAY'S IMAGE BUDGET, RESERVED BEFORE THE MONEY IS SPENT ───────────────
// One RTDB transaction per generation, against a counter keyed on the SA date.
// Durable (it is in the database, so a restarted instance sees it), shared
// (the 06:00 autopilot and a Generate-tab run at 06:01 are two processes on
// one budget), and taken BEFORE the paid call, so a generation that succeeds
// at Gemini and then dies on the upload has still spent its unit — which is
// what "retries count against it" means.
//
// The path is Admin-SDK-only and carries no rule, like /social_signal: nothing
// in the browser reads or writes it, and a browser that could forge a spent
// budget would be a browser that could switch the engine off.
//
// A FAILURE TO READ THE COUNTER REFUSES. If RTDB cannot be reached the honest
// answer is "I do not know how much has been spent today", and the safe
// reading of that is the cap. A cap that fails open is not a cap.
async function claimImageGeneration(db, saDate) {
  const cap = socialBudget.MAX_IMAGE_GENERATIONS_PER_DAY;
  try {
    const res = await db.ref(`social_generation_budget/${saDate}/count`)
      .transaction((cur) => socialBudget.reserveGeneration(cur, cap));
    // committed is the only outcome that means a unit is ours. An abort is the
    // cap (or an unreadable counter — see reserveGeneration).
    if (res.committed) return { ok: true, count: Number(res.snapshot.val()) || 0, cap };
    // ── "AT THE CAP" AND "I CANNOT READ THE COUNTER" ARE DIFFERENT NIGHTS ───
    // Both refuse, and they must refuse — but they are not the same message.
    // reserveGeneration aborts on a counter it does not trust as well as on a
    // full one, so reporting every abort as "the cap of 4 was already reached"
    // would tell the reader a deliberate limit had done its job on a morning
    // when the database was unreachable. That is the same class of
    // misdirection this whole PR is about: a skip whose stated reason sends
    // you to the wrong place.
    const current = res.snapshot.val();
    const atCap = typeof current === "number" && Number.isFinite(current) && current >= cap;
    return { ok: false, count: atCap ? current : cap, cap, why: atCap ? "cap" : "unreadable" };
  } catch (err) {
    console.error(`socialBudget: could not reserve a generation for ${saDate} — refusing:`, err && err.message);
    return { ok: false, count: cap, cap, why: "unreadable" };
  }
}

// ── THE STYLIST CHOOSES EVERY MULTI-PRODUCT POST ─────────────────────────────
// Flat-lays, pairings and outfits are picked by lib/social-stylist.cjs against
// docs/style-guide.md, with one claude-haiku-5-5 tie-break and a styling note
// for the caption (the lookbook uses the same stylist). Single products and
// new-arrivals carousels are untouched. The run's candidates array is shared
// by every post in it, so its style tags are read once per run.
const socialStylist = require("./lib/social-stylist.cjs");
const STYLE_TAGS_BY_RUN = new WeakMap();
// A run whose outfit fit was skipped does not pay for another: the offer
// would be the same products, and the critic the same answer.
const OUTFIT_SKIPPED_BY_RUN = new WeakMap();
const RUN_STYLE_TAGS = 12;
async function pickStyledPost(db, kind, candidates, used, geminiApiKey) {
  const { ensureStyleTags } = require("./lookbook/style-tags-io.cjs");
  const { makeStylistChooser } = require("./lookbook/stylist-call.cjs");
  let costUSD = 0;
  // The run's tags: read once, and their cost charged to the post that read them.
  let first = false;
  if (!STYLE_TAGS_BY_RUN.has(candidates)) {
    first = true;
    const p = ensureStyleTags(db, candidates.filter((c) => c.slot).map((c) => ({
      pid: c.pid, photoUrl: c.photoUrl, product: c.product, websiteName: c.name,
    })), { geminiApiKey: geminiApiKey && geminiApiKey.value(), fetchImage: fetchImageBuffer, log: (m) => console.log(m) },
    { maxNew: RUN_STYLE_TAGS, deadlineMs: Date.now() + 60 * 1000 });
    // A failed read is not remembered: the next post in the run tries again.
    p.catch(() => STYLE_TAGS_BY_RUN.delete(candidates));
    STYLE_TAGS_BY_RUN.set(candidates, p);
  }
  const tagRun = await STYLE_TAGS_BY_RUN.get(candidates);
  if (first) costUSD += tagRun.costUSD;
  const tags = tagRun.tags;
  const month = Number(saDateForUsage(Date.now()).slice(5, 7));
  // ── AN OUTFIT IS THE MAC MINI'S LOCAL PICK (Junid, 1 Nov 2026) ─────────
  // Chosen by Gemma 4 + Fashion-CLIP on the mini (stylist/run.mjs) from the
  // whole website-ready catalogue, against the variety ledger, and written to
  // social_stylist/picks/{saDate}/outfit. Its pieces are read here by pid
  // (the reel shortlist is the top sellers and may not hold them) and the
  // pick is re-checked against today's offer. No pick = no outfit post; no
  // paid model stands in.
  if (kind === "outfit") {
    if (OUTFIT_SKIPPED_BY_RUN.has(candidates)) return { picks: [], reason: `the fit was skipped earlier this run: ${OUTFIT_SKIPPED_BY_RUN.get(candidates)}`, costUSD };
    const { localFitAgentFor } = require("./lookbook/engines.cjs");
    const { loadCandidatesByPid } = require("./lookbook/load.cjs");
    const { criticRecord } = require("./lookbook/fit-agent.cjs");
    const saDate = saDateForUsage(Date.now());
    const agent = localFitAgentFor({ db, saDate, kind: "outfit", log: (m) => console.log(`social: ${m}`) });
    const mine = await agent.wants();
    // The pick is offered back to its own post ONCE: if a post today already
    // holds it, a second outfit request (a retry, a manual run) is skipped
    // rather than repeating the same outfit (architect review).
    // And none of its pieces may already be spoken for by another post (in the
    // queue, or posted today): the exemption below is for the pick's own
    // reservation only (CodeRabbit on #832).
    if (mine.length) {
      const todays = (await db.ref(SOCIAL_POSTS_PATH).orderByKey().startAt(socialHealth.pushKeyPrefixForMs(sastMidnightUtc(Date.now(), 0))).once("value")).val() || {};
      if (Object.values(todays).some((p) => p && p.status !== "sample" && mine.every((pid) => (p.products || []).some((x) => x && x.pid === pid)))) {
        return { picks: [], reason: "today's local stylist outfit is already in the queue", costUSD };
      }
      const queued = [];
      for (const st of ["draft", "approved", "posting"]) queued.push(...Object.values((await db.ref(SOCIAL_POSTS_PATH).orderByChild("status").equalTo(st).limitToLast(100).once("value")).val() || {}));
      const taken = new Set();
      for (const p of [...Object.values(todays), ...queued]) if (p && p.status !== "sample") for (const x of p.products || []) if (x && x.pid) taken.add(x.pid);
      const clash = mine.filter((pid) => taken.has(pid));
      if (clash.length) return { picks: [], reason: `the local stylist outfit's ${clash.join(", ")} is already in another post`, costUSD };
    }
    const wanted = mine.filter((pid) => !candidates.some((c) => c.pid === pid));
    const extra = wanted.length ? await loadCandidatesByPid(db, wanted, { nowMs: Date.now() }) : [];
    const pool = [...candidates, ...extra];
    if (extra.length) {
      const more = await ensureStyleTags(db, extra.map((c) => ({ pid: c.pid, photoUrl: c.photoUrl, product: c.product, websiteName: c.name })), { log: (m) => console.log(m) }, { maxNew: 0 });
      for (const [pid, t] of more.tags) if (!tags.has(pid)) tags.set(pid, t);
    }
    const o = socialStylist.fitOfferForOutfit(pool, { used: new Set([...used].filter((pid) => !mine.includes(pid))), tags, month, keep: mine });
    if (!o.offer) return { picks: [], reason: o.reason, costUSD };
    const res = await agent.build(o.offer);
    const critic = criticRecord(res);
    const logKey = `social_fit_log/${saDate}/outfit-${Date.now()}`;
    if (!res.ok) {
      try { await db.ref(logKey).set({ at: Date.now(), kind, gate: "critic", reason: String(res.reason).slice(0, 300), critic }); } catch { /* the post's skip reason says it too */ }
      OUTFIT_SKIPPED_BY_RUN.set(candidates, String(res.reason).slice(0, 160));
      return { picks: [], reason: `the fit was skipped: ${res.reason}`, costUSD };
    }
    const f = res.fit, v = res.verdict;
    const look = {
      key: f.formula, name: f.theme, note: f.why, source: "local", hero: f.hero ? f.hero.pid : null,
      score: Math.round(Object.values(v.scores).reduce((t, x) => t + x, 0) / Object.keys(v.scores).length * 10), critic,
    };
    console.log(`social: local stylist outfit — ${f.theme}, ${f.pieces.map((p) => p.pid).join(", ")}`);
    return { picks: f.pieces.map((p) => p.ref), reason: null, look, caption: f.caption, fitLogKey: logKey, costUSD };
  }
  let res = socialStylist.styledPicksForKind(kind, candidates, { used, tags, month });
  if (!res.picks.length) return { ...res, costUSD };
  let answer = "";
  if (res.shortlist.length > 1) {
    try {
      const r = await makeStylistChooser({ Anthropic, apiKey: anthropicApiKey.value() })(socialStylist.styledChoicePrompt(kind, res, { month }));
      answer = r.text; costUSD += r.costUSD || 0;
    } catch (err) { console.warn(`social: the stylist's choice call failed — the top score stands: ${err && err.message}`); }
  }
  res = socialStylist.chooseStyledPicks(kind, res, answer, { month });
  console.log(`social: stylist ${kind} — ${res.look && res.look.name || "no named look"}, ${res.look && res.look.score}/100, option ${res.look && res.look.choice} of ${res.look && res.look.of} (${res.look && res.look.source}): ${res.look && res.look.note}`);
  return { ...res, costUSD };
}

async function generateOnePost(db, {
  kind, format, style, platforms, styleKit, library, candidates, used,
  signal, geminiApiKey, status, scheduledAt, updatedBy, saDate,
}) {
  let picks, reason, look = null, stylistCostUSD = 0, stylistCaption = null, fitLogKey = null;
  if (socialStylist.STYLED_KINDS.has(kind)) {
    // The stylist failing (an unreadable tag, a bad record) must not cost the
    // day its post: the unstyled picker that ran before it takes over. Not an
    // outfit: since 26 Oct an outfit is only ever a fit the critic passed.
    try {
      ({ picks, reason, look = null, costUSD: stylistCostUSD = 0, caption: stylistCaption = null, fitLogKey = null } = await pickStyledPost(db, kind, candidates, used, geminiApiKey));
    } catch (err) {
      if (kind === "outfit") return { ok: false, skipped: { kind, format, reason: `the stylist failed: ${String(err && err.message).slice(0, 160)}`, noStock: true, costUSD: 0 } };
      console.warn(`social: the stylist failed for a ${kind} — picking it unstyled: ${err && err.message}`);
      // Unstyled, but still men's and still a real name (Junid, 19 Oct): the
      // name-level rules need no tags.
      ({ picks, reason } = socialSelect.pickForKind(kind, candidates.filter((c) => socialStylist.nameEligible(c)), { used }));
      look = null;
    }
  } else {
    ({ picks, reason } = socialSelect.pickForKind(kind, candidates, { used }));
  }
  // A skipped fit still spent its stylist and critic calls: the cost goes with the skip.
  if (!picks.length) return { ok: false, skipped: { kind, format, reason, noStock: true, ...(stylistCostUSD ? { costUSD: +stylistCostUSD.toFixed(6) } : {}) } };

  const postId = db.ref(SOCIAL_POSTS_PATH).push().key;
  const spec = socialSelect.POST_KINDS.find((k) => k.key === kind);
  let media = [];
  // A story that will be twinned carries both renders of its design:
  // { story: {url,width,height}, feed: {url,width,height} }. See social-render.
  let artwork = null;
  // Every object this call put in Storage, so a failed record write can remove
  // all of them — a story now uploads two.
  const uploadedUrls = [];
  let costUSD = 0;
  // What was ACTUALLY sent to the model — library references plus Style Kit
  // references. Recording only the library share meant a post grounded on
  // six Style Kit photographs was filed as refsUsed: 0, i.e. the audit
  // trail said it ran ungrounded when it had not.
  let refsSent = 0;
  // A budget unit reserved and not yet used: true from the reservation until
  // the model returns a picture. Only a 5xx inside that window gives it back
  // (see socialRecovery.releaseGeneration).
  let unitUnspent = false;
  // Which model made the picture: "nbpro", or "nb2" after a Pro 5xx fallback.
  let engine = spec.generates ? "nbpro" : "none";
  try {
    if (!spec.generates) {
      // New arrivals: a carousel of the products' EXISTING photographs.
      // Nothing is generated and nothing is paid for — the photographs the
      // storefront already leads with are the right pictures for a post
      // saying "this just went live".
      media = picks.map((p) => ({ url: p.photoUrl, type: "image", pid: p.pid }));
    } else {
      const images = [];
      for (const p of picks) {
        const { buffer, contentType } = await fetchImageBuffer(p.photoUrl);
        images.push({ buffer, contentType, name: p.displayName || p.name });
      }
      // House style REFUSES to run ungrounded, exactly as the product
      // pipeline does: a Nano Banana Pro generation with no reference
      // photographs is an invented backdrop, not our backdrop, and burning
      // $0.134 on one is worse than saying so.
      const kitRefs = styleKit ? (styleKit[picks[0].productType === "clothing" ? "clothing" : "sneaker"] || {}).refs || [] : [];
      const refs = [...library.refs, ...kitRefs].slice(0, SOCIAL_MAX_REFS);
      refsSent = refs.length;
      if (style === "house" && !refs.length) {
        throw new Error("house style: no usable style references — add photos to the Style library or the AI Studio Style Kit");
      }
      const prompt = socialCaption.buildScenePrompt({
        kind,
        // The scene labels name the real product too, so the model is told it
        // is rendering a Nike Air Force 1 rather than a "Sneaker Cream Black
        // Grey" — which is a materially better instruction to a photographer.
        productNames: picks.map((p) => p.displayName || p.name),
        style,
        styleNotes: library.notes,
      });
      // ── THE CAP, IMMEDIATELY BEFORE THE ONLY LINE THAT COSTS MONEY ───────
      // Here and nowhere else: this is the single paid call in the whole
      // generator, so a unit reserved here can never be a unit spent
      // somewhere the cap cannot see. Everything above is free — reading the
      // catalogue, fetching product photographs, building a prompt — and a
      // refusal at this point has charged nothing.
      const budgetDay = saDate || saDateForUsage(Date.now());
      const budget = await claimImageGeneration(db, budgetDay);
      if (!budget.ok) {
        throw new Error(budget.why === "unreadable"
          ? socialBudget.unreadableBudgetReason(budgetDay)
          : socialBudget.capReachedReason(budgetDay, budget.cap));
      }
      unitUnspent = true;
      const gen = await generateSocialScene(geminiApiKey.value(), prompt, images, refs, format);
      unitUnspent = false;
      costUSD = gen.costUSD;
      engine = gen.engine || engine;
      const { buffer: normBuf, mime } = await normalizeSocialImage(gen.buffer, gen.mime, format);
      // The type goes on AFTER the normalise, so the design is laid out
      // against the exact pixels that ship rather than a larger original.
      const designed = await compositeSocialDesign(normBuf, {
        products: picks.map((p) => ({ displayName: p.displayName || p.name, retailPrice: p.retailPrice })),
        kind, format,
        // The feed twin gets its own 1080x1350 render of the same design.
        alsoFeed: format === "story" && STORY_ALSO_POSTS_TO_FEED,
      });
      const outBuf = designed.buffer;
      if (!designed.designed) console.warn(`social: ${kind} post went out undesigned — ${designed.reason}`);
      const storyUrl = await uploadSocialImage(postId, 0, outBuf, mime);
      uploadedUrls.push(storyUrl);
      media = [{ url: storyUrl, type: "image" }];
      if (designed.feed) {
        const feedUrl = await uploadSocialImage(postId, "feed", designed.feed.buffer, mime);
        uploadedUrls.push(feedUrl);
        artwork = {
          story: { url: storyUrl, width: designed.width, height: designed.height },
          feed: { url: feedUrl, width: designed.feed.width, height: designed.feed.height },
        };
      } else if (format === "story" && STORY_ALSO_POSTS_TO_FEED) {
        console.warn(`social: story ${postId} has no feed render (${designed.feedReason || designed.reason || "undesigned"}) — it will not be twinned onto the feed`);
      }
    }

    // ── THE LINK ─────────────────────────────────────────────────────
    // One product → that product's page. Several → the storefront's front
    // door, NOT the first product's page: a flat-lay caption that links to
    // one of five items sends four out of five interested customers to the
    // wrong thing. There is no "these five products" URL to link to, and
    // inventing one that 404s would be worse than the front door.
    const link = picks.length === 1 ? picks[0].link : SOCIAL_STOREFRONT;
    // ── A STORY HAS NOWHERE TO PUT A CAPTION — ITS FEED TWIN DOES ───────────
    // Meta drops a story's caption (igContainerPayload strips the field for
    // media_type STORIES, and Facebook's story endpoints have no message field
    // at all). Paying for an Anthropic call whose output is discarded on every
    // platform that would receive it is money and a failure point spent on
    // nothing — so a story skips straight to the same plain line the fallback
    // would have produced, without ever calling the model. Not written as
    // `captionSource: "fallback"`: that value means "the model failed", and a
    // story's caption was never asked for one.
    //
    // UNLESS IT IS TWINNED. The same picture now also goes on the feed, where
    // a caption IS shown, so the model is asked for a real one and the twin
    // carries it. The story still carries none — the two records are separate
    // and each is honest about its own surface.
    // A twin needs the feed render. Without one the only picture is the
    // 1080x1920 file, which the feed crops through the wordmark — so no twin.
    const wantsTwin = socialTwin.wantsFeedTwin(format, media, STORY_ALSO_POSTS_TO_FEED)
      && socialTwin.hasFeedArtwork({ artwork });
    const { caption: writtenCaption, source: captionSource, reason: captionReason } =
      format === "story" && !wantsTwin
        ? { caption: socialCaption.fallbackCaption({ kind, products: picks }), source: "not-needed", reason: null }
        : stylistCaption && socialCaption.readCaption(stylistCaption).ok
          // The opus stylist's caption, already scored 8+ for accuracy by the critic.
          ? { caption: socialCaption.readCaption(stylistCaption).caption, source: "stylist", reason: null }
          : await writeSocialCaption({ kind, picks, link, styleNotes: library.notes });
    // The stylist's "why this works" is the caption's last paragraph, unless
    // the stylist wrote the caption itself (the critic scored it as it is).
    const caption = captionSource === "not-needed" || captionSource === "stylist" ? writtenCaption : socialStill.withStylingNote(writtenCaption, look && look.note);
    // ── THE STORY'S OWN CAPTION FIELDS, ALL THREE OF THEM ───────────────────
    // A story keeps the plain line whether or not a caption was written for
    // its twin, because nothing can show a story's caption and putting a
    // model-written one there would be a lie in the queue.
    //
    // captionSource and captionNote have to follow it. Leaving them as the
    // twin's meant the story record read `captionSource: "ai"` next to a
    // caption the model never wrote — and, when the model had failed, carried
    // a captionNote explaining a failure that had nothing to do with it. Three
    // fields describe one caption; they cannot come from two.
    const {
      caption: storyCaption,
      captionSource: storyCaptionSource,
      captionNote: storyCaptionNote,
    } = socialTwin.primaryCaptionFields(format, {
      fallback: socialCaption.fallbackCaption({ kind, products: picks }),
      caption, captionSource, captionNote: captionReason,
    });

    const nowMs = Date.now();
    const record = {
      status,
      kind,
      format,
      media,
      ...(artwork ? { artwork } : {}),
      caption: storyCaption,
      captionSource: storyCaptionSource,
      ...(storyCaptionNote ? { captionNote: storyCaptionNote } : {}),
      link,
      platforms,
      // No slot ⇒ the post is created UNSCHEDULED and, crucially, is
      // reported as such below. It still cannot go out without approval.
      scheduledAt: scheduledAt || null,
      ...(scheduledAt ? {} : { unscheduledReason: "no free posting slot was available" }),
      // BOTH names are stored on the post: `name` is what the storefront and
      // its link use, displayName is what the caption and the on-image
      // labels say. The design layer needs the real one.
      products: picks.map((p) => ({ pid: p.pid, name: p.name, displayName: p.displayName || p.name, handle: p.handle, slot: p.slot || null })),
      style,
      ...(look ? { look: socialStill.lookField(look), stylistCostUSD: +stylistCostUSD.toFixed(6) } : {}),
      engine,
      costUSD: +costUSD.toFixed(6),
      refsUsed: spec.generates ? refsSent : 0,
      generatedBy: "generator",
      signalSource: signal.source,
      signalCoverage: signal.coverage ?? null,
      // Recorded per post: a ranking built on a truncated window is a
      // floor, and the record must say so rather than looking authoritative.
      signalTruncated: signal.pagesTruncated === true,
      createdAt: nowMs,
      updatedAt: nowMs,
      updatedBy,
    };

    // ── THE FEED TWIN ────────────────────────────────────────────────────────
    // A SEPARATE RECORD, not a second surface on this one. The publisher, the
    // queue, the retry budget and the per-platform results all key off one
    // record being one thing that goes to one place; teaching them that a post
    // can be two shapes at once would have touched every one of them. Two
    // records that happen to share an image touch none.
    //
    // It shares: the design (the feed gets its own 1080x1350 render of it, see
    // social-render.cjs — never the 1080x1920 file, which the feed crops),
    // the products, the link, the platforms, and the SLOT. Sharing the slot is
    // the point: "post them both places" means both go out on the same tick,
    // not hours apart. Two records on one timestamp is fine — the publisher
    // takes whatever is due, and nothing here calls claimSlot for the twin, so
    // it never eats a slot the policy wanted for something else.
    //
    // It does NOT share: the caption (a story has none, a feed post shows one),
    // the status history, or the retries. Either can fail, be edited or be
    // thrown away without touching the other.
    //
    // The image is NOT re-uploaded, so the failure cleanup below still has
    // exactly one object to worry about.
    // ── OR THE STORY TWIN, WHICH IS THE SAME MECHANISM TURNED AROUND ─────────
    // A reel also goes out as a story, from the SAME encoded video — the file
    // does not exist yet (ffmpeg lives on the Mac mini, not here), so the twin
    // carries `videoFrom` and the publisher resolves it. See social-twin.cjs.
    //
    // The two twins are mutually exclusive by construction: wantsFeedTwin only
    // fires on a story and wantsStoryTwin only on a reel. Written as an
    // if/else anyway, because "they cannot both be true" is the kind of thing
    // that stays true until someone adds a format.
    const storyTwinWanted = socialTwin.wantsStoryTwin(format, media, REEL_ALSO_POSTS_TO_STORY);
    const twinId = (wantsTwin || storyTwinWanted) ? db.ref(SOCIAL_POSTS_PATH).push().key : null;
    const twin = !twinId
      ? null
      : wantsTwin
        ? socialTwin.buildFeedTwin(record, {
            twinId, storyId: postId, caption, captionSource, captionNote: captionReason,
          })
        : socialTwin.buildStoryTwin(record, {
            twinId, reelId: postId,
            // The reel's model-written caption is NOT copied: nothing can show
            // a story's caption, and a record claiming one it cannot display is
            // the exact lie primaryCaptionFields exists to prevent.
            fallbackCaption: socialCaption.fallbackCaption({ kind, products: picks }),
          });
    // ── THE ALBUM RIDES THE SAME UPDATE ──────────────────────────────────────
    // Merged into the post's own atomic write rather than written after it. A
    // second, later write is a second thing that can fail, and the failure
    // mode is the one that matters: a picture live in the queue with no entry
    // in the permanent album, which nobody notices until they go looking for
    // it months later and it is not there. Both land or neither does.
    //
    // The TWIN contributes nothing here — it shares this picture, and an album
    // that lists every story twice is a library someone has to tidy by hand.
    await db.ref().update({
      ...socialTwin.twinWriteUpdates(SOCIAL_POSTS_PATH, postId, record, twinId, twin),
      ...socialLibrary.libraryWriteUpdates(postId, record, { isTwin: false }),
      // The fit's score and reasons, per post (Junid, 26 Oct).
      ...(fitLogKey && look && look.critic ? { [fitLogKey]: {
        at: Date.now(), kind, postId, theme: look.name, formula: look.key, pids: picks.map((p) => p.pid),
        names: picks.map((p) => p.displayName || p.name), caption: String(caption || "").slice(0, 2200), critic: look.critic,
      } } : {}),
    });

    for (const p of picks) used.add(p.pid);
    return {
      ok: true,
      created: {
        postId, kind, format, products: picks.length, costUSD: +costUSD.toFixed(6), captionSource,
        scheduledAt: scheduledAt || null,
        ...(twinId ? { twinId, twinFormat: wantsTwin ? "feed" : "story" } : {}),
      },
    };
  } catch (err) {
    console.warn(`social: ${kind} failed:`, err && err.message);
    // A 5xx, 402 or 429 made no picture and was not billed, so the unit goes back.
    // Otherwise the autopilot's retries could use up the day's cap on 503s
    // alone. Best-effort: a failed release only leaves the cap one lower.
    if (unitUnspent && socialRecovery.isUnbilledRefusal(err && err.message)) {
      try {
        await db.ref(`social_generation_budget/${saDate || saDateForUsage(Date.now())}/count`)
          .transaction(socialRecovery.releaseGeneration);
      } catch (releaseErr) {
        console.warn("socialBudget: could not release an unbilled unit:", releaseErr && releaseErr.message);
      }
    }
    // Best-effort cleanup of an image that was paid for, uploaded, and then
    // orphaned by a failed record write. A failure here is logged and
    // ignored — an orphan costs pennies of storage; throwing would lose the
    // reason the post failed in the first place.
    for (const url of uploadedUrls) {
      try {
        const objectPath = decodeURIComponent(new URL(url).pathname.split("/o/")[1] || "");
        if (objectPath) await admin.storage().bucket(STORAGE_BUCKET).file(objectPath).delete();
      } catch (cleanupErr) {
        console.warn(`social: could not clean up the orphaned image for ${postId}:`, cleanupErr && cleanupErr.message);
      }
    }
    // costUSD travels with a skip too: a generation that spent $0.134 on the
    // scene and then failed writing the caption or the record still spent
    // that money, and a skip that dropped it would under-report the day's
    // real cost in both the Generate tab's report and the autopilot's ledger.
    return { ok: false, skipped: { kind, format, reason: classifyPhotoError(err && err.message, "nbpro"), costUSD: +costUSD.toFixed(6) } };
  }
}

exports.generateSocialPosts = onCall(
  {
    region: "europe-west1",
    secrets: [geminiApiKey, anthropicApiKey],
    memory: "1GiB",
    timeoutSeconds: 540,
  },
  async (request) => {
    assertAdmin(request);
    const db = admin.database();
    const data = request.data || {};
    const nowMs = Date.now();

    // What to make. `kinds` is a list so one tap can fill a week: ["single",
    // "outfit", "new_arrivals"]. Unknown kinds are refused by name rather than
    // skipped — a typo that silently produces nothing is a support call.
    const wanted = Array.isArray(data.kinds) && data.kinds.length ? data.kinds : ["single"];
    const unknown = wanted.filter((k) => !socialSelect.KIND_KEYS.includes(k));
    if (unknown.length) throw new HttpsError("invalid-argument", `unknown post type(s): ${unknown.join(", ")}`);
    const kinds = wanted.slice(0, SOCIAL_MAX_POSTS);

    // Where the run lands: feed (4:5, still), story (9:16, still, no caption
    // on IG) or reel (9:16, a still here — the video is encoded from it at
    // publish time on the mini, see scripts/social/reel-media.mjs). An absent
    // or unrecognised value is "feed", same as formatOf() in socialCore.js.
    const FORMATS = ["feed", "story", "reel"];
    const format = FORMATS.includes(data.format) ? data.format : "feed";

    // "New arrivals" is a carousel of several EXISTING photographs — that is
    // the one kind this generator does not compose into a single image. A
    // story is one item (Meta has no story carousel) and a reel is one video,
    // so neither can carry it. Refused by name, same as an unknown kind: a
    // request that silently produced nothing is a support call.
    if (format !== "feed" && kinds.includes("new_arrivals")) {
      throw new HttpsError("invalid-argument", `"new arrivals" is a carousel and only makes sense as a feed post — pick feed, or drop it from this run`);
    }

    // Photo policy: house (the painted backdrop) unless white is explicitly
    // asked for. The DEFAULT is in this expression, not in the caller.
    const style = data.style === "white" ? "white" : "house";

    // Which platforms the drafts are proposed for. Junid changes this per post
    // in the queue; this is only the starting position.
    // An empty object is truthy, so `data.platforms ? … : default` turned
    // `platforms: {}` into all-false — a post postBlocker refuses forever,
    // after the image was already paid for. A selection with nothing in it is
    // not a selection; fall back to the default.
    const asked = data.platforms && typeof data.platforms === "object" ? data.platforms : null;
    const anyAsked = asked && ["instagram", "facebook", "tiktok"].some((k) => asked[k] === true);
    const platforms = anyAsked
      ? { instagram: asked.instagram === true, facebook: asked.facebook === true, tiktok: asked.tiktok === true }
      : { instagram: true, facebook: true, tiktok: false };

    const { candidates, styleKit, library, signal } = await loadSocialGenerationContext(db, { nowMs, style });

    // ── 4. Make each post ────────────────────────────────────────────────────
    // Seeded with every product already waiting in the queue: one product,
    // one queue item (owner brief, 2026-10-18).
    const used = new Set();
    for (const st of ["draft", "approved", "posting"]) {
      const snap = await db.ref(SOCIAL_POSTS_PATH).orderByChild("status").equalTo(st).limitToLast(100).once("value");
      for (const pid of socialStill.queuedPids(Object.values(snap.val() || {}))) used.add(pid);
    }
    const created = [];
    const skipped = [];
    let estCostUSD = 0;

    // Slots for the batch, skipping evenings already taken by a post that is
    // still going to be sent. Computed HERE rather than per post so two posts
    // in one run cannot land on the same evening.
    const existingForSlots = [];
    for (const s of ["draft", "approved", "posting"]) {
      const snap = await db.ref(SOCIAL_POSTS_PATH).orderByChild("status").equalTo(s).limitToLast(100).once("value");
      for (const p of Object.values(snap.val() || {})) existingForSlots.push(p);
    }
    const slots = socialScheduleSlots(existingForSlots, kinds.length, nowMs);
    // ── A MISSING SLOT IS NOT AN EMPTY FIELD ─────────────────────────────────
    // `scheduledAt: null` means DUE IMMEDIATELY to the publisher (socialCore
    // isDue), so writing null for the slots that could not be found would send
    // a whole batch out on the next tick — the very failure the horizon fix in
    // nextSlots addressed, re-opened from the server side. If the schedule is
    // genuinely full this far ahead, that is worth SAYING rather than quietly
    // posting everything at once.
    if (slots.length < kinds.length) {
      console.warn(`social: only ${slots.length} free slot(s) for ${kinds.length} post(s) — the rest are not scheduled.`);
    }

    for (const [index, kind] of kinds.entries()) {
      const result = await generateOnePost(db, {
        kind, format, style, platforms, styleKit, library, candidates, used,
        signal, geminiApiKey, status: "draft",
        scheduledAt: slots[index] || null,
        updatedBy: request.auth.uid,
        // ONE budget, shared with the autopilot. A manual run on the morning
        // the cron already spent the day's four must not get four more.
        saDate: saDateForUsage(nowMs),
      });
      if (result.ok) { created.push(result.created); estCostUSD += result.created.costUSD; }
      else { skipped.push(result.skipped); estCostUSD += result.skipped.costUSD || 0; }
    }

    await logReorderUsage(db, saDateForUsage(nowMs), {
      at: nowMs, kind: "generateSocialPosts", by: request.auth.uid,
      postsCreated: created.length, skipped: skipped.length,
      estimatedCostUSD: +estCostUSD.toFixed(4), style,
    });

    return {
      created, skipped,
      estCostUSD: +estCostUSD.toFixed(4),
      candidates: candidates.length,
      signal: {
        source: signal.source,
        coverage: signal.coverage ?? null,
        windowDays: signal.windowDays ?? null,
        truncated: signal.pagesTruncated === true,
      },
      styleRefs: { sent: library.refs.length, inLibrary: library.total },
    };
  }
);

// ── THE DAILY RHYTHM, AUTOMATIC ──────────────────────────────────────────────
// Six generations a day — by default two reels, a photo and three stories —
// with NO human in the loop: "automated or not at all" (owner brief,
// 2026-08-25).
//
// What reaches the accounts is more than what is generated: every story's
// picture is ALSO posted to the feed as its own record, so the default policy
// puts SIX posts on the feed (four photos — the one photo plus three story
// twins — and two reels) and three stories, on Instagram and Facebook both.
// See STORY_ALSO_POSTS_TO_FEED for why the twin reuses the same image and what
// that costs (nothing but a caption). This is the ONE place in the social engine that writes
// status "approved" directly rather than "draft" — everywhere else, nothing
// reaches "approved" without Junid tapping it in the queue.
//
// Nothing else about safety is relaxed for that. What still gates every post
// this writes, unchanged:
//   · the shop-mention refusal and the no-invented-price rule baked into the
//     scene and caption prompts (social-caption.cjs)
//   · house style's refusal to generate ungrounded (no style references)
//   · every stock/liveness/cooldown gate in social-select.cjs buildCandidates
//   · postBlocker() on the Mac mini, immediately before the platform call —
//     the same gate a human-approved post has to pass
// Approval is the one gate this function is trusted to clear itself, because
// everything upstream and downstream of it is exactly as strict as it is for
// a post Junid approved with his thumb.
//
// Runs once, early, at 06:00 SAST — well before the earliest a policy could
// reasonably schedule anything — so a slow generation still finishes before
// anything is due.
//
// WHAT TO MAKE AND WHEN comes from /social_policy (Junid's Policy tab in the
// Social screen), read fresh on every run — see loadSocialPolicy below. These
// are its defaults, used only when nothing has ever been saved there, so the
// autopilot was never depending on that screen existing to run at all.
// ── TWO REELS A DAY, AND NOTHING ELSE GENERATED ──────────────────────────────
// Owner brief, 2026-09-19. Each reel also goes out as a story from the same
// encoded file (REEL_ALSO_POSTS_TO_STORY), so the day is two generations and
// four posts: 2 reels + 2 stories.
//
// THE FEED PHOTO AND THE STANDALONE STORIES ARE NOT DELETED, THEY ARE EMPTY.
// `photos` and `stories` are the same lists they always were and every code
// path behind them is untouched; they simply ask for nothing. Putting a time
// back in either list — here, or in the Policy tab, which is the live config
// and wins over these defaults — turns that slot straight back on with no
// code change and no deploy.
//
// RTDB CANNOT STORE AN EMPTY ARRAY: a saved policy with no photos comes back
// with the key ABSENT, not as []. asRtdbList already reads that as zero, which
// is why "switched off" and "never configured" are distinguishable only by
// whether a /social_policy record exists at all.
//
// 12:00 and 19:00 SAST: lunch, and after supper. The two windows a South
// African audience is actually on a phone rather than at work or in traffic.
// The old 08:00 slot competed with the commute and 18:00 with it in the other
// direction.
//
// ── ONE REEL A DAY SINCE 2026-10-18 ──────────────────────────────────────────
// Owner brief: the day is 1 reel + 1 photo post (socialStillAutopilot), each
// also a story — two generations on a normal day. The 12:00 reel is switched
// OFF, not deleted: the live /social_policy keeps it under
// reels.disabledTimes (["12:00"]), which nothing reads; putting it back in
// reels.times (the Policy tab) turns it on again with no code change and no
// deploy. Every reel code path is untouched.
const DEFAULT_POLICY_TIMES = {
  reels: ["19:00"],
  photos: [],
  stories: [],
};
// A safety ceiling on what a saved policy can ask for, independent of
// whatever the UI itself enforces — the UI is a courtesy, this is the actual
// gate. Five sequential generations already needed the 1800s timeout raised
// from 540s (see below); MAX_ITEMS_PER_DAY keeps a fat-fingered "20 stories a
// day" from turning into a function that can never finish in one run, or a
// real bill nobody meant to authorise. Matches PolicyCard.jsx's own limits.
const MAX_ITEMS_PER_FORMAT = 6;
// 8, not a rounder number: at GEMINI_FETCH_TIMEOUT_MS (180s) worst case per
// item, 8 in a row is 1440s inside the function's own 1800s ceiling, with
// 360s left over for every caption, upload and DB write in the run. 12 would
// have been able to reach 2160s worst case — past the timeout the function
// itself cannot exceed.
const MAX_ITEMS_PER_DAY = 8;
// Kinds worth an unattended run. NOT "new_arrivals" — some days have nothing
// genuinely new, and that would burn a slot on a skip every time. Rotated by
// day (see kindFor below) so the week does not read as identical copies of
// the same shape. Reels and photos rotate through these; every story uses
// "single" directly — a story is glanced at for two seconds, and one hero
// product reads fastest there.
const AUTOPILOT_KINDS = ["single", "pairing", "outfit", "flatlay"];

// ── EVERY STORY ALSO GOES ON THE FEED, AS THE SAME PICTURE ───────────────────
// Owner brief, 2026-08-27: "post all the stories on feeds as well, same picture
// should be posted both places". A story is gone in 24 hours; the picture that
// earned it is worth keeping.
//
// The twin is the same PHOTOGRAPH and the same DESIGN, in its own FILE. Until
// 2026-09-13 it reused the story's 1080x1920 file, on the strength of a 9:16
// feed container being accepted. But the feed shows that file in a 4:5 frame,
// 285 rows off the top and the bottom, and on the 4 Sep NIKE NOCTA post the
// MARATHON wordmark was sliced in half and the web address cropped away.
//
// So the story's layout now lives inside y 345..1575 (social-design.cjs
// SAFE_BAND), and social-render.cjs renders it a second time at a native
// 1080x1350 over the same photograph's central rows. The twin's media is that
// file (artwork.feed); a story without one is not twinned. See
// docs/SOCIAL-SAFE-ZONE.md.
//
// WHAT IT COSTS: nothing extra to generate. One Nano Banana Pro image already
// paid for, composited twice. The twin does add one caption call — a story does not
// need a caption and skips the model entirely, but a feed post shows one, so
// the twin gets a real one. That is a few hundredths of a cent.
//
// WHAT THE DAY LOOKS LIKE with the default policy (2 reels, 1 photo, 3
// stories): six generations, and on the FEED six posts — four photos (the one
// photo plus the three story twins) and two reels — plus three stories. Which
// is why the Policy tab still reads "1 photo": the other three feed photos ARE
// the stories.
// A BUILD-TIME flag, the same convention as SOCIAL_AUTOPILOT_ENABLED and the
// other switches in this file: set STORY_ALSO_POSTS_TO_FEED=false in
// functions/.env and redeploy functions:socialDailyAutopilot and
// functions:generateSocialPosts. It was a bare `true` in the first draft,
// which documented an off switch that did not exist.
//
// KEEP IN STEP WITH socialCore.js's STORY_ALSO_POSTS_TO_FEED, which is what
// the Policy tab reads to describe the day. A test pins the two literals
// together, because a screen that promises feed copies the backend is not
// making is worse than a screen that says nothing.
const STORY_ALSO_POSTS_TO_FEED = process.env.STORY_ALSO_POSTS_TO_FEED !== "false";

// ── EVERY REEL IS ALSO A STORY, FROM THE SAME ENCODED FILE ───────────────────
// Owner brief, 2026-09-19: two reels a day, each one also posted as a story,
// and nothing generated twice. The day is two image generations, two encodes
// — one per reel — and four posts.
//
// It costs NOTHING extra. The picture is paid for once by the reel; the video
// is encoded once on the Mac mini at publish time and the story sends the same
// file (see social-twin.cjs's STORY_TWIN_ROLE and publish.mjs's
// resolveVideoFor). Not even a caption: a story shows none on either platform,
// so the twin never calls the model.
//
// A BUILD-TIME flag, the same convention as STORY_ALSO_POSTS_TO_FEED: set
// REEL_ALSO_POSTS_TO_STORY=false in functions/.env and redeploy
// functions:socialDailyAutopilot and functions:generateSocialPosts.
//
// KEEP IN STEP with socialCore.js's REEL_ALSO_POSTS_TO_STORY, which is what
// the Policy tab reads to describe the day. socialFormat.test.js pins the two
// literals together.
const REEL_ALSO_POSTS_TO_STORY = process.env.REEL_ALSO_POSTS_TO_STORY !== "false";

/**
 * The saved policy, or the built-in defaults if nothing has been saved.
 * Every list is clamped to MAX_ITEMS_PER_FORMAT and the whole thing to
 * MAX_ITEMS_PER_DAY (dropping from the END of whichever list is largest,
 * logged rather than silently trimmed) — the UI enforces the same ceilings,
 * but a record edited by hand or saved before a UI change tightened them
 * must not be trusted past what this function can actually finish in one run.
 */
async function loadSocialPolicy(db) {
  const snap = await db.ref("social_policy").once("value");
  const v = snap.val();
  const raw = v
    ? {
        reels: asRtdbList(v.reels?.times),
        photos: asRtdbList(v.photos?.times),
        stories: asRtdbList(v.stories?.times),
      }
    : DEFAULT_POLICY_TIMES;

  // The count BEFORE any clamping — the number a trim actually has to be
  // measured against, not the post-trim total, which is always equal to
  // itself and would make the warning below dead code.
  const rawTotal = raw.reels.length + raw.photos.length + raw.stories.length;

  const clamped = {};
  for (const key of ["reels", "photos", "stories"]) {
    clamped[key] = raw[key].slice(0, MAX_ITEMS_PER_FORMAT);
  }
  let total = clamped.reels.length + clamped.photos.length + clamped.stories.length;
  // Trim the largest list first if the combined total is still over budget —
  // fair, and it means one runaway format cannot starve the other two down
  // to nothing while staying under its own per-format cap.
  while (total > MAX_ITEMS_PER_DAY) {
    const biggest = ["reels", "photos", "stories"].reduce((a, b) => (clamped[b].length > clamped[a].length ? b : a));
    clamped[biggest].pop();
    total--;
  }
  if (total < rawTotal) {
    console.warn(`socialDailyAutopilot: saved policy asked for ${rawTotal}/day, over MAX_ITEMS_PER_DAY (${MAX_ITEMS_PER_DAY}) and/or MAX_ITEMS_PER_FORMAT (${MAX_ITEMS_PER_FORMAT}) — trimmed to ${total}`);
  }
  // ── TWO DAY CEILINGS, AND THE SMALLER ONE IS THE ONE THAT BITES ───────────
  // MAX_ITEMS_PER_DAY (8) is what one unattended RUN can finish; the budget
  // cap (4) is what the day may PAY for. A policy of six slots is legal by the
  // clamp above, saves cleanly, and then makes four — every day, with the only
  // trace in a skip reason. Said out loud here, and the Policy tab refuses to
  // leave it unsaid too (PolicyCard's MAX_GENERATIONS_PER_DAY mirror).
  if (total > socialBudget.MAX_IMAGE_GENERATIONS_PER_DAY) {
    console.warn(`socialDailyAutopilot: the policy asks for ${total} generations a day but the daily cap is ${socialBudget.MAX_IMAGE_GENERATIONS_PER_DAY} — ${total - socialBudget.MAX_IMAGE_GENERATIONS_PER_DAY} will be skipped every day until one of the two changes`);
  }
  // updatedAt goes with it, so the watchdog does not grade a slot that was
  // already past when the policy was saved (lib/social-health.cjs passedSlots).
  return { ...clamped, updatedAt: Number(v && v.updatedAt) || null };
}

// RTDB cannot store an empty array — a format with zero posts a day is
// written as an absent `times` key, which comes back as `undefined`/`null`
// here, not `[]`. Treated as zero, not as "nothing was ever configured";
// loadSocialPolicy is what decides whether to fall back to the defaults.
function asRtdbList(v) {
  if (Array.isArray(v)) return v;
  if (v && typeof v === "object") return Object.values(v);
  return [];
}

/** "08:00" -> { hour: 8, minute: 0 }. Malformed input falls back to noon
 * rather than throwing — a bad saved value must still produce SOME slot,
 * visibly wrong and fixable in the queue, not a crashed run that makes
 * nothing at all. */
function parseHHMM(s) {
  const m = /^(\d{1,2}):(\d{2})$/.exec(String(s || "").trim());
  if (!m) return { hour: 12, minute: 0 };
  const hour = Math.min(23, Math.max(0, Number(m[1])));
  const minute = Math.min(59, Math.max(0, Number(m[2])));
  return { hour, minute };
}

// SAST is UTC+2 with no DST, so this conversion is a constant everywhere the
// social engine computes a slot from a wall-clock SAST hour. Imported from
// sa-time.cjs — the ONE functions-side source for this number, per its own
// header — rather than copied again, which is exactly the kind of
// duplication that let the Mon/Wed/Sat vs daily-11:00 drift happen (see the
// comment on socialScheduleSlots). socialScheduleSlots below shares
// sastMidnightUtc rather than re-deriving the day-boundary arithmetic too.
const SAST_OFFSET_MS = require("./lib/sa-time.cjs").SAST_OFFSET_MS;
const socialHealth = require("./lib/social-health.cjs");
const { assessSocialDay, alarmMessage } = socialHealth;
const socialTwin = require("./lib/social-twin.cjs");
const socialBudget = require("./lib/social-budget.cjs");
const socialLibrary = require("./lib/social-library.cjs");
const socialRecovery = require("./lib/social-recovery.cjs");
const DAY_MS = 86400000;

/** Midnight SAST of the day `dayOffset` days after `fromMs`, as epoch ms. */
function sastMidnightUtc(fromMs, dayOffset) {
  const startDay = Math.floor((fromMs + SAST_OFFSET_MS) / DAY_MS);
  return (startDay + dayOffset) * DAY_MS - SAST_OFFSET_MS;
}

/**
 * The next occurrence of `hour:minute` SAST at or after `fromMs`, skipping
 * any timestamp already in `taken`.
 *
 * `taken` exists because this is the ONE place scheduledAt is assigned
 * without going through assignSlots' own taken-set: a manual Generate-tab
 * run earlier the same day (Junid can generate a story before 06:00) could
 * otherwise claim the exact same policy timestamp this function independently
 * computes, and the publisher's next tick would send both.
 */
function nextHourSlot(fromMs, hour, minute = 0, taken = new Set()) {
  for (let d = 0; d < 14; d++) {
    const slot = sastMidnightUtc(fromMs, d) + hour * 3600000 + minute * 60000;
    if (slot >= fromMs && !taken.has(slot)) return slot;
  }
  return null;   // exhausted two weeks of the same hour — a bug, not real load
}

// ── THE SKIPS, AS ONE READABLE SENTENCE PER DISTINCT CAUSE ───────────────────
// Six skips for one cause is one line, not six. The count is kept because
// "all six" and "one of six" are different mornings, and the reason is
// already classified by classifyPhotoError, so a Gemini 429 arrives here as
// "AI credits depleted or rate-limited (429) — check Gemini billing" rather
// than a raw HTTP body.
//
// Returns null, never [], when there is nothing to say: RTDB cannot store an
// empty array — it deletes the key — so writing one would leave YESTERDAY'S
// reasons sitting on a run that had none. See the same guard on
// social_health/days reasons.
function summariseSkips(skipped) {
  const byReason = new Map();
  for (const s of skipped || []) {
    const reason = String((s && s.reason) || "skipped").slice(0, 200);
    byReason.set(reason, (byReason.get(reason) || 0) + 1);
  }
  const out = [...byReason.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 6)
    .map(([reason, count]) => (count > 1 ? `${count}x ${reason}` : reason));
  return out.length ? out : null;
}

// ── SAME-DAY RETRY CUTOFFS (10 Nov 2026) ─────────────────────────────────────
// An hour before the earliest slot a run fills. Generation takes about two
// minutes, so an hour is ample, and a retry that started later could see
// nextHourSlot walk that slot into tomorrow and change the posting rhythm.
const RETRY_LEAD_MS = 60 * 60 * 1000;
function dailyRetryCutoffMs(policy, nowMs) {
  const times = [...(policy.reels || []), ...(policy.photos || []), ...(policy.stories || [])];
  let earliest = Infinity;
  for (const t of times) {
    // Strict here: parseHHMM turns a typo into noon, which would set an 11:00 cutoff.
    if (!/^\d{1,2}:\d{2}$/.test(String(t || "").trim())) continue;
    const hm = parseHHMM(t);
    earliest = Math.min(earliest, hm.hour * 60 + hm.minute);
  }
  if (!Number.isFinite(earliest)) return -Infinity;    // no slots: nothing to retry for
  return sastMidnightUtc(nowMs, 0) + earliest * 60000 - RETRY_LEAD_MS;
}
function stillRetryCutoff(nowMs) {
  const hm = parseHHMM(socialStill.STILL_SLOT);
  return hm ? sastMidnightUtc(nowMs, 0) + (hm.hour * 60 + hm.minute) * 60000 - RETRY_LEAD_MS : -Infinity;
}

// ── THE PROVIDER IS BACK: WIN THE DAY BACK, NOBODY RE-RUNS ANYTHING ──────────
// 5–10 Nov 2026 the 06:00 and 07:00 runs were refused by Gemini (prepaid
// credits depleted) and, being finished, would not run again until the next
// morning, whenever the balance was topped up. Every 20 minutes until the
// last cutoff this asks, with one tiny text request, whether Gemini answers.
// While it is still refused (402/429), the probe costs nothing and nothing
// else happens. Once it answers, any run today that made nothing ONLY because
// the provider refused is fired again through its OWN Cloud Scheduler job, so
// it runs with its own memory and timeout, and through its own claim (which
// re-checks everything in a transaction). The posting rhythm does not move:
// the run assigns the same slots it would have at 06:00/07:00.
const SOCIAL_RETRY_JOBS = {
  daily: "firebase-schedule-socialDailyAutopilot-europe-west1",
  still: "firebase-schedule-socialStillAutopilot-europe-west1",
};
async function geminiAnswers(apiKey) {
  // The cheapest call that is refused exactly like an image generation when
  // the balance is dry: a two-token text reply from the lite model.
  const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:generateContent`, {
    method: "POST",
    headers: { "content-type": "application/json", "x-goog-api-key": apiKey },
    body: JSON.stringify({ contents: [{ parts: [{ text: "ok" }] }], generationConfig: { maxOutputTokens: 2 } }),
    signal: AbortSignal.timeout(30000),
  });
  return { ok: res.ok, status: res.status };
}
async function runSchedulerJob(job) {
  const { access_token: token } = await admin.credential.applicationDefault().getAccessToken();
  const project = process.env.GCLOUD_PROJECT || process.env.GCP_PROJECT || "marathon-club";
  const res = await fetch(`https://cloudscheduler.googleapis.com/v1/projects/${project}/locations/europe-west1/jobs/${job}:run`, {
    method: "POST", headers: { authorization: `Bearer ${token}` },
  });
  if (!res.ok) throw new Error(`scheduler ${job}: HTTP ${res.status} ${(await res.text()).slice(0, 200)}`);
}

exports.socialAutopilotRetry = onSchedule(
  {
    schedule: "20,40 7-17 * * *",   // after the 07:00 still has had time to finish; last at 17:40
    timeZone: "Africa/Johannesburg",
    region: "europe-west1",
    secrets: [geminiApiKey],
    memory: "256MiB",
    timeoutSeconds: 120,
  },
  async () => {
    if (!SOCIAL_AUTOPILOT_ENABLED) return;
    const db = admin.database();
    const nowMs = Date.now();
    const saDate = saDateForUsage(nowMs);
    const [daily, still, policy] = await Promise.all([
      db.ref(`social_autopilot_log/${saDate}`).once("value").then((s) => s.val()),
      db.ref(`social_still_log/${saDate}`).once("value").then((s) => s.val()),
      loadSocialPolicy(db),
    ]);
    // Nothing while either run is generating: the still must start AFTER the
    // reel is written, or its "used" scan misses the reel's product (architect review, S3).
    if (socialRecovery.inFlight(daily, nowMs) || socialRecovery.inFlight(still, nowMs)) return;
    // The same test the claim will make, so the probe only runs on a day that needs it.
    const due = [];
    if (socialRecovery.sameDayRetryClaim(daily, { kind: "daily", nowMs, cutoffMs: dailyRetryCutoffMs(policy, nowMs) })) due.push("daily");
    if (socialRecovery.sameDayRetryClaim(still, { kind: "still", nowMs, cutoffMs: stillRetryCutoff(nowMs) })) due.push("still");
    if (!due.length) return;

    let probe;
    try { probe = await geminiAnswers(geminiApiKey.value()); } catch (err) { probe = { ok: false, status: String(err && err.message).slice(0, 60) }; }
    await db.ref(`social_health/retry/${saDate}`).update({ checkedAt: nowMs, due, probe: probe.status });
    if (!probe.ok) {
      // 402/429 is the expected "still refused". Anything else means the probe
      // itself is broken (model renamed, key revoked): recorded so the Mac mini
      // mailer emails it, never silently retrying nothing.
      // A 5xx or a network blip is the provider still down, not a broken probe.
      const broken = Number.isInteger(probe.status) && probe.status >= 400 && probe.status < 500 && probe.status !== 402 && probe.status !== 429;
      await db.ref(`social_health/retry/${saDate}/probeBroken`).set(broken ? String(probe.status) : null);
      console.log(`socialAutopilotRetry ${saDate}: ${due.join("+")} still refused today; Gemini answers ${probe.status}, so not retrying yet`);
      return;
    }
    // ONE run per tick, daily first. The still keeps the reel's products out
    // by scanning today's posts, so it must start after the reel is written;
    // the next tick (20 minutes later) fires it.
    for (const kind of due.slice(0, 1)) {
      try {
        await runSchedulerJob(SOCIAL_RETRY_JOBS[kind]);
        console.warn(`socialAutopilotRetry ${saDate}: Gemini answers again — fired the ${kind} run`);
        await db.ref(`social_health/retry/${saDate}`).update({ [`fired/${kind}`]: nowMs, fireError: null, probeBroken: null });
      } catch (err) {
        console.error(`socialAutopilotRetry ${saDate}: could not fire the ${kind} run: ${err && err.message}`);
        await db.ref(`social_health/retry/${saDate}/fireError`).set(String(err && err.message).slice(0, 300));
      }
    }
  }
);

exports.socialDailyAutopilot = onSchedule(
  {
    schedule: "0 6 * * *",
    timeZone: "Africa/Johannesburg",
    region: "europe-west1",
    secrets: [geminiApiKey, anthropicApiKey],
    memory: "1GiB",
    // Up to MAX_ITEMS_PER_DAY (8) sequential generations, each able to spend
    // — a WORST CASE that the daily budget cap (4) now makes unreachable in
    // practice, since the fifth onward is refused before the Gemini call and
    // returns in milliseconds. Sized for the old worst case anyway: the cap is
    // a constant somebody may raise, and a timeout that only fits the current
    // value of another constant is a trap for whoever raises it.
    // up to GEMINI_FETCH_TIMEOUT_MS (180s) on the Gemini call alone before
    // the rest of its own work — worst case that is 1440s before the LAST
    // caption or upload has even started. 540s (the onCall generator's own
    // ceiling, fine for a human-triggered run of at most 4) was nowhere near
    // enough for this run unattended, back to back. 1800s is the v2
    // onSchedule maximum, and MAX_ITEMS_PER_DAY is sized to fit inside it
    // with real margin — see that constant's own comment.
    timeoutSeconds: 1800,
  },
  async () => {
    if (!SOCIAL_AUTOPILOT_ENABLED) {
      console.log("socialDailyAutopilot: disabled (SOCIAL_AUTOPILOT_ENABLED=false)");
      return;
    }

    const db = admin.database();
    const nowMs = Date.now();
    const saDate = saDateForUsage(nowMs);

    // ── ONE RUN PER DAY, CLAIMED — WITH A STALENESS ESCAPE ────────────────────
    // A Cloud Scheduler retry or a manual re-invoke from the console must not
    // generate the day's content twice — that would double the cost AND
    // double the day's posting volume. The claim IS the write: whichever
    // invocation's transaction sees `cur === null` first proceeds; a retry
    // that lands after it sees the started run and exits.
    //
    // But a claim that never reaches its `catch` — the instance is OOM-killed,
    // or hits a hard platform timeout the try/catch cannot intercept — leaves
    // `startedAt` set with no `finishedAt` forever, and that date's batch is
    // silently lost with nothing to retry it. So a claim with no finishedAt
    // AND older than the function's own timeout (with margin) is treated as
    // abandoned rather than in-progress — the same shape as the WhatsApp
    // outbox's and publish.mjs's own stale-claim reclaims.
    const CLAIM_STALE_MS = 40 * 60 * 1000;   // the 1800s (30 min) timeout above, plus margin
    const claimRef = db.ref(`social_autopilot_log/${saDate}`);
    // A day the provider refused may be run again before its first slot
    // (socialRecovery.sameDayRetryClaim; fired by socialAutopilotRetry).
    const retryCutoffMs = dailyRetryCutoffMs(await loadSocialPolicy(db), nowMs);
    const claim = await claimRef.transaction((cur) => {
      if (cur === null) return { startedAt: nowMs };
      if (!cur.finishedAt && nowMs - Number(cur.startedAt || 0) > CLAIM_STALE_MS) {
        return { startedAt: nowMs, reclaimedFrom: cur.startedAt };
      }
      return socialRecovery.sameDayRetryClaim(cur, { kind: "daily", nowMs, cutoffMs: retryCutoffMs });
    });
    if (!claim.committed) {
      console.log(`socialDailyAutopilot: ${saDate} already ran or is running — skipping`);
      return;
    }
    if (claim.snapshot.val()?.retries) {
      console.warn(`socialDailyAutopilot: ${saDate} retry ${claim.snapshot.val().retries} — the morning run was refused by the provider (${claim.snapshot.val().refusedWith})`);
    }
    if (claim.snapshot.val()?.reclaimedFrom) {
      console.warn(`socialDailyAutopilot: reclaimed an abandoned ${saDate} run started at ${new Date(claim.snapshot.val().reclaimedFrom).toISOString()}`);
    }

    try {
      const style = "house";
      const platforms = { instagram: true, facebook: true, tiktok: false };
      const [{ candidates, styleKit, library, signal }, policy] = await Promise.all([
        loadSocialGenerationContext(db, { nowMs, style }),
        loadSocialPolicy(db),
      ]);
      // Shared across every request so the day's reel and its story never
      // pick the exact same product — see generateOnePost's header.
      const used = new Set();
      // Today's local stylist picks stay out of the other reels: the lookbook
      // (drawn at 07:00) would find its pieces "used", and a single-product
      // post must not take the outfit post's sneaker. The outfit post itself
      // is offered its own pieces back (pickStyledPost).
      try {
        const day = saDateForUsage(nowMs);
        for (const k of ["lookbook", "outfit"]) {
          const rec = (await db.ref(`social_stylist/picks/${day}/${k}`).once("value")).val();
          for (const pid of require("./lib/local-stylist.cjs").pickPids(rec, day)) used.add(pid);
        }
      } catch (err) { console.warn(`socialDailyAutopilot: today's stylist picks unreadable — ${err && err.message}`); }
      const dayIndex = Math.floor(nowMs / 86400000);
      const kindFor = (offset) => AUTOPILOT_KINDS[(dayIndex + offset) % AUTOPILOT_KINDS.length];

      // ── DO NOT DOUBLE-BOOK A SLOT A MANUAL RUN ALREADY TOOK ─────────────────
      // A manual Generate-tab run earlier the same morning (or a previous,
      // reclaimed autopilot attempt on this same date) could already have
      // claimed one of today's policy hours. nextHourSlot walks forward to
      // the next FREE occurrence of that time instead of colliding with it —
      // the same principle assignSlots uses for the daily feed post, applied
      // here because this is the one path that assigns scheduledAt without
      // going through assignSlots itself.
      const existingForSlots = [];
      for (const s of ["draft", "approved", "posting"]) {
        const snap = await db.ref(SOCIAL_POSTS_PATH).orderByChild("status").equalTo(s).limitToLast(100).once("value");
        for (const p of Object.values(snap.val() || {})) existingForSlots.push(p);
      }
      const taken = new Set(existingForSlots.map((p) => Number(p && p.scheduledAt)).filter((n) => Number.isFinite(n)));
      // A product already waiting in the queue is not queued again.
      for (const pid of socialStill.queuedPids(existingForSlots)) used.add(pid);
      const claimSlot = (hhmm) => {
        const { hour, minute } = parseHHMM(hhmm);
        const slot = nextHourSlot(nowMs, hour, minute, taken);
        if (slot) taken.add(slot);   // this run's own requests must not collide with each other either
        return slot;
      };

      // reels and photos rotate through AUTOPILOT_KINDS for variety; every
      // story is "single" — see the constant's own comment for why.
      let kindOffset = 0;
      const requests = [
        ...policy.reels.map((t) => ({ kind: kindFor(kindOffset++), format: "reel", scheduledAt: claimSlot(t) })),
        ...policy.photos.map((t) => ({ kind: kindFor(kindOffset++), format: "feed", scheduledAt: claimSlot(t) })),
        ...policy.stories.map((t) => ({ kind: "single", format: "story", scheduledAt: claimSlot(t) })),
      ];

      const created = [], skipped = [];
      let estCostUSD = 0;
      for (const req of requests) {
        // A 503 is retried and a kind the stock cannot make falls through to
        // the next one — a once-a-day run cannot afford to lose a slot to a
        // bad minute (lib/social-recovery.cjs; 7 Oct lost both reels that way).
        const result = await socialRecovery.generateWithRecovery({
          kind: req.kind, format: req.format, rotation: AUTOPILOT_KINDS,
          // 1500 s of the 1800 s timeout, leaving room for the run record.
          deadlineMs: nowMs + 1500 * 1000,
          sleep: (ms) => new Promise((r) => setTimeout(r, ms)),
          run: (kind) => generateOnePost(db, {
            kind, format: req.format, style, platforms, styleKit, library, candidates, used,
            signal, geminiApiKey, status: "approved", scheduledAt: req.scheduledAt,
            updatedBy: "cron:socialDailyAutopilot",
            saDate,
          }),
        });
        if (result.attempts.length > 1) console.log(`socialDailyAutopilot: ${req.format} slot took ${result.attempts.length} attempts: ${result.attempts.join(" → ")}`);
        if (result.ok) { created.push(result.created); estCostUSD += result.created.costUSD; }
        else { skipped.push(result.skipped); estCostUSD += result.skipped.costUSD || 0; }
      }

      await claimRef.update({
        finishedAt: Date.now(), created: created.length, skipped: skipped.length,
        // Recorded so the day's record shows what actually went into the
        // queue, not just what was generated. socialHealthScan judges the day
        // on `created` — the generations — which is the number that goes to
        // zero when the picture engine is broken.
        feedTwins: created.filter((c) => c.twinFormat === "feed").length,
        // Counted apart from feedTwins because they are different things: a
        // feed twin is a second SURFACE for a picture already paid for, a
        // story twin is a second surface for a VIDEO already encoded. Folding
        // them into one number would make "twins" mean nothing.
        storyTwins: created.filter((c) => c.twinFormat === "story").length,
        estCostUSD: +estCostUSD.toFixed(4),
        // ── WHY IT SKIPPED, IN THE DATABASE, NOT ONLY IN A LOG ───────────────
        // Between 2026-09-13 and 2026-09-19 this run wrote `created: 0,
        // skipped: 6` every morning and nothing else. The REASON — Gemini
        // answering 429 "prepayment credits are depleted" — existed only as a
        // console line in Cloud Logging, which needs a Google identity with
        // logging.viewer to read; the publisher's own service account is
        // refused ("Permission denied for all log views"). So the one field
        // that says what to DO about a dead engine was the one field nobody
        // diagnosing it could reach, and six days of runs looked identical to
        // a day with nothing worth posting.
        //
        // Deduped and bounded: the same reason six times is one entry with a
        // count, so this stays a sentence rather than a transcript.
        skipReasons: summariseSkips(skipped),
      });
      await logReorderUsage(db, saDate, {
        at: nowMs, kind: "socialDailyAutopilot", by: "cron",
        postsCreated: created.length, skipped: skipped.length,
        estimatedCostUSD: +estCostUSD.toFixed(4), style,
      });
      // Twins are counted separately from generations on purpose. `created` is
      // how many pictures were MADE and paid for; twins are how many extra
      // records those pictures also fill. Folding them into one number would
      // make a six-image day read as nine and quietly inflate every cost
      // comparison against it.
      const twins = created.filter((c) => c.twinId).length;
      console.log(`socialDailyAutopilot ${saDate}: ${created.length} made, ${skipped.length} skipped, ${twins} twin(s), ~$${estCostUSD.toFixed(3)}`,
        { created: created.map((c) => `${c.kind}/${c.format}${c.twinFormat ? `+${c.twinFormat}` : ""}`), skipped });
    } catch (err) {
      // The claim must not lie about a run that blew up partway through — a
      // half-finished day (the reel made, the crash before the stories) is
      // still worth recording as failed rather than silently looking done.
      console.error("socialDailyAutopilot failed:", err && err.message);
      await claimRef.update({ finishedAt: Date.now(), error: String(err && err.message).slice(0, 500) });
      throw err;
    }
  }
);

// ── THE DAILY STILL: CURRENT STYLE, AND THE LOOKBOOK ON MON / WED / FRI ──────
// Owner brief + addendum, 2026-10-17; days from 2026-10-18. The day is ONE reel
// and ONE photo post, each also a story. This is the photo post: the Lookbook
// poster on LOOKBOOK_DAYS (default Mon, Wed, Fri), the current designed still
// the other four. Both are one generation and both go out once to the feed
// and once as a story, at STILL_SLOT (15:30 SAST).
//
//   current   generateOnePost(kind "single", format "story"): exactly the
//             call the autopilot makes for a policy story, unmodified, so the
//             current style's prompt and layout are the ones already live.
//   lookbook  functions/lookbook/lookbook.cjs: outfit → hero with the real
//             garments as references → no-text gate → poster in code.
//
// A LOOKBOOK DAY THAT FAILS ANY GATE POSTS THE CURRENT STYLE INSTEAD and
// records why (social_still_log/{saDate}). The next lookbook is the next
// lookbook day and never a retry of this one.
//
// 07:00, not 06:00: the reels' run has a 30-minute ceiling, so by 07:00 it has
// finished or died, and the reels always reach the day's cap first.
//
// SWITCHES (build-time, like every flag in this file; set in functions/.env
// and redeploy functions:socialStillAutopilot and functions:socialHealthScan):
//   LOOKBOOK_ENABLED=false            drop "lookbook": current style every day
//   STILL_FORMATS=["current","lookbook"]  the formats allowed; [] = no daily still
//   LOOKBOOK_DAYS=["mon","wed","fri"] the lookbook's days; current the rest
//   LOOKBOOK_SCENES=["concrete"]      the hero's locations, one per lookbook day in
//                                     turn from Mon 19 Oct 2026; concrete only by
//                                     default since go-live (["concrete","garden"]
//                                     alternates)
const socialLookbook = require("./lib/social-lookbook.cjs");
const socialStill = require("./lib/social-still.cjs");
const LOOKBOOK_ENABLED = process.env.LOOKBOOK_ENABLED !== "false";
const STILL_FORMATS = socialLookbook.parseStillFormats(process.env.STILL_FORMATS, { lookbookEnabled: LOOKBOOK_ENABLED });
const LOOKBOOK_DAYS = socialLookbook.parseLookbookDays(process.env.LOOKBOOK_DAYS);
const LOOKBOOK_SCENES = socialLookbook.parseLookbookScenes(process.env.LOOKBOOK_SCENES);
// A malformed LOOKBOOK_DAYS ("tue,thu") reads as the default; say so in the log.
if (process.env.LOOKBOOK_DAYS && !socialLookbook.isJsonList(process.env.LOOKBOOK_DAYS)) {
  console.warn(`LOOKBOOK_DAYS is not a JSON list (${process.env.LOOKBOOK_DAYS}) — using ${JSON.stringify(LOOKBOOK_DAYS)}`);
}
// Heroes generated before a failed text check falls back to the current
// style. 1 since 2026-10-18 (owner's cap arithmetic: a lookbook-fallback day
// is 3 of 4 = reel + hero + current style). 2 restores "regenerate once".
const LOOKBOOK_HERO_ATTEMPTS = Math.min(2, Math.max(1, Number(process.env.LOOKBOOK_HERO_ATTEMPTS) || 1));

// The lookbook's own write: story + feed twin + album entry + the 14-lookbook
// memory, in ONE update, after its three files are uploaded. A failure removes
// the uploads and is reported as a gate, so the day still falls back.
// social_fit_log/{saDate}/{postId | skip-ms}: one entry per fit the opus
// stylist built, posted or skipped: theme, pieces, final scores, every
// round's scores and reasons, and the cost.
function fitLogEntry(made, nowMs, { postId = null, gate = null, reason = null } = {}) {
  const critic = (made.look && made.look.critic) || (made.critic ? require("./lookbook/fit-agent.cjs").criticRecord(made.critic) : null);
  return {
    at: nowMs, kind: "lookbook", postId, gate, reason: reason ? String(reason).slice(0, 300) : null,
    theme: (made.look && made.look.name) || null, formula: (made.look && made.look.key) || null,
    pids: (made.rows || []).map((r) => r.pid), names: (made.rows || []).map((r) => r.displayName || r.name || r.pid),
    caption: made.caption ? String(made.caption).slice(0, 2200) : null,
    critic,
  };
}

async function writeLookbookPost(db, made, { scheduledAt, nowMs, saDate, platforms }) {
  const postId = db.ref(SOCIAL_POSTS_PATH).push().key;
  const uploaded = [];
  try {
    const up = async (tag, buf) => { const u = await uploadSocialImage(postId, tag, buf, "image/jpeg"); uploaded.push(u); return u; };
    const urls = {
      story: await up("story", made.poster.story.buffer),
      feed: await up("feed", made.poster.feed.buffer),
      master: await up("master", made.poster.master.buffer),
    };
    const picks = made.rows.map((r) => ({ ...r, retailPrice: r.price }));
    const link = SOCIAL_STOREFRONT;
    const storyCaption = socialCaption.fallbackCaption({ kind: "outfit", products: picks });
    const record = socialStill.buildLookbookRecord({
      rows: made.rows, total: made.total, urls, scheduledAt, platforms,
      engine: made.engine, costUSD: made.costUSD, nowMs, link, storyCaption,
      masterSize: made.poster.master, scene: made.scene, look: made.look,
    });
    // Which house model wears it (Junid, 30 Oct: three in rotation).
    if (made.model) record.model = { slot: made.model.slot, candidate: made.model.candidate };
    // The feed shows a caption, so the twin gets a real one, written by the
    // same caption call every other feed post uses. A failure falls back to
    // the plain line and never loses the poster. The stylist's note ("why
    // this works") is its last paragraph.
    // Since 26 Oct the opus stylist writes the caption and the critic has
    // already scored it against the photos (caption accuracy 8+), so it is
    // used as it is: no second writer, no note appended that nobody checked.
    const fromStylist = made.caption ? socialCaption.readCaption(made.caption) : null;
    const written = fromStylist && fromStylist.ok
      ? { caption: fromStylist.caption, source: "stylist", reason: null }
      : await writeSocialCaption({ kind: "outfit", picks, link, styleNotes: [] });
    const caption = written.source === "stylist" ? written.caption : socialStill.withStylingNote(written.caption, made.look && made.look.note);
    const { source, reason } = written;
    const twinId = STORY_ALSO_POSTS_TO_FEED ? db.ref(SOCIAL_POSTS_PATH).push().key : null;
    const twin = twinId
      ? socialTwin.buildFeedTwin(record, { twinId, storyId: postId, caption, captionSource: source, captionNote: reason })
      : null;
    await db.ref().update({
      ...socialTwin.twinWriteUpdates(SOCIAL_POSTS_PATH, postId, record, twinId, twin),
      ...socialLibrary.libraryWriteUpdates(postId, record, { isTwin: false }),
      [`social_lookbook/history/${saDate}`]: socialLookbook.historyEntry(made.rows, nowMs, made.look),
      // The rotation moves on only when a lookbook is actually written.
      ...(made.model ? { "social_lookbook/modelRotation": { last: made.model.slot, at: nowMs, postId } } : {}),
      // The fit's score and reasons, per post (Junid, 26 Oct).
      ...(made.look && made.look.critic ? { [`social_fit_log/${saDate}/${postId}`]: fitLogEntry(made, nowMs, { postId }) } : {}),
    });
    return { ok: true, postId, twinId };
  } catch (err) {
    for (const url of uploaded) {
      try {
        const objectPath = decodeURIComponent(new URL(url).pathname.split("/o/")[1] || "");
        if (objectPath) await admin.storage().bucket(STORAGE_BUCKET).file(objectPath).delete();
      } catch { /* an orphan costs pennies; the reason below matters more */ }
    }
    return { ok: false, reason: `the poster could not be saved: ${String(err && err.message).slice(0, 160)}` };
  }
}

// ── THE PUBLISHER'S HEARTBEAT AND REVIVE, FOR THE SOCIAL CARD ────────────────
// The live RTDB rules have no client rule for social_health, so the card's
// direct read of social_health/publisher/lastTickAt was refused and shown as
// "No heartbeat recorded yet" while the mini ticked every two minutes
// (2026-10-18). database.rules.json is not touched; the card asks here
// instead. Two actions, nothing else reachable:
//   status  → { lastTickAt, capabilities } from social_health/publisher
//   revive  → social_health/revive.requestedAt, which the mini's watchdog
//             (scripts/social/revive-check.mjs) polls every two minutes
exports.socialPublisher = onCall(
  { region: "europe-west1", memory: "256MiB", timeoutSeconds: 30 },
  async (request) => {
    assertAdmin(request);
    const db = admin.database();
    const action = request.data && request.data.action;
    if (action === "status") {
      const v = (await db.ref("social_health/publisher").once("value")).val() || {};
      const t = Number(v.lastTickAt);
      return { lastTickAt: Number.isFinite(t) && t > 0 ? t : null, capabilities: v.capabilities || null };
    }
    if (action === "revive") {
      await db.ref("social_health/revive").update({ requestedAt: Date.now(), requestedBy: request.auth.uid || null });
      return { ok: true };
    }
    throw new HttpsError("invalid-argument", "action must be status or revive");
  }
);

exports.socialStillAutopilot = onSchedule(
  {
    schedule: "0 7 * * *",
    timeZone: "Africa/Johannesburg",
    region: "europe-west1",
    secrets: [geminiApiKey, anthropicApiKey],
    // The cut-out model (onnxruntime, loaded only here) needs the headroom;
    // cut-outs also run one at a time (lookbook.cjs).
    memory: "4GiB",
    // Lookbook (up to LOOKBOOK_HERO_ATTEMPTS generations at 180 s, two vision calls, six
    // cut-outs) then, on a failed gate, the current style with its own 503
    // retries. 1800 s is the v2 onSchedule maximum.
    timeoutSeconds: 1800,
  },
  async () => {
    if (!SOCIAL_AUTOPILOT_ENABLED) { console.log("socialStillAutopilot: disabled (SOCIAL_AUTOPILOT_ENABLED=false)"); return; }
    const db = admin.database();
    const nowMs = Date.now();
    const saDate = saDateForUsage(nowMs);
    const logRef = db.ref(`social_still_log/${saDate}`);
    if (!STILL_FORMATS.length) {
      await logRef.update({ checkedAt: nowMs, off: true });
      console.log("socialStillAutopilot: STILL_FORMATS is empty — no daily still");
      return;
    }

    // One run per day, claimed, with the same staleness escape as the reels.
    const stillRetryCutoffMs = stillRetryCutoff(nowMs);
    const claim = await logRef.transaction((cur) => {
      if (cur === null) return { startedAt: nowMs };
      if (!cur.finishedAt && nowMs - Number(cur.startedAt || 0) > 40 * 60 * 1000) return { startedAt: nowMs, reclaimedFrom: cur.startedAt };
      // A day the provider refused may be run again before 14:30 (socialAutopilotRetry).
      return socialRecovery.sameDayRetryClaim(cur, { kind: "still", nowMs, cutoffMs: stillRetryCutoffMs });
    });
    if (!claim.committed) { console.log(`socialStillAutopilot: ${saDate} already ran or is running — skipping`); return; }

    try {
      // ── WHICH FORMAT TODAY ─────────────────────────────────────────────
      // By weekday (LOOKBOOK_DAYS), so a reclaimed run reads the same answer
      // and a missed day never shifts the week. Recorded for the health scan.
      // The house models (lookbook/house-models.cjs): makeLookbook refuses
      // (gate "models") until Junid has approved them, and the day posts the
      // current style instead. Their 24-hour auto-pick runs on the Mac mini
      // (scripts/social/house-models.mjs --auto), which also tells him.
      const planned = socialLookbook.plannedStillFormat(saDate, STILL_FORMATS, LOOKBOOK_DAYS) || "current";
      await db.ref("social_lookbook/rotation").set({ lastDate: saDate, format: planned, by: "LOOKBOOK_DAYS" });
      await logRef.update({ planned, day: socialLookbook.weekdayOf(saDate) });

      // ── TODAY'S REEL PRODUCTS STAY OUT, AND THE SLOT IS CLAIMED ────────
      const recent = (await db.ref(SOCIAL_POSTS_PATH).orderByKey()
        .startAt(socialHealth.pushKeyPrefixForMs(sastMidnightUtc(nowMs, 0))).once("value")).val() || {};
      const used = new Set();
      for (const p of Object.values(recent)) if (p && p.status !== "sample") for (const x of p.products || []) if (x && x.pid) used.add(x.pid);
      // A reclaimed run must not post the day's still twice: a crash after the
      // post was written and before the log recorded it leaves the post here.
      const already = Object.entries(recent).find(([, p]) => p && p.updatedBy === "cron:socialStillAutopilot" && !p.twinOf);
      if (already) {
        await logRef.update({ finishedAt: Date.now(), posted: already[1].kind === "lookbook" ? "lookbook" : "current", postId: already[0], reclaimNote: "the still was already in the queue" });
        console.log(`socialStillAutopilot ${saDate}: ${already[0]} is already today's still — not posting again`);
        return;
      }
      const taken = new Set();
      for (const st of ["draft", "approved", "posting"]) {
        const snap = await db.ref(SOCIAL_POSTS_PATH).orderByChild("status").equalTo(st).limitToLast(100).once("value");
        const pending = Object.values(snap.val() || {});
        for (const p of pending) { const n = Number(p && p.scheduledAt); if (Number.isFinite(n)) taken.add(n); }
        // Nor anything already waiting in the queue (one product, one item).
        for (const pid of socialStill.queuedPids(pending)) used.add(pid);
      }
      const { hour, minute } = parseHHMM(socialStill.STILL_SLOT);
      const scheduledAt = nextHourSlot(nowMs, hour, minute, taken);
      const platforms = { instagram: true, facebook: true, tiktok: false };

      let costUSD = 0, gate = null, reason = null;
      if (planned === "lookbook") {
        // Required here, not at the top: the renderer brings fontkit and the
        // cut-out model, and no other function in this file should load them.
        const { makeLookbook } = require("./lookbook/lookbook.cjs");
        const { engines: lookbookEngines } = require("./lookbook/engines.cjs");
        // ANY throw in the lookbook is a failed gate, never a lost day: the
        // current style below still runs (architect review, B2).
        let made;
        try {
          made = await makeLookbook(db, lookbookEngines({
            db, saDate, bucket: admin.storage().bucket(STORAGE_BUCKET),
            geminiApiKey: geminiApiKey.value(),
            anthropicApiKey: anthropicApiKey.value(),
            visionModel: CHAT_MODEL,
            fetchImage: fetchImageBuffer, Anthropic,
            log: (m) => console.log(m),
            // No second hero after 15 minutes: the fallback needs the rest.
            deadlineMs: nowMs + 900 * 1000,
          }), { nowMs, used, maxAttempts: LOOKBOOK_HERO_ATTEMPTS, scene: socialLookbook.sceneFor(saDate, LOOKBOOK_SCENES, LOOKBOOK_DAYS) });
        } catch (err) {
          made = { ok: false, gate: "error", reason: `the lookbook threw: ${String(err && err.message).slice(0, 160)}`, costUSD: 0 };
        }
        costUSD += made.costUSD || 0;
        if (made.ok) {
          const w = await writeLookbookPost(db, made, { scheduledAt, nowMs, saDate, platforms });
          if (w.ok) {
            await logRef.update(socialStill.stillLogEntry({
              planned, posted: "lookbook", costUSD, postId: w.postId, twinId: w.twinId, scheduledAt,
              rows: made.rows.length, total: made.total.value, nowMs: Date.now(),
              scene: made.scene, thumbCostUSD: made.thumbCostUSD,
              look: made.look, stylistCostUSD: made.stylistCostUSD,
            }));
            // The hero as drawn: its native size, and whether the 85% crop ran
            // (it needs the located head and shoes; without them the prompt's
            // framing stands). Read by the go-live checks.
            await logRef.update({ heroSize: made.heroSize || null, heroFramed: Boolean(made.body) });
            await logReorderUsage(db, saDate, { at: nowMs, kind: "socialStillAutopilot", by: "cron", format: "lookbook", estimatedCostUSD: +costUSD.toFixed(4) });
            console.log(`socialStillAutopilot ${saDate}: lookbook posted (${made.rows.length} rows, ${made.total.text}, ~$${costUSD.toFixed(3)})`);
            return;
          }
          gate = "save"; reason = w.reason;
        } else {
          gate = made.gate; reason = made.reason;
          // A fit the critic would not pass is logged too: what was tried and why it was skipped.
          if (made.critic) {
            try { await db.ref(`social_fit_log/${saDate}/skip-${Date.now()}`).set(fitLogEntry(made, Date.now(), { gate, reason })); } catch (e) { console.warn(`socialStillAutopilot: the fit log could not be written: ${e && e.message}`); }
          }
        }
        console.warn(`socialStillAutopilot ${saDate}: lookbook failed the ${gate} gate — posting the current style instead: ${reason}`);
      }

      // ── THE CURRENT STYLE: today's plan, or the lookbook's fallback ─────
      const style = "house";
      const { candidates, styleKit, library, signal } = await loadSocialGenerationContext(db, { nowMs, style });
      const result = await socialRecovery.generateWithRecovery({
        kind: "single", format: "story", rotation: AUTOPILOT_KINDS,
        deadlineMs: nowMs + 1500 * 1000,
        sleep: (ms) => new Promise((r) => setTimeout(r, ms)),
        run: (kind) => generateOnePost(db, {
          kind, format: "story", style, platforms, styleKit, library, candidates, used,
          signal, geminiApiKey, status: "approved", scheduledAt,
          updatedBy: "cron:socialStillAutopilot", saDate,
        }),
      });
      costUSD += result.ok ? result.created.costUSD : (result.skipped.costUSD || 0);
      await logRef.update(socialStill.stillLogEntry({
        planned, posted: result.ok ? "current" : null, gate,
        reason: result.ok ? reason : [reason, `the current style also failed: ${result.skipped.reason}`].filter(Boolean).join(" — "),
        costUSD, postId: result.ok ? result.created.postId : null, twinId: result.ok ? result.created.twinId : null,
        scheduledAt, nowMs: Date.now(),
      }));
      await logReorderUsage(db, saDate, { at: nowMs, kind: "socialStillAutopilot", by: "cron", format: result.ok ? "current" : "none", fallback: planned === "lookbook", estimatedCostUSD: +costUSD.toFixed(4) });
      console.log(`socialStillAutopilot ${saDate}: planned ${planned}, posted ${result.ok ? "current" : "NOTHING"}${gate ? ` (lookbook ${gate}: ${reason})` : ""}, ~$${costUSD.toFixed(3)}`);
    } catch (err) {
      console.error("socialStillAutopilot failed:", err && err.message);
      await logRef.update({ finishedAt: Date.now(), error: String(err && err.message).slice(0, 500) });
      throw err;
    }
  }
);

// ── THE WATCHDOG: A QUIET DAY MUST NOT BE ABLE TO PASS UNNOTICED ─────────────
//
// Everything above this line reports its own failures honestly, and on
// 2026-08-27 that was not enough. The autopilot fired on time, the Meta token
// was valid, the launchd agent on the Mac mini ticked every two minutes all
// day, no post was marked failed — and the day's reel and its three stories
// were never made, because Gemini answered 429 "prepayment credits are
// depleted" six times into a log nobody was reading. The only way to find out
// was to go and look.
//
// This function is the thing that looks. The judgement lives in
// lib/social-health.cjs, which is pure and replays that exact day in its
// tests; this is only the reading and the shouting.
//
// HOW THE ALARM ACTUALLY REACHES A PHONE. It is the console.error below, with
// the literal marker SOCIAL_ENGINE_ALARM. A Cloud Monitoring log-based alert
// policy matches that marker and emails junidmoh@gmail.com — no Meta template
// to get approved, no app to open, no device permission to grant, and no
// credential this project did not already have. Google operates the delivery,
// which matters: an alarm that runs on the same machinery as the thing it
// watches is not an alarm. The policy is created by
// scripts/social/install-social-alarm.mjs and is asserted, live, by
// --verify in that script.
//
// THE MARKER IS LOAD-BEARING. Renaming the string below without updating the
// alert policy silently disconnects the alarm and leaves every green check in
// place — exactly the failure this whole function exists to prevent. The
// installer's --verify is what pins the two together.
//
// WHY HOURLY, not once at the end of the day: the heartbeat check catches a
// dead publisher BEFORE the day is lost, and a stoppage found at 09:25 can
// still be fixed in time for the 11:00 slot. The day's record carries the
// signature of what was last alerted on, so sixteen runs produce one email —
// and a second one only if the day gets worse.
exports.socialHealthScan = onSchedule(
  {
    // Off-minutes, clear of every other scheduler's :00 rush. Every fifteen
    // minutes (was hourly at :25) so that a missed slot pages within 35
    // minutes of its time: the 20 minute grace plus at most one interval.
    // 07:10 to 23:55, so any slot up to about 23:35 is graded the same day.
    // Each run reads a bounded three-week key range, so the cost is small.
    schedule: "10,25,40,55 7-23 * * *",
    timeZone: "Africa/Johannesburg",
    region: "europe-west1",
    memory: "256MiB",
    timeoutSeconds: 120,
  },
  async () => {
    const db = admin.database();
    const nowMs = Date.now();
    const saDate = saDateForUsage(nowMs);

    // GENERATION IS NEVER AUTOMATIC (Junid, 30 Nov 2026): with the social engines off by his decision there is
    // nothing owed, so the day is recorded as switched off — never an outage, never a page.
    if (!AUTO_IMAGE_GENERATION) {
      await db.ref(`social_health/days/${saDate}`).update({
        checkedAt: nowMs, ok: true, severity: "off", outage: false,
        reasons: ["the social autopilot is switched off by Junid (30 Nov 2026): images are made only on his tap"], counts: null, still: null,
      });
      console.log(`socialHealthScan ${saDate}: off by policy (AUTO_IMAGE_GENERATION=false)`);
      return;
    }

    // The still's last five days, by key: today's record plus enough history
    // to find the previous lookbook day. Bounded.
    const stillFrom = saDateForUsage(nowMs - 4 * DAY_MS);
    const [policy, logSnap, postsSnap, tickSnap, stillSnap] = await Promise.all([
      loadSocialPolicy(db),
      db.ref(`social_autopilot_log/${saDate}`).once("value"),
      // BOUNDED, by key range: every post CREATED in the last three weeks.
      // This was a whole-node read, 16 times a day on a node that only grows.
      // Push keys sort by creation time, so a startAt on the key prefix for
      // three weeks ago is a window that needs no .indexOn rule. /social_posts
      // has none, so an orderByChild query would download the whole node
      // anyway. Three weeks covers every check: today's slots, today's
      // landings, and anything still approved or failed that is recent enough
      // to act on (see SCAN_WINDOW_MS in lib/social-health.cjs).
      db.ref(SOCIAL_POSTS_PATH).orderByKey()
        .startAt(socialHealth.pushKeyPrefixForMs(nowMs - socialHealth.SCAN_WINDOW_MS)).once("value"),
      db.ref("social_health/publisher/lastTickAt").once("value"),
      db.ref("social_still_log").orderByKey().startAt(stillFrom).limitToLast(5).once("value"),
    ]);

    const posts = Object.entries(postsSnap.val() || {}).map(([id, p]) => ({ id, ...(p || {}) }));
    const stillLogs = stillSnap.val() || {};
    const verdict = assessSocialDay({
      nowMs,
      policy,
      autopilotLog: logSnap.val(),
      posts,
      publisherTickAt: tickSnap.val() ?? null,
      // The generator's off switch is compiled into this same build, so the
      // watchdog can say "switched off" rather than "no record of running".
      autopilotEnabled: SOCIAL_AUTOPILOT_ENABLED,
      // ── THE OBLIGATION FOLLOWS THE TWINS ─────────────────────────────────
      // Two reel slots owe two reels AND two stories, because each reel is
      // also posted as a story from the same encoded file. Passed in rather
      // than re-derived inside the assessor, which is pure and has no
      // business reading process.env — and passed as the LIVE flags, so
      // switching a twin off in functions/.env cannot leave the watchdog
      // alarming for the day about posts nobody is making any more.
      twins: {
        reelAlsoPostsToStory: REEL_ALSO_POSTS_TO_STORY,
        storyAlsoPostsToFeed: STORY_ALSO_POSTS_TO_FEED,
      },
      // The daily still: owed at STILL_SLOT whenever STILL_FORMATS is not
      // empty, and reported per day with its format and any fallback.
      still: {
        enabled: SOCIAL_AUTOPILOT_ENABLED && STILL_FORMATS.length > 0,
        slot: socialStill.STILL_SLOT,
        log: stillLogs[saDate] || null,
        recent: stillLogs,
      },
      // Exactly one reel and one photo post a day (owner brief, 2026-10-18).
      rhythm: { reels: 1, stills: 1 },
    });

    // The record is written on EVERY run, healthy or not. A watchdog that only
    // writes when it is unhappy is indistinguishable from a watchdog that has
    // stopped running.
    //
    // `reasons` is written as an explicit null when there are none. RTDB
    // cannot store an empty array — it drops the key — and update() does not
    // remove keys it is not given, so a day that went bad at 09:25 and
    // RECOVERED by 11:25 would have kept its stale reasons sitting under
    // `ok: true`. A record that contradicts itself is worse than no record.
    await db.ref(`social_health/days/${saDate}`).update({
      checkedAt: nowMs,
      ok: verdict.ok,
      severity: verdict.severity,
      // Junid's quiet rule (26 Nov 2026): the narrow "engine is down" verdict
      // that alone pages (here and in the mini's social-alarm-mail).
      outage: verdict.outage === true,
      reasons: verdict.reasons.length ? verdict.reasons : null,
      counts: verdict.counts,
      // Which still posted today and whether the lookbook fell back. An
      // explicit null, for the same reason as `reasons` above.
      still: verdict.still || null,
    });

    if (verdict.ok) {
      console.log(`socialHealthScan ${saDate}: ok`, verdict.counts);
      return;
    }

    // ── ONLY "DOWN" REACHES A PHONE ──────────────────────────────────────────
    // Owner, 2026-08-31: "the alert should only come when the system is down".
    // He was right, and the reason is instructive: ONE post failed its
    // Instagram leg on 28 August — Facebook took it, Instagram's media
    // container had expired — and it can never succeed, because the container
    // is gone. It sat in `failed`, so every day since, a healthy engine that
    // generated and published everything it owed still produced
    // `degraded · 1 post(s) are in failed` and mailed him about it.
    //
    // An alarm that fires on a known, unfixable, three-day-old backlog item is
    // an alarm that teaches you to ignore alarms — and the next one it sends
    // will be the real outage nobody opens.
    //
    // So DEGRADED is recorded and shown, but does not page. Only SILENT does:
    // nothing published when something was owed, or the publisher stopped
    // ticking. That is the shape of "down", and it is the shape that was
    // actually happening at 01:16 this morning when the publisher stalled for
    // 625 minutes and nothing on this earth would have told him.
    // JUNID'S QUIET RULE (26 Nov 2026): narrower still — only an OUTAGE
    // (publisher stopped, nothing published, generator down) pages. A missed
    // slot or a short surface is one item, recorded above, not paged.
    if (!verdict.outage) {
      console.log(`socialHealthScan ${saDate}: ${verdict.severity} (not paging — not an outage)`, verdict.reasons);
      return;
    }

    // ── ALERT ONCE PER DISTINCT PROBLEM, NOT ONCE PER RUN ────────────────────
    // The signature is severity plus the reasons themselves, so sixteen runs
    // over one bad day send one email — but a day that gets WORSE (the
    // publisher dies at 14:00 on top of a generator that failed at 06:00)
    // changes the signature and sends a second one, which is the whole point.
    // JSON, not a joined string. One of the reasons quotes
    // autopilotLog.error verbatim, so a "|" anywhere in a Gemini or Meta error
    // message could make two DIFFERENT reason lists join to the same
    // signature — and a newly appeared failure would then match the stored one
    // and suppress its own alarm. A delimiter that can appear in the data is
    // not a delimiter.
    const signature = JSON.stringify({ severity: verdict.severity, reasons: verdict.reasons });
    // alertedSignature and alertedAt are deliberately NOT cleared when a day
    // recovers. They record what was already sent, and clearing them would let
    // the same problem re-alert if it came back the same day.
    const alerted = (await db.ref(`social_health/days/${saDate}/alertedSignature`).once("value")).val();
    if (alerted === signature) {
      console.log(`socialHealthScan ${saDate}: still ${verdict.severity}, already alerted`);
      return;
    }

    // THE MARKER. See the header — an alert policy matches this literal.
    console.error(`SOCIAL_ENGINE_ALARM ${alarmMessage(verdict)}`);

    await db.ref(`social_health/days/${saDate}`).update({
      alertedSignature: signature,
      alertedAt: nowMs,
    });
  }
);

// The daily feed slot, as the queue and the publisher understand it: every
// day at 11:00 SAST. A deliberate twin of nextSlots / assignSlots in
// src/components/social/socialCore.js — the browser shows the dates and this
// writes them, and social-select.test.cjs pins the two to the same answers.
// SAST is UTC+2 with no DST, so the conversion is a constant.
//
// This used to be Monday/Wednesday/Saturday at 18:00 and was left behind when
// socialCore.js moved to a daily 11:00 cadence (2026-08-24) — the two copies
// drifted silently until the pinning test below caught it. A generated draft
// was landing on the OLD three-a-week days while the queue and the publisher
// had already moved to "every day", so new drafts sat unscheduled for up to
// four days past what the queue showed as due.
function socialScheduleSlots(existingPosts, count, fromMs) {
  const HOUR = 11;
  const taken = new Set((existingPosts || [])
    .map((p) => Number(p && p.scheduledAt)).filter((n) => Number.isFinite(n)));
  const out = [];
  // The horizon is derived from how many slots are wanted, not fixed — see
  // nextSlots in socialCore.js for why a flat 28-day walk silently capped at
  // twelve and turned the overflow into "post immediately".
  const wanted = count + taken.size + 4;
  const horizon = Math.min(366, wanted + 14);
  for (let d = 0; d < horizon && out.length < count; d++) {
    const slot = sastMidnightUtc(fromMs, d) + HOUR * 3600000;
    if (slot < fromMs || taken.has(slot)) continue;
    out.push(slot);
  }
  return out;
}

// The usage ledger is keyed by SA calendar date, like every other entry in it.
const saDateForUsage = (ms) => require("./lib/sa-time.cjs").saDateStringFromMs(ms);

// ─── OFFLINE MIRROR — the change log every device reads ──────────────────────
// One trigger per mutable mirrored node appends a tiny pointer record to
// /mirror_changes; a daily census publishes row counts to /mirror_counts so a
// dropped invocation self-heals instead of drifting for ever; a daily sweep
// holds the log to thirty days. Design and the rule to paste:
// docs/store-offline-mirror.md. Deploy scoped by name — the full list is
// printed by `node scripts/print-mirror-deploy.mjs`.
{
  const mirror = require("./mirrorChanges/mirrorChanges.js");
  for (const name of Object.keys(mirror)) {
    // The underscore-prefixed exports are the pure helpers the node:test suite
    // imports. They are not functions and must never be deployed as any.
    if (name.startsWith("_")) continue;
    exports[name] = mirror[name];
  }
}

// ─── INSIGHTS ROLLUP SWEEP ───────────────────────────────────────────────────
//
// Writes one node per finished SA day at /insights_rollup/days/{date}, holding
// that day's /insights_log rows dictionary-encoded — about a fifth of the bytes
// (measured: 338,270 -> 72,439 on 2026-09-18). The Insights, Customers and
// Admin screens read the days their window needs instead of the whole 35.99 MB
// node, and read today live and bounded because today is still being written.
//
// Every read the sweep makes is bounded, even though the Admin SDK bypasses
// the rules that would insist on it: this project's largest bill is database
// egress, and a server-side once("value") costs the same 35.99 MB a browser's
// does.
//
// All the logic is in functions/insightsRollup/builder.cjs and is unit-tested
// against a fake database that actually honours key ranges and page limits.
// This is the wiring.
//
// FOUR TIMES A DAY. A rebuild is idempotent and the sweep is cheap — one short
// page of what is new, plus two or three day rebuilds — so the cadence is set
// by how soon a finished day should appear rather than by cost. 00:20 SA closes
// yesterday twenty minutes after midnight; the other three catch late writes.
//
//   firebase deploy --only functions:insightsRollupSweep
const { runSweep: _runInsightsRollupSweep } = require("./insightsRollup/builder.cjs");
const { makeIo: _insightsRollupIo } = require("./insightsRollup/io.cjs");

exports.insightsRollupSweep = onSchedule(
  {
    schedule: "20 0,7,13,19 * * *",
    timeZone: "Africa/Johannesburg",
    region: "europe-west1",
    memory: "512MiB",
    timeoutSeconds: 540,
    // ONE at a time. Two overlapping sweeps would write identical bytes (a day
    // node is a pure function of its day), so this is belt and braces rather
    // than the correctness story — but there is no reason to pay twice.
    maxInstances: 1,
  },
  async () => {
    const db = admin.database();
    const res = await _runInsightsRollupSweep({
      io: _insightsRollupIo(db),
      nowMs: Date.now(),
      log: (m) => console.log(m),
    });
    console.log(
      `insightsRollupSweep: built ${res.dates.length} day(s), ${res.rows} rows` +
      (res.late ? `, ${res.late} late row(s) bucketed` : "") +
      (res.truncated ? " — CATCH-UP TRUNCATED, another run is needed" : ""),
    );
    // A refused cursor advance is not a no-op to log and move on from. The day
    // nodes landed — they are recomputations — but this run's rows were NOT
    // folded into the counter the Insights sidebar reads, and the next run
    // starts from the same place. Returning normally would make a run that
    // never advances look exactly like a quiet day, for ever. (CodeRabbit.)
    if (res.advanced === false) {
      throw new Error(
        "insightsRollupSweep: the cursor advance was refused — the counter did not move. " +
        "Either another writer moved it (a backfill?), or the transaction is failing.",
      );
    }
  },
);

// ─── POPULAR SNEAKERS — the assistant view's "Popular this week" row ──────────
// Monday 01:10 SA, after the 00:20 rollup has closed Sunday.
//   firebase deploy --only functions:popularSneakersWeekly
const { buildPopular: _buildPopularSneakers } = require("./popularSneakers/core.cjs");

exports.popularSneakersWeekly = onSchedule(
  {
    schedule: "10 1 * * 1",
    timeZone: "Africa/Johannesburg",
    region: "europe-west1",
    memory: "256MiB",
    timeoutSeconds: 120,
    maxInstances: 1,
    retryCount: 3,
  },
  async () => {
    const res = await _buildPopularSneakers({ db: admin.database(), nowMs: Date.now() });
    console.log(`popularSneakersWeekly: ${res.count} sneaker(s) from ${res.days} day(s), written=${res.written}`);
  },
);

// ─── NEW ARRIVALS — upload → card → Approve (the Mac mini does the rest) ─────
// An upload lands in the card's New tab (newArrivalsEnqueue, keyed on the
// upload form's own createdBy stamp); the card reads and writes only through
// the three callables, so /new_arrivals needs no client rule. Contract and
// statuses: functions/newArrivals/core.cjs and docs/NEW-ARRIVALS.md.
//   firebase deploy --only functions:newArrivalsEnqueue,functions:newArrivalsList,functions:newArrivalsApprove,functions:newArrivalsRetry,functions:newArrivalsGenerate,functions:newArrivalsSkip,functions:newArrivalsRestore,functions:newArrivalsReject,functions:newArrivalsSelect,functions:newArrivalsLove,functions:newArrivalsHow,functions:newArrivalsMethod
{
  const na = require("./newArrivals/newArrivals.js");
  exports.newArrivalsEnqueue = na.newArrivalsEnqueue;
  exports.newArrivalsList = na.newArrivalsList;
  exports.newArrivalsApprove = na.newArrivalsApprove;
  exports.newArrivalsRetry = na.newArrivalsRetry;
  exports.newArrivalsGenerate = na.newArrivalsGenerate;
  exports.newArrivalsSkip = na.newArrivalsSkip;
  exports.newArrivalsRestore = na.newArrivalsRestore;
  exports.newArrivalsReject = na.newArrivalsReject;
  exports.newArrivalsSelect = na.newArrivalsSelect;
  exports.newArrivalsLove = na.newArrivalsLove;
  exports.newArrivalsHow = na.newArrivalsHow;
  exports.newArrivalsPause = na.newArrivalsPause;
  exports.newArrivalsMethod = na.newArrivalsMethod;
  // The live card (19 Nov 2026): Use current photo, Un-approve, Post all approved.
  //   firebase deploy --only functions:newArrivalsUseCurrent,functions:newArrivalsUnapprove,functions:newArrivalsPostAll
  exports.newArrivalsUseCurrent = na.newArrivalsUseCurrent;
  exports.newArrivalsUnapprove = na.newArrivalsUnapprove;
  exports.newArrivalsPostAll = na.newArrivalsPostAll;
  // The photo studio: ONE streaming callable that calls Gemini directly on Junid's tap.
  //   firebase deploy --only functions:newArrivalsStudio
  exports.newArrivalsStudio = require("./newArrivals/studio.js").newArrivalsStudio;
  // The photo stage pipeline's sheet (2 Dec 2026): is Photoroom connected, and this person's last toggles and order.
  //   firebase deploy --only functions:newArrivalsStages
  exports.newArrivalsStages = require("./newArrivals/stagesConfig.js").newArrivalsStages;
  // Every receive at Central lists its product in New Arrivals / Black Friday (Junid, 5 Dec 2026).
  // It only lists: no request, policy, stock, photo or post. Window: settings/restockWindowDays.
  //   firebase deploy --only functions:newArrivalsOnReceive
  //   (the lists that SHOW the receives: newArrivalsList, and bfCampaignList with every bfCardIndex* — see below)
  exports.newArrivalsOnReceive = require("./newArrivals/receive.js").newArrivalsOnReceive;
}

// ─── BLACK FRIDAY 2026 — Junid's approve card (the Mac mini posts) ──────────
// /bf_campaign_2026 is server-only (no client rule): the card goes through these
// callables, plus bfGenerate (one Gemini photo per tap). See functions/blackFriday/core.cjs.
//   firebase deploy --only functions:bfCampaignList,functions:bfCampaignSet,functions:bfNaMirror,functions:bfGenerate,functions:bfPhotoSource
// THE CARD'S LIST IS BUILT BY THE bfCardIndex* FUNCTIONS BELOW, with the same list() code: a change to list(),
// blackFriday/na.cjs or newArrivals/restock.cjs needs bfCampaignList AND every bfCardIndex* deployed together
// (5 Dec 2026: only bfCampaignList was, and the 10-minute tick kept rebuilding the card without the restocks).
{
  const bf = require("./blackFriday/blackFriday.js");
  exports.bfCampaignList = bf.bfCampaignList;
  exports.bfCampaignSet = bf.bfCampaignSet;
  // A tap on the New Arrivals card mirrors into the Black Friday pick (one approval).
  exports.bfNaMirror = bf.bfNaMirror;
  // NOTHING IS EVER APPROVED AUTOMATICALLY (Junid, 21 Nov 2026): only his tap approves. bfNaAutoApprove was deleted.
  exports.bfGenerate = require("./blackFriday/generate.js").bfGenerate;
  // THE GENERATE QUEUE (Junid, 10 Dec 2026): a photo is made in the cloud with the app closed.
  //   firebase deploy --only functions:bfGenQueue,functions:bfGenRun,functions:bfGenSweep
  const gq = require("./blackFriday/genQueue.js");
  exports.bfGenQueue = gq.bfGenQueue;
  exports.bfGenRun = gq.bfGenRun;
  exports.bfGenSweep = gq.bfGenSweep;
  // FIND BOX (Junid, 5 Dec 2026): the brand's shoe box found online (the Mac mini searches), 3 shown, one picked,
  // kept per brand; bfGenerate's boxKey puts it in the photo.   firebase deploy --only functions:boxFind
  exports.boxFind = require("./boxFinder/boxFinder.js").boxFind;
  // Junid's own photo for a product: Replace photo (his iPhone) and Find online (20 Nov 2026).
  exports.bfPhotoSource = require("./blackFriday/sources.js").bfPhotoSource;
  // 360 px list thumbnails for the card (iOS kept throwing the card away for memory, 21 Nov 2026).
  exports.bfThumb = require("./blackFriday/thumbs.js").bfThumb;
  // The card's precomputed list, kept up to date on every change (fast open on his iPhone, 21 Nov 2026).
  //   firebase deploy --only functions:bfCampaignList,functions:bfCardIndexPrice,functions:bfCardIndexExtra,functions:bfCardIndexPick,functions:bfCardIndexPhoto,functions:bfCardIndexItem,functions:bfCardIndexRepost,functions:bfCardIndexSent,functions:bfCardIndexPosted,functions:bfCardIndexNa,functions:bfCardIndexRestock,functions:bfCardIndexWeb,functions:bfCardIndexSending,functions:bfCardIndexSale,functions:bfCardIndexTick
  const ci = require("./blackFriday/cardIndex.js");
  exports.bfCardIndexPick = ci.bfCardIndexPick;
  exports.bfCardIndexPhoto = ci.bfCardIndexPhoto;
  exports.bfCardIndexItem = ci.bfCardIndexItem;
  exports.bfCardIndexRepost = ci.bfCardIndexRepost;
  exports.bfCardIndexSent = ci.bfCardIndexSent;
  exports.bfCardIndexPosted = ci.bfCardIndexPosted;
  exports.bfCardIndexNa = ci.bfCardIndexNa;
  exports.bfCardIndexRestock = ci.bfCardIndexRestock;
  exports.bfCardIndexWeb = ci.bfCardIndexWeb;
  // The Posted tab (Junid, 30 Nov 2026): a send starting and the sale's posted record move a row Approved → Posted.
  exports.bfCardIndexSending = ci.bfCardIndexSending;
  exports.bfCardIndexSale = ci.bfCardIndexSale;
  exports.bfCardIndexPrice = ci.bfCardIndexPrice;
  exports.bfCardIndexExtra = ci.bfCardIndexExtra;
  exports.bfCardIndexTick = ci.bfCardIndexTick;
  // Approve = publish on the website first (Junid, 20 Nov 2026): every approval is queued for the
  // existing Shopify publisher (the Mac mini's bf-web runner).  firebase deploy --only functions:bfWebQueue,functions:bfCardIndexWeb
  exports.bfWebQueue = require("./blackFriday/webQueue.js").bfWebQueue;
}

// ─── CONCRETE PLATES (Junid, 30 Nov 2026) — the two fixed Concrete backgrounds ─
// Made once from his reference photos (one Gemini call each), approved on House Style; every Concrete photo is the
// approved plate with the steamed garment hung on it by code (newArrivals/studio/concrete.mjs).
//   firebase deploy --only functions:concretePlates
exports.concretePlates = require("./concretePlates/concretePlates.js").concretePlates;

// ─── HOUSE STYLES (Junid, 30 Nov 2026) — reference photos per house (Marathon, Concrete) and category group ─
// Owner-only; Storage houseStyles/<house>/<group>/ and /config/house_styles via the Admin SDK (no rule needed).
//   firebase deploy --only functions:houseStyles
exports.houseStyles = require("./houseStyles/houseStyles.js").houseStyles;

// ── BF CANDIDATES: stock that isn't moving, and the in-store Black Friday sale (Junid, 23 Nov 2026) ──
// One sale price per product on its own node (bf_sales_2026); the till reads products/{pid}/bfSale.
// Base prices are never written; nothing here touches Shopify. See functions/bfCandidates/.
//   firebase deploy --only functions:bfSaleList,functions:bfSaleSet,functions:bfSaleStoreList,functions:bfSaleExpire
{
  const bfs = require("./bfCandidates/bfCandidates.js");
  exports.bfSaleList = bfs.bfSaleList;
  exports.bfSaleSet = bfs.bfSaleSet;
  exports.bfSaleStoreList = bfs.bfSaleStoreList;
  exports.bfSaleExpire = bfs.bfSaleExpire;
}

// ── SPECIALS END WHEN NEW STOCK ARRIVES (Junid, S32, 8 Dec 2026) ─────────────
// A supplier receipt into Central or a hub for a product on /specials puts it
// back to its original price (special_end batch + /price_reverts log). See
// functions/specialRevert/.
//   firebase deploy --only functions:specialRevertOnReceipt
exports.specialRevertOnReceipt = require("./specialRevert/specialRevert.js").specialRevertOnReceipt;

// ── DISPLAY REQUEST WHEN SNEAKERS ARRIVE AT A HUB (Junid, S32, 8 Dec 2026) ──
// See functions/displayOnArrival/. Deploy by name, index FIRST, backfill, then trigger:
//   firebase deploy --only functions:displayOpenIndex
//   node scripts/display/display-on-arrival-backlog.mjs --backfill
//   node scripts/display/fill-open-request-mirror.cjs --apply   (S68: the app's copy)
//   firebase deploy --only functions:displayRequestOnArrival
{
  const doa = require("./displayOnArrival/displayOnArrival.js");
  exports.displayOpenIndex = doa.displayOpenIndex;
  exports.displayRequestOnArrival = doa.displayRequestOnArrival;
  // S34 (Junid, 9 Dec 2026): a wall's replacement display request is raised
  // only when the till SELLS the partner order in the display size — never
  // because a partner was sent. displayOnArrival/displayOnSale.js.
  //   firebase deploy --only functions:displayReplacementOnSale
  exports.displayReplacementOnSale = require("./displayOnArrival/displayOnSale.js").displayReplacementOnSale;
  // S111 (Junid): a SOLD Hub 3 / Concrete display row asks for its replacement; Hub 1/2
  // unchanged (REPLACE_ON_SOLD_HUBS). Also in displayOpenIndex: an overwritten shop-named
  // display request at Hub 3 asks again for the division. displayOnArrival/displayOnSoldRow.js.
  // DEPLOY BY NAME:
  //   firebase deploy --only functions:displayReplacementOnSoldRow,functions:displayOpenIndex
  exports.displayReplacementOnSoldRow = require("./displayOnArrival/displayOnSoldRow.js").displayReplacementOnSoldRow;
}

// S94-DISPLAYSEND (Junid, 17 Dec 2026): a display sent to a DIVISION registers itself at the picked size.
// The new app does it in the send's own write; this covers phones still on the old version.
//   firebase deploy --only functions:displayRegisterOnSend
exports.displayRegisterOnSend = require("./displayRows/displayRegisterOnSend.js").displayRegisterOnSend;

// S107-DOUBLEDISPLAY (Junid): ONE live display per product per division; a new registration replaces the old one (history kept).
//   firebase deploy --only functions:displayOnePerDivision
exports.displayOnePerDivision = require("./displayRows/displayOnePerDivision.js").displayOnePerDivision;

// ── ALTERNATIVES: automatic enrichment + per-product profile (2026-10-09) ────
// See alternativesProfile.js. Deploy by name:
//   firebase deploy --only functions:alternativesProfile,functions:alternativesProfileFromAttributes,functions:alternativesEnrichSweep
{
  const alt = require("./alternativesProfile.js");
  exports.alternativesProfile = alt.alternativesProfile;
  exports.alternativesProfileFromAttributes = alt.alternativesProfileFromAttributes;
  exports.alternativesEnrichSweep = alt.alternativesEnrichSweep;
}

// ─── SECURITY — syncStaffClaim (a /users record becomes a `staff` token claim) ─
// Storage rules cannot read the RTDB; this lets storage.rules require a real
// staff record instead of "any signed-in account" (sign-up is open). Acts only
// when a whole record appears/disappears. See functions/security/staffClaim.js
// and docs/security/2026-11-audit.md.
//   firebase deploy --only functions:syncStaffClaim --project marathon-club
exports.syncStaffClaim = require("./security/staffClaim.js").syncStaffClaim;

// ─── RESERVED FOR ONLINE (Junid, 5 Dec 2026 — S22-RESERVE) ───────────────────
// A website unit marked sent leaves its shelf's count at once (so the refill scan
// sees the shortfall); it is finished when the order ships and goes back only on a
// cancellation. functions/onlineReserve/index.cjs, docs/ONLINE-ORDERS.md.
// Deploy scoped:
//   firebase deploy --only functions:onlineReserveLine,functions:onlineReserveOrder,functions:onlineReserveSweep,functions:onlineReservePackRelease
{
  const onlineReserve = require("./onlineReserve/index.cjs");
  exports.onlineReserveLine = onlineReserve.onlineReserveLine;
  exports.onlineReserveOrder = onlineReserve.onlineReserveOrder;
  exports.onlineReserveSweep = onlineReserve.onlineReserveSweep;
  exports.onlineReservePackRelease = onlineReserve.onlineReservePackRelease;
}

// ─── STALE WEBSITE HOLDS RELEASE BY THEMSELVES (S115-RESERVED, 18 Dec 2026) ───
// A website order that ends cancelled / closed / fulfilled_elsewhere stops reserving its units.
// functions/onlineReservationRelease/index.cjs, docs/ONLINE-ORDERS.md. Deploy scoped:
//   firebase deploy --only functions:onlineReservationRelease
exports.onlineReservationRelease = require("./onlineReservationRelease/index.cjs").onlineReservationRelease;

// ─── STORE CUSTOMER ORDERS RESERVE THEIR UNIT (Junid, 13 Dec 2026 — S76-WEBSTOCK) ─
// A customer order placed in a shop holds its unit at the source from placement until it is collected, cancelled or
// rejected: not on the website, not for another order, not at any till. A note beside the stock — no movement.
// functions/customerOrderHolds/index.cjs, lib/customer-order-holds.cjs, docs/ONLINE-ORDERS.md.
// Deploy scoped:
//   firebase deploy --only functions:customerOrderHold,functions:customerOrderHoldSweep
{
  const customerOrderHolds = require("./customerOrderHolds/index.cjs");
  exports.customerOrderHold = customerOrderHolds.customerOrderHold;
  exports.customerOrderHoldSweep = customerOrderHolds.customerOrderHoldSweep;
}

// ─── "ITEM FOUND" ON THE PACKING LIST (Junid, 17 Dec 2026 — S90-PACKFIX) ─────────────────────────────────────
// One atomic claim per line, the stock put back at most once. functions/onlineItemFound/index.cjs; the Mac mini cancels the search
// (scripts/shopify/onlineOrders/itemFoundCleanup.mjs). Deploy scoped:  firebase deploy --only functions:onlineItemFound
exports.onlineItemFound = require("./onlineItemFound/index.cjs").onlineItemFound;

// ─── WEBSITE PRICE OF A PRODUCT FOR THE POS REPLACE SCREEN (Junid, 17 Dec 2026 — S90-PACKFIX) ───
// functions/webPriceFor/index.cjs; the rule is functions/lib/web-price-rule.mjs (shared with the Shopify price push).
// Deploy scoped:  firebase deploy --only functions:webPriceFor
exports.webPriceFor = require("./webPriceFor/index.cjs").webPriceFor;

// ─── HUB 1 / HUB 2 PULL SNEAKERS FROM HUB 3 (Junid, 5 Dec 2026 — S30-HUB3PULL) ─
// Hub 3 answers a request from its order-management tab: send all, fewer, or
// reject per size; the stock movement is written here. lib/hub3-pull.cjs.
// Deploy scoped:  firebase deploy --only functions:hub3PullSend
exports.hub3PullSend = require("./hub3Pull/index.cjs").hub3PullSend;
// PINE DESIGNER MOVE (Junid, 5 Dec 2026): Hub 1 / Hub 2 answer the Concrete
// tab — send all, fewer or reject per size; the hub → Hub 3 movement is
// written here. lib/pine-designer.cjs.
// Deploy scoped:  firebase deploy --only functions:pineDesignerSend
exports.pineDesignerSend = require("./pineDesigner/index.cjs").pineDesignerSend;

// S74 (Junid 13 Dec 2026): specials made as plain price cuts are remembered at
// /special_cuts so specialRevertOnReceipt ends them on new stock too.
//   firebase deploy --only functions:specialCutOnPriceBatch
exports.specialCutOnPriceBatch = require("./specialRevert/specialCuts.js").specialCutOnPriceBatch;
