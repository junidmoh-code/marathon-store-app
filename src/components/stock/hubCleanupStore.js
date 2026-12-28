// ─── HUB STOCK CLEANUP — DATA LAYER ──────────────────────────────────────────
// Every read and write behind the combined card, in one file, under the same
// two rules as hubCountStore.js:
//
//   1. NO onValue. One-shot get()s only — the biggest node touched here is a
//      whole hub's /stock subtree, and a live subscription over that would
//      re-render under the operator's thumb on every POS sale.
//   2. NO NEW STOCK WRITE PATH. A display registration is a `received` movement
//      through applyMovement — the single writer to /stock — with a
//      DETERMINISTIC movement id, which is what makes it idempotent: the same
//      display scanned twice produces the same id, and applyMovement no-ops the
//      second one. (`received` and not `adjustment`, deliberately: the live
//      rules let stockRole "warehouse" write received movements, and the people
//      doing this walk are hub staff.)
//
// Session state lives under /settings/hubSneakerCount (HUB_COUNT_ROOT) beside
// the count session it merges with:
//   register/{hub}/{pid__sizeKey}   { productId, sizeKey, size, qty, at, by,
//                                     movementId, productName }
//   unresolved/{hub}/{codeKey}      { code, at, by, context }

import { ref, child, get, update, runTransaction } from "firebase/database";
import { httpsCallable } from "../../utils/callable.js";
import { database, auth, functions } from "../../firebase";
import { applyMovement } from "./applyMovement";
import { stockSizeKey } from "../../utils/sizeKey";
import { serverNowIso, serverNowMs } from "../../utils/serverTime";
import { getDeviceId } from "../../device/deviceId";
import { HUB_COUNT_ROOT } from "../../config/hubSneakerCount";
import { forgivingBarcodeCandidates } from "./scanResolve";
import { deactivateUpdates, reactivateUpdates } from "../../utils/deactivation.js";
import { normaliseStyleCode, formatStyleCodeForDisplay } from "../../utils/styleCode";
import { enqueueStyleCodeCapture } from "../../utils/styleCodeCapture";
import {
  isCleanupHub, displayStoresForHub, cleanupHubLabel, displayStoreLabel, registerKey, registerMovementId, extraUnitMovementId,
  STYLE_SKIP_REASONS,
} from "./hubCleanupCore";
import { setDisplaySlot } from "./displaySlots";
import { readPathOnce } from "../../offline/localReads";
import { onIdentityChange } from "../../utils/identityChange";

const one = async (path) => (await get(child(ref(database), path))).val();

const registerPath = (hub) => `${HUB_COUNT_ROOT}/register/${hub}`;
const unresolvedPath = (hub) => `${HUB_COUNT_ROOT}/unresolved/${hub}`;

export const REGISTER_REASON = "display_registration";

// The alias store's ONE write path — the labelAlias callable on the Admin SDK
// (no client rules for /label_aliases exist or are needed).
const labelAliasFn = httpsCallable(functions, "labelAlias");
export async function addLabelAlias({ productId, tokens }) {
  const { data } = await labelAliasFn({ action: "add", productId, tokens });
  return data;
}
export async function matchLabelAlias(tokens) {
  const { data } = await labelAliasFn({ action: "match", tokens });
  return data;
}

// ── MULTI-TOKEN LABELS (owner spec 2026-08-08) ──────────────────────────────
// One shoe in the hand → EVERY code-shaped token on its label identifies the
// chosen product. recordLabelCodes files them all as exact code aliases (a
// token another product already owns is flagged as a possible duplicate, never
// attached); lookupCodeAlias is how the OTHER token later resolves; and
// learnLabelLayout records which token SHAPE the human picked so the same
// layout stops asking. All three ride the labelAlias callable — Admin SDK,
// no client rules for any of these nodes exist or are needed.
export async function recordLabelCodes({ productId, chosenCode, otherCodes }) {
  const { data } = await labelAliasFn({ action: "recordLabelCodes", productId, chosenCode, otherCodes });
  return data;
}
export async function lookupCodeAlias(code) {
  const { data } = await labelAliasFn({ action: "codeLookup", code });
  return data && data.productId ? data.productId : null;
}
// ANY-TOKEN resolution (owner spec 2026-08-13): one round trip carrying EVERY
// code-shaped token the label printed; the server checks each against the
// index claim, the code-alias store and the stamped-products index. Exactly
// one distinct live owner → `resolved` names it; several → `owners` rides
// back and the human picks. Read-only for product/alias/stock state — with
// the ONE bookkeeping exception codeLookup already carries (PR #334): a
// same-code owner DISPUTE it detects (the alias write race) files a
// /duplicate_candidates review row so a human resolves it. Filing label
// identities still goes through recordLabelCodes with its conflict routing.
export async function resolveAnyCodes(codesList) {
  const { data } = await labelAliasFn({ action: "resolveAnyCode", codes: codesList });
  return {
    resolved: data && typeof data.resolved === "string" ? data.resolved : null,
    owners: data && Array.isArray(data.owners) ? data.owners : [],
  };
}
export async function learnLabelLayout({ codes, chosenCode }) {
  const { data } = await labelAliasFn({ action: "learnLayout", codes, chosenCode });
  return data;
}

// ── THE COLLISION QUESTION'S ONE WRITE PATH ─────────────────────────────────
// styleCodeSibling (Admin SDK) records how the operator answered "same shoe,
// or a different colourway?". differentColourway registers the product as a
// SIBLING owner of the code (both keep it, neither is flagged); sameShoe
// records the answer and upserts the duplicate pair so the existing merge flow
// takes over. Neither is ever resolved silently — this is only ever called
// from a screen where the operator tapped an answer.
const styleCodeSiblingFn = httpsCallable(functions, "styleCodeSibling");
export async function answerStyleCodeSibling({ action, code, productId, otherId }) {
  const { data } = await styleCodeSiblingFn({ action, code, productId, otherId });
  return data;
}

// ── COLOURWAY ANSWER MEMORY (owner spec 2026-08-08) ─────────────────────────
// The picker's answered question, stored against the shoe's signature (code +
// photo palette) so the same physical shoe never asks twice. Matching happens
// client-side (utils/dominantColours.js matchColourwayAnswers, fail-closed);
// these are just the callable's storage/lookup doors.
export async function fetchColourwayAnswers(code) {
  const { data } = await styleCodeSiblingFn({ action: "colourwayAnswers", code });
  return data && Array.isArray(data.answers) ? data.answers : [];
}
export async function recordColourwayAnswer({ code, productId, palette }) {
  const { data } = await styleCodeSiblingFn({ action: "answerColourway", code, productId, palette });
  return data;
}

/** Everything registered at this hub so far → { "pid__sizeKey": record }. */
export async function loadRegister(hub) {
  wireCardIdentity();
  const value = (await one(registerPath(hub))) || {};
  cardRegister.set(hub, { at: Date.now(), value });
  return value;
}

// ── THE HOME CARD'S COPY ────────────────────────────────────────────────────
// The Home card shows ONE number from this node (units registered), and it is
// mounted every time anybody lands on Home. It used to fetch the whole hub
// register for that — 180 KB at Hub 1 — on every one of those mounts: 274
// reads from 37 devices in 21 hours (profiler, 10–11 Nov 2026).
//
// For the card only:
//   - what this device read in the last CARD_REGISTER_TTL_MS is reused (every
//     loadRegister above refreshes it, so the count is current the moment
//     somebody comes back from registering on this device);
//   - otherwise the device's local copy answers when it holds this node
//     (offline mirror, `displayRegister` leg) and nothing is downloaded;
//   - otherwise it is the same one-shot read as before.
// The registration and count screens do NOT use this — they read the node
// itself, every time, exactly as they did.
export const CARD_REGISTER_TTL_MS = 2 * 60 * 1000;
const cardRegister = new Map();   // hub -> { at, value }
export function clearCardRegister() { cardRegister.clear(); }
export const _clearCardRegisterForTests = clearCardRegister;
// One person's copy is not shown to the next: gone on sign-out or a switch.
let cardIdentityWired = false;
function wireCardIdentity() {
  if (cardIdentityWired) return;
  cardIdentityWired = true;
  try { onIdentityChange(clearCardRegister); } catch { /* no auth */ }
}
export async function loadRegisterForCard(hub, { now = Date.now, readOnce = readPathOnce } = {}) {
  wireCardIdentity();
  const hit = cardRegister.get(hub);
  if (hit && now() - hit.at >= 0 && now() - hit.at < CARD_REGISTER_TTL_MS) return hit.value;
  const path = registerPath(hub);
  const value = (await readOnce(path, () => one(path))) || {};
  cardRegister.set(hub, { at: now(), value });
  return value;
}

export async function loadUnresolved(hub) {
  return (await one(unresolvedPath(hub))) || {};
}

/**
 * Register one display unit: +qty onto the hub's cell for that size, then the
 * registration record. Idempotent per (hub, product, size):
 *   • the movement id is deterministic, so a double-write of the SAME slot
 *     collapses inside applyMovement;
 *   • an existing record returns { already: true } WITHOUT writing anything —
 *     the UI shows the registered state and offers "+1 more" deliberately.
 *
 * ── STYLE CODE — the second fact, same action (owner correction 2026-08-06) ──
 * Registration attaches TWO facts to an existing product: the manufacturer
 * style number off the INNER TONGUE LABEL, and the size on display. Both are
 * saved by this ONE call. `styleCode` is one of:
 *   { code, source: "label" | "manual", labelPhoto? }     a read or typed code
 *                                                         (labelPhoto is the
 *                                                         prepareLabelPhoto
 *                                                         result; the enqueue
 *                                                         uploads .blob and
 *                                                         mints the URL itself)
 *   { aliasTokens: [...] }                                a label READING with
 *                                                         no printed article
 *                                                         number — filed as an
 *                                                         ALIAS in
 *                                                         /label_aliases,
 *                                                         NEVER written into
 *                                                         styleCodeNormalised
 *                                                         (aliases, not keys —
 *                                                         so a product that
 *                                                         already carries a
 *                                                         code just gains a
 *                                                         further alias, and
 *                                                         immutability can
 *                                                         never dead-end a
 *                                                         registration)
 *   { skipped: "label_unreadable" | "label_missing" | "no_code_exists" }
 *   null / undefined                                      product already has
 *                                                         a code on file
 * A NEW code (product has none on file, or a different one) is enqueued to
 * /style_code_captures — the same server-decided queue the style-code gate and
 * display checks use — so claiming, collision detection and pending-field
 * writes stay the server's job, exactly as everywhere else. The enqueue rides
 * the same save: a failure is reported as a warning, never a lost registration
 * (the stock unit is the fact that must not be dropped).
 */
export async function registerDisplayUnit({ hub, product, size, qty = 1, styleCode = null, store = null }) {
  if (!isCleanupHub(hub)) return { ok: false, message: `${cleanupHubLabel(hub)} is not a hub in the network registry.` };
  // The shop must be one this hub feeds — the registration screen only offers
  // those, and a stale or hand-built call naming another shop is refused before
  // anything writes (a Hub 1 display can never land on Pine's floor).
  if (store && !displayStoresForHub(hub).includes(store)) {
    return { ok: false, message: `${displayStoreLabel(store)} is not fed by ${cleanupHubLabel(hub)} — pick one of its shops.` };
  }
  if (!product || !product.id) return { ok: false, message: "No product." };
  const n = Number(qty);
  if (!Number.isInteger(n) || n < 1) return { ok: false, message: "Quantity must be a whole number, 1 or more." };
  const rawSize = String(size ?? "").trim();
  // Refuse anything that ENCODES to the "_" one-size sentinel — not just the
  // literal "_". This is the chokepoint that once let the "Free Size" display
  // label mint a phantom "_" cell; a display always has a real size.
  const sizeKey = stockSizeKey(rawSize);
  if (!rawSize || sizeKey === "_") return { ok: false, message: "Pick the size on the display." };

  // ── THE STYLE-NUMBER FACT — required before anything writes ────────────────
  // On file, captured, or deliberately skipped with a reason. Anything else
  // refuses the whole save: the two facts are one action, and a registration
  // without its style number is exactly the half-record this rework removes.
  const codeOnFile = product.styleCodeNormalised || null;
  const capturedNormalised = styleCode && typeof styleCode.code === "string" ? normaliseStyleCode(styleCode.code) : "";
  const aliasTokens = styleCode && Array.isArray(styleCode.aliasTokens) && styleCode.aliasTokens.length >= 2
    ? styleCode.aliasTokens : null;
  const skipReason = styleCode && STYLE_SKIP_REASONS.includes(styleCode.skipped) ? styleCode.skipped : null;
  if (!codeOnFile && !capturedNormalised && !aliasTokens && !skipReason) {
    return { ok: false, message: "Read the style number off the tongue label (or type it) before saving." };
  }

  const key = registerKey(product.id, sizeKey);
  const recPath = `${registerPath(hub)}/${key}`;

  // Every code-shaped token this label printed (the tapped/auto-picked one
  // included). Filed as exact code aliases alongside the save — one shoe, one
  // identity, however many tokens the label shows (owner spec 2026-08-08).
  const allCodes = styleCode && Array.isArray(styleCode.allCodes) && styleCode.allCodes.length > 1
    ? styleCode.allCodes : null;
  const fileLabelCodes = async () => {
    if (!allCodes || !capturedNormalised) return null;
    try {
      const res = await recordLabelCodes({
        productId: product.id,
        chosenCode: capturedNormalised,
        otherCodes: allCodes.filter((c) => normaliseStyleCode(c) !== capturedNormalised),
      });
      if (res && res.conflicts && res.conflicts.length) {
        const codes = res.conflicts.map((c) => formatStyleCodeForDisplay(c.code) || c.code).join(", ");
        return `Heads-up: ${codes} on this label already belongs to another product — flagged as a possible duplicate for review (nothing was merged).`;
      }
      return null;
    } catch (err) {
      return `The label's other code(s) could not be filed (${String(err?.message || err)}) — save once more to retry.`;
    }
  };

  // The DISPLAY SLOT — which shop floor this display stands on, at which size
  // (displaySlots.js; owner spec 2026-08-12). Best-effort on BOTH branches
  // below: re-registering an already-registered display with a store is the
  // supported way to attach a store to a legacy row (the movement is deduped,
  // no stock moves, only the slot updates). A failed slot write downgrades to
  // a warning — the stock unit is the fact that must never be lost.
  const fileSlot = async () => {
    if (!store) return null;
    try {
      const res = await setDisplaySlot({
        store, productId: product.id, productName: product.name || "",
        size: rawSize, bookedHub: hub, source: "registration",
      });
      return res.ok ? null : `Registered, but the display slot could not be saved (${res.message || "write failed"}) — save once more to retry.`;
    } catch (err) {
      return `Registered, but the display slot could not be saved (${String(err?.message || err)}) — save once more to retry.`;
    }
  };

  const existing = await one(recPath);
  if (existing) {
    // The slot is already registered — but a freshly captured READING still
    // files as an alias. This IS the retry path for a filing that failed on
    // the first save: open the product, save again, the alias re-attempts.
    if (aliasTokens) {
      try {
        await addLabelAlias({ productId: product.id, tokens: aliasTokens });
      } catch (err) {
        return { ok: true, already: true, record: existing, warning: `Already registered, and the label reading STILL could not be filed (${String(err?.message || err)}) — save once more to retry.` };
      }
    }
    const codesWarning = await fileLabelCodes();
    const slotWarning = await fileSlot();
    const warning = [codesWarning, slotWarning].filter(Boolean).join(" ") || undefined;
    return { ok: true, already: true, record: existing, ...(warning ? { warning } : {}) };
  }

  const res = await applyMovement({
    type: "received",
    productId: product.id,
    size: rawSize,                       // RAW size — applyMovement owns the key encoding
    qty: n,
    to: hub,
    reason: REGISTER_REASON,
    actorRole: "warehouse",
    movementId: registerMovementId(hub, product.id, sizeKey),
    link: { deviceId: getDeviceId(), displayRegisterHub: hub },
  });
  if (!res.ok) {
    return { ok: false, message: `Could not add the unit: ${res.reason || "write failed"}` };
  }

  const user = auth.currentUser;
  const rec = {
    productId: product.id,
    productName: product.name || "",
    sizeKey,
    size: rawSize,
    qty: n,
    bumps: n,   // the high-water mark addExtra's movement-id ladder climbs
    at: serverNowIso(),
    by: user ? user.uid : null,
    movementId: res.movementId,
    // The style-number fact, alongside the size — both from the same save.
    styleCodeNormalised: codeOnFile || capturedNormalised || null,
    styleCode: codeOnFile
      ? (product.styleCode || formatStyleCodeForDisplay(codeOnFile))
      : (capturedNormalised ? formatStyleCodeForDisplay(capturedNormalised) : null),
    styleCodeFrom: codeOnFile ? "on_file"
      : capturedNormalised ? (styleCode?.source === "label" ? "label" : "manual")
      : aliasTokens ? "label_alias"
      : null,
    aliasTokenCount: aliasTokens ? aliasTokens.length : null,
    styleCodeSkipReason: skipReason,
  };

  // A code the product does not carry yet goes to /style_code_captures — the
  // same server-decided queue every other capture surface uses, so claiming,
  // collision handling and pending-field writes stay the server's job. Rides
  // the SAME save; a failure downgrades to a warning because the stock unit
  // must never be lost to a queue hiccup.
  // Warnings ACCUMULATE — the alias filing, the label-code filing and the
  // capture queue are three independent side-writes of the same save, and any
  // one clobbering another's warning would hide a failed identity write from
  // the operator (Kimi review, PR #334).
  const warnings = [];
  // A label READING becomes an alias — never a capture, never a claim on
  // styleCodeNormalised. If the product already carries a code (or gains one
  // later), the reading is simply a further way to find it: registration can
  // never fail on the immutability rule.
  if (aliasTokens) {
    try {
      const res = await addLabelAlias({ productId: product.id, tokens: aliasTokens });
      if (!res || (!res.ok && !res.deduped)) warnings.push("Registered, but the label reading could not be filed — open this product and save again to retry.");
    } catch (err) {
      warnings.push(`Registered, but the label reading could not be filed (${String(err?.message || err)}) — open this product and save again to retry.`);
    }
  }
  // Multi-token label: file EVERY code as an identity of this product. Rides
  // the same save; a failure downgrades to a warning (the stock unit is the
  // fact that must never be lost), and a conflict surfaces as the duplicate
  // flow's banner — never a silent attach.
  {
    const codesWarning = await fileLabelCodes();
    if (codesWarning) warnings.push(codesWarning);
  }
  // The store fact rides the same save (see fileSlot above).
  {
    const slotWarning = await fileSlot();
    if (slotWarning) warnings.push(slotWarning);
  }
  if (capturedNormalised && capturedNormalised !== codeOnFile) {
    try {
      const q = await enqueueStyleCodeCapture({
        code: capturedNormalised,
        productId: product.id,
        uid: user ? user.uid : null,
        origin: "displayCheck",
        labelPhoto: styleCode?.labelPhoto || null,
        nowMs: serverNowMs(),
      });
      if (!q || !q.ok) warnings.push(`Registered, but the style number could not be queued (${q?.error || "write failed"}) — capture it again from the panel.`);
    } catch (err) {
      warnings.push(`Registered, but the style number could not be queued (${String(err?.message || err)}) — capture it again from the panel.`);
    }
  }
  const captureWarning = warnings.length ? warnings.join(" ") : null;

  // Create-once: if another device registered the same slot in the race window,
  // their record stands (the movement was shared anyway — one id, one unit).
  try {
    const txn = await runTransaction(ref(database, recPath), (cur) => (cur === null ? rec : undefined));
    const committed = txn && txn.committed;
    return { ok: true, record: committed ? rec : (txn.snapshot ? txn.snapshot.val() : rec), already: !committed, idempotent: !!res.idempotent, warning: captureWarning || undefined };
  } catch (err) {
    return {
      ok: true, record: rec,
      warning: `The unit WAS added to stock (movement ${res.movementId}), but the progress record could not be saved: ${String(err?.message || err)}. Do not scan it again — the movement id protects against a double add.`,
    };
  }
}

/**
 * A SECOND physical display of the same product+size. Deliberate, separate
 * action — never the accidental path. The movement id is derived from the
 * quantity already registered, so two devices adding onto the same base build
 * the same id and only one unit lands; the record moves qty by a guarded
 * transaction against that same base.
 */
export async function addExtraDisplayUnit({ hub, product, size, store = null }) {
  if (!isCleanupHub(hub)) return { ok: false, message: `${cleanupHubLabel(hub)} is not a hub in the network registry.` };
  if (store && !displayStoresForHub(hub).includes(store)) {
    return { ok: false, message: `${displayStoreLabel(store)} is not fed by ${cleanupHubLabel(hub)} — pick one of its shops.` };
  }
  if (!product || !product.id) return { ok: false, message: "No product." };
  const rawSize = String(size ?? "").trim();
  const sizeKey = stockSizeKey(rawSize);
  if (!rawSize || sizeKey === "_") return { ok: false, message: "Pick the size on the display." };
  const recPath = `${registerPath(hub)}/${registerKey(product.id, sizeKey)}`;
  const existing = await one(recPath);
  if (!existing || !Number.isInteger(Number(existing.qty))) {
    return { ok: false, message: "Register the first unit before adding another." };
  }
  // The movement-id ladder climbs the HIGH-WATER MARK (`bumps`), not the raw
  // qty: the Display Registration card can now DECREMENT qty (retire / move a
  // fact), and deriving from qty after a decrement re-minted an id that
  // already existed — applyMovement skipped it as idempotent while the qty
  // still bumped, a display claimed with no unit booked. Rows the card never
  // touched carry no `bumps` and fall back to qty, exactly yesterday's ids.
  // (Adversarial review, PR #460.)
  const qtyBase = Number(existing.qty);
  const base = Math.max(Number(existing.bumps) || 0, qtyBase);

  const res = await applyMovement({
    type: "received",
    productId: product.id,
    size: rawSize,
    qty: 1,
    to: hub,
    reason: REGISTER_REASON,
    actorRole: "warehouse",
    movementId: extraUnitMovementId(hub, product.id, sizeKey, base),
    link: { deviceId: getDeviceId(), displayRegisterHub: hub },
  });
  if (!res.ok) return { ok: false, message: `Could not add the unit: ${res.reason || "write failed"}` };

  // Guarded bump: only the writer whose movement actually counted moves the
  // record forward; the race loser's transaction aborts. The whole row is
  // transacted so qty and the bumps ladder advance together.
  try {
    await runTransaction(ref(database, recPath), (cur) => {
      if (!cur || Number(cur.qty) !== qtyBase) return undefined;
      return { ...cur, qty: qtyBase + 1, bumps: base + 1, retiredAt: null };
    });
  } catch { /* movement carries the truth; the next load shows it */ }
  // A second physical display usually stands at the OTHER shop — the store
  // pick files its slot there (one slot per product per store; best-effort).
  let warning;
  if (store) {
    try {
      const slot = await setDisplaySlot({
        store, productId: product.id, productName: product.name || "",
        size: rawSize, bookedHub: hub, source: "registration",
      });
      if (!slot.ok) warning = `Added, but the display slot could not be saved (${slot.message || "write failed"}).`;
      else if (slot.superseded) warning = "Added, but a newer slot write won the race — check the display record.";
    } catch (err) {
      warning = `Added, but the display slot could not be saved (${String(err?.message || err)}).`;
    }
  }
  return { ok: true, idempotent: !!res.idempotent, ...(warning ? { warning } : {}) };
}

/**
 * A scan nothing owns. NOT an error — in pass two it is exactly how we learn an
 * item was never registered. Keyed by the (sanitised) code so re-scanning the
 * same mystery item updates one row instead of piling up.
 *
 * unresolvedScanKey is THE key derivation — exported so the UI's optimistic
 * row uses the exact key this write persists (CodeRabbit, PR #348: a second
 * copy of the sanitisation drifts the moment either changes).
 */
export function unresolvedScanKey(code) {
  return String(code ?? "").replace(/[.#$/\[\]\s]/g, "_").slice(0, 64) || "_";
}

export async function recordUnresolvedScan({ hub, code, context }) {
  const codeKey = unresolvedScanKey(code);
  const user = auth.currentUser;
  try {
    await update(ref(database, `${unresolvedPath(hub)}/${codeKey}`), {
      code: String(code ?? ""),
      at: serverNowIso(),
      by: user ? user.uid : null,
      context: context || null,
    });
    return { ok: true };
  } catch (err) {
    return { ok: false, message: String(err?.message || err) };
  }
}

export async function clearUnresolvedScan({ hub, codeKey }) {
  try {
    await update(ref(database, unresolvedPath(hub)), { [codeKey]: null });
    return { ok: true };
  } catch (err) {
    return { ok: false, message: String(err?.message || err) };
  }
}

/**
 * The ownership claim for a style number — /style_code_index is THE authority
 * on which product owns a code. Fail-soft: the node's live read rule is
 * console-managed and may not grant clients access, and a denied read must
 * degrade to the local catalogue match, never to a broken count. (If reads are
 * denied, the console rule to add is: /style_code_index `.read`:
 * `auth != null && auth.token.firebase.sign_in_provider !== 'anonymous'`.)
 */
export async function lookupStyleClaim(normalised) {
  const key = String(normalised ?? "").replace(/[.#$/\[\]\s]/g, "");
  if (!key) return null;
  try {
    return await one(`style_code_index/${key}`);
  } catch {
    return null;
  }
}

/**
 * Fetch a product straight from /products, following any `mergedInto` chain to
 * its survivor (bounded, cycle-safe). This is how a HISTORICAL barcode row —
 * one pointing at a product merged away before this session's catalogue was
 * loaded, or merged on another device minutes ago — still resolves to the
 * record that answers for it today. Returns the live survivor, or null.
 */
export async function fetchProductFollowingMerge(productId) {
  let id = productId;
  for (let hops = 0; hops < 5 && id; hops++) {
    const p = await one(`products/${String(id).replace(/[.#$/\[\]\s]/g, "_")}`);
    if (!p) return null;
    if (!p.mergedInto || p.mergedInto === id) return p.mergedInto ? null : p;
    id = p.mergedInto;
  }
  return null;
}

/**
 * /barcodes lookup with the POS-forgiving typed-entry fallback: an exact scan
 * matches exactly; a hand-typed "1385" also tries its zero-padded variants.
 */
export async function lookupBarcode(code) {
  const exact = await one(`barcodes/${String(code).trim()}`);
  if (exact) return exact;
  for (const cand of forgivingBarcodeCandidates(code)) {
    const row = await one(`barcodes/${cand}`);
    if (row) return row;
  }
  return null;
}

/** One-shot /stock/{loc} for each location, for the Leftovers and Merge views. */
export async function loadAllStock(locationIds) {
  const out = {};
  for (const loc of locationIds || []) {
    out[loc] = (await one(`stock/${loc}`)) || {};
  }
  return out;
}

/**
 * Open duplicate rows, one shot, for the duplicate banner. The live rules for
 * this node are console-managed and may not grant client reads — a denial
 * degrades to "no banner" (scan resolution still surfaces two live products
 * claiming one code without this node), never to a broken screen.
 */
export async function loadDuplicateCandidates() {
  try {
    return (await one("duplicate_candidates")) || {};
  } catch {
    return {};
  }
}

// ── DEACTIVATE / REACTIVATE (owner spec 2026-08-25) ──────────────────────────
// One atomic multi-path update each way, payload shape owned by
// src/utils/deactivation.js so the tests, the store and applyMovement's
// auto-reactivation can never drift. Nothing is deleted either way — the flag
// node swaps, the record, stock, barcodes and history are untouched.
export async function deactivateProduct(productId) {
  const user = auth.currentUser;
  if (!user) return { ok: false, reason: "not_authenticated" };
  const byName = (user.email || "").split("@")[0] || null;
  try {
    await update(ref(database), deactivateUpdates(productId, { uid: user.uid, byName, nowMs: serverNowMs() }));
    return { ok: true };
  } catch (err) {
    return { ok: false, reason: "write_failed", error: String(err?.message || err) };
  }
}

export async function reactivateProduct(productId) {
  const user = auth.currentUser;
  if (!user) return { ok: false, reason: "not_authenticated" };
  const byName = (user.email || "").split("@")[0] || null;
  try {
    await update(ref(database), reactivateUpdates(productId, { uid: user.uid, byName, nowMs: serverNowMs(), reason: "manual" }));
    return { ok: true };
  } catch (err) {
    return { ok: false, reason: "write_failed", error: String(err?.message || err) };
  }
}
