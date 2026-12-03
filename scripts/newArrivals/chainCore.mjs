// ─── NEW ARRIVALS — THE POST-APPROVAL CHAIN ──────────────────────────────────
// After Junid taps Approve, the agents do exactly what a person does today, by
// calling the SAME code the buttons call — never a copy, never the UI:
//   (a) the generated photo becomes the product photo — the publisher card's
//       photo strip (photosMutator), then THE primary-photo write
//       (primaryPhotoCore.setShopifyPrimaryPhoto: photoUrl ← generated,
//       photoUrlOriginal ← the upload, kept for ever; the till thumbnail);
//   (b) accept the name suggester's proposal — the Suggested-name Apply button
//       (applyProposalMutator), and ONLY the proposal Junid was shown;
//   (c) condition Excellent — the condition chip (conditionMutator);
//   (d) approve on the publisher card — the Publish button (publishMutator);
//   (e) the existing reconciler publishes; the chain only watches for its verdict.
// Any refusal — including the reconciler's duplicate-title/handle block — moves
// the item to Rejected with the reason in plain words. Nothing is suffixed,
// forced or retried around a refusal.
//
// Every step stamps items/{pid}/chain/{step}/at, so a crashed run resumes
// where it stopped and never repeats a finished step.
import { applyProposalMutator, conditionMutator, photosMutator, publishMutator, precheck }
  from "../../src/components/shopify/publishMutators.js";
import { CONDITIONS } from "../../src/components/shopify/publishShared.js";
import { writeApprovedThumbFromUrl, writeProductThumb } from "../../src/utils/productThumb.js";
import { productPhotoThumbPath } from "../../src/utils/productPhotoPaths.js";
import sourcePhoto from "../../functions/newArrivals/sourcePhoto.cjs";
import { setShopifyPrimaryPhoto } from "../../src/components/shopify/primaryPhotoCore.js";
import { isHandleCollision } from "../../src/utils/visionNaming.js";
import { handleFromName } from "../../src/utils/shopifyHandle.js";
import { priceLooksWrong, PRICE_CEILINGS_PATH } from "../../functions/lib/price-sanity.mjs";

// A TAKEN WEB ADDRESS FIXES ITSELF (Junid, 30 Nov 2026): when the reconciler refuses the name because its web
// address already belongs to another listing, the chain asks the store's namer (vision-name.mjs, told which name
// is taken) for a distinct name, applies it and publishes again — at most this many times; then the plain
// reason stays on the card. Every rename is logged on the item (renames/{at}: { from, to, at } — outside chain/, so a
// regenerate that resets the chain never forgets them).
export const MAX_RENAMES = 2;

export const EXCELLENT = CONDITIONS[0];
export const DUPLICATE = "duplicate name — needs a distinct name";
export const AGENT_UID = "new-arrivals-agent";
const ITEMS = "new_arrivals/items";

// ── queue moves (same semantics as functions/newArrivals/core.cjs) ──────────
function moveMutator(from, to, fields, at, out) {
  return (cur) => {
    if (!cur) { out.refusal = "not in the queue"; return null; }
    if (![].concat(from).includes(cur.status)) { out.refusal = `it is ${cur.status}`; return undefined; }
    out.from = cur.status;
    const next = { ...cur, ...fields, status: to, statusAt: at };
    for (const [k, v] of Object.entries(next)) if (v === null || v === undefined) delete next[k];
    return next;
  };
}
async function move(db, pid, from, to, fields, at) {
  const out = {};
  const res = await db.ref(`${ITEMS}/${pid}`).transaction(moveMutator(from, to, fields, at, out));
  const v = res.committed && res.snapshot.val();
  if (!v || v.status !== to) return null;
  const u = { [`by_status/${to}/${pid}`]: Number(v.enqueuedAt) || 0 };
  if (out.from && out.from !== to) u[`by_status/${out.from}/${pid}`] = null;
  await db.ref("new_arrivals").update(u);
  return v;
}

/** A button's mutator run as an Admin SDK transaction on /shopify_publish/{pid}. */
export async function decide(db, pid, node, mutator, args, ctx) {
  let refusal = null;
  const res = await db.ref(`shopify_publish/${pid}`).transaction((cur) => {
    const out = mutator(cur || node || {}, args, ctx);
    if (out.refusal) { refusal = out.refusal; return undefined; }
    return out.next;
  });
  if (!res.committed) return { ok: false, message: refusal || "Not saved." };
  return { ok: true, node: res.snapshot.val() };
}

/** The reconciler's block, in Junid's words. Pure. */
export function blockedReasonText(blockedReason) {
  const r = String(blockedReason || "");
  if (/already belongs to another listing|already carries this exact title|duplicate|handle/i.test(r)) return DUPLICATE;
  return `Shopify refused it — ${r.slice(0, 220) || "no reason recorded"}`;
}

/**
 * Advance one approved item as far as it will go now.
 * deps: { db, now: async () => serverNowMs, download(url) → Buffer, uploadThumb(path, buf, meta),
 *         removeObject(path), encodeThumb(buf) → Buffer, claimPublish(pid) → bool, log }
 * Returns { pid, outcome: "done"|"rejected"|"waiting"|"skipped", reason?, step? }.
 */
/** No name proposal the chain can apply (and the namer is not already on it, nor has it failed). Pure. */
export function needsName(item) {
  const n = item?.naming;
  if (n?.status === "pending" || n?.status === "failed") return false;
  return item?.nameProposedAt == null;
}

export async function advance(pid, deps) {
  const { db, log = () => {} } = deps;
  let item = (await db.ref(`${ITEMS}/${pid}`).once("value")).val();
  if (!item) return { pid, outcome: "skipped", reason: "not in the queue" };
  // THE SHOPIFY LEG WAITS FOR THE NAME (Junid's call, 2 Oct): naming is its own
  // retrying step; an approved item whose name is still pending is not started
  // — nothing is written — and the other legs (WhatsApp, socials) carry on.
  if (item.status === "approved" && item.naming?.status === "pending") {
    return { pid, outcome: "waiting", step: "name-pending" };
  }
  // NAMING AFTER APPROVE (Junid, 4 Oct): an approved item with no usable name
  // (approved from a card that never named it) asks the namer for one and
  // waits — it is never refused for it.
  if ((item.status === "approved" || item.status === "chaining") && needsName(item) && !item.chain?.name) {
    await db.ref(`${ITEMS}/${pid}/naming`).set({ status: "pending", since: await deps.now(), tries: 0, overloads: 0 });
    return { pid, outcome: "waiting", step: "name-pending" };
  }
  if (item.status === "chaining" && item.naming?.status === "pending" && !item.chain?.name) {
    return { pid, outcome: "waiting", step: "name-pending" };
  }
  if (item.status === "approved") {
    item = await move(db, pid, "approved", "chaining", {}, await deps.now());
    if (!item) return { pid, outcome: "skipped", reason: "could not claim" };
  }
  if (item.status !== "chaining") return { pid, outcome: "skipped", reason: `it is ${item.status}` };
  const chain = item.chain || {};
  // A chain stamp from a different generation is not this lap's: redo it.
  if (chain.photo && chain.photo.url && chain.photo.url !== item.generatedUrl) {
    for (const k of Object.keys(chain)) delete chain[k];
    await db.ref(`${ITEMS}/${pid}/chain`).set(null);
  }
  // JUNID'S APPROVE IS FINAL (4 Oct): a step that cannot go on NEVER moves the
  // item back. It stays in the chain (the Done tab) with a plain note of the
  // step and why; the next run tries again, and the note clears when it goes.
  const reject = async (step, reason) => {
    const first = !(item.chain?.stuck && item.chain.stuck.step === step && item.chain.stuck.reason === reason);
    if (first) await db.ref(`${ITEMS}/${pid}/chain/stuck`).set({ step, reason, at: await deps.now() });
    log(`${pid}: stuck at ${step} — ${reason}`);
    return { pid, outcome: "stuck", step, reason, first };
  };
  const stampStep = async (step, extra = {}) => {
    const at = await deps.now();
    await db.ref(`${ITEMS}/${pid}/chain/${step}`).set({ at, ...extra });
    chain[step] = { at, ...extra };
    // A step went through: any "stuck" note is history.
    if (chain.stuck) { await db.ref(`${ITEMS}/${pid}/chain/stuck`).set(null); delete chain.stuck; }
  };
  const ctx = async () => ({ now: await deps.now(), uid: AGENT_UID });
  // A FAILED name refuses the Shopify leg here — through the one reject path,
  // after the claim and before any photo or publisher-card write.
  if (item.naming?.status === "failed") return reject("name", item.naming.reason || "could not be named");
  const product = (await db.ref(`products/${pid}`).once("value")).val();
  if (!product) return reject("photo", "the product record no longer exists");
  if (!item.generatedUrl) return reject("photo", "no generated photo on the item");
  let node = (await db.ref(`shopify_publish/${pid}`).once("value")).val();

  // (a) the photo
  if (!chain.photo) {
    // The publisher card's photo strip FIRST: it is the step that can refuse
    // (a listing already ON), and a refusal must leave the app photo untouched.
    // The button's own argument check first, exactly as setPublishPhotos does.
    const bad = precheck.photos([item.generatedUrl]);
    if (bad) return reject("photo", bad);
    const res = await decide(db, pid, node, photosMutator, { photos: [item.generatedUrl], basisPhotos: node?.photos }, await ctx());
    if (!res.ok) return reject("photo", res.message);
    node = res.node;
    // The generated photo is now the Shopify primary, so the app photo follows
    // through THE one write (primaryPhotoCore): photoUrl ← generated;
    // photoUrlOriginal ← the staff photo it replaces (re-shoots included), an
    // original already kept is never overwritten by a later generated photo;
    // the item's old pin is only the last resort. The till thumbnail is
    // rebuilt by the same helper the AI Studio approve uses — the browser
    // encodes with a canvas, here the encoder is injected (sharp).
    // "USE CURRENT PHOTO" (Junid, 19 Nov 2026): the approved photo IS the app's
    // photo already — it is listed on Shopify as it is, and the app photo, its
    // kept original and the till thumbnail are left exactly as they are.
    if (item.useCurrentPhoto === true) {
      await stampStep("photo", { thumb: false, url: item.generatedUrl, current: true });
    } else {
    const app = await setShopifyPrimaryPhoto(pid, {
      product, oldPrimary: null, newPrimary: item.generatedUrl,
      fallbackOriginal: sourcePhoto.currentSourceUrl(pid, product, item),
    }, {
      now: deps.now,
      md5Of: deps.md5Of,
      rebuildThumb: (id, url) => writeApprovedThumbFromUrl(id, url, {
        download: deps.download,
        upload: deps.uploadThumb,
        remove: deps.removeObject,
        warn: (...a) => log(`${pid}: thumbnail — ${a.map(String).join(" ")}`),
        write: (tid, blob, d) => writeProductThumb(tid, blob, { ...d, encode: deps.encodeThumb }),
      }),
      removeThumb: (id) => deps.removeObject(productPhotoThumbPath(id)),
      writeProduct: (id, patch) => db.ref(`products/${id}`).update(patch),
    });
    // A refused product write is a crash, not a rejection: the run resumes here.
    if (!app.ok) throw new Error(app.message);
    await stampStep("photo", { thumb: !!app.thumb, url: item.generatedUrl });
    }
  }

  // (b) the name — the proposal Junid saw on the card, and only that one.
  if (!chain.name) {
    // Without the shown proposal's timestamp the mutator's freshness check is
    // skipped and a NEWER proposal could be applied unseen — refuse instead.
    if (item.nameProposedAt == null) return reject("name", "the card did not record which suggested name was shown — Retry for a fresh one");
    const res = await decide(db, pid, node, applyProposalMutator, { seenProposedAt: item.nameProposedAt ?? null }, await ctx());
    if (!res.ok) {
      // Resume after a crash between the apply and its stamp: the proposal
      // Junid saw is already applied — that step is done, not refused.
      const n = (await db.ref(`shopify_publish/${pid}`).once("value")).val();
      const p = n?.nameProposal;
      const alreadyApplied = p?.status === "applied" && Number(p.proposedAt) === Number(item.nameProposedAt) && n.cleanName === String(p.name).trim();
      if (!alreadyApplied) {
        return reject("name", /no proposal to apply/.test(res.message) ? "the suggested name is no longer there — Retry for a fresh one" : res.message);
      }
      node = n;
    } else node = res.node;
    // A rename asked for after a taken web address: logged old → new on the item BEFORE the name is stamped (a
    // crash between the two must never leave the rename unrecorded — the publish below relies on it).
    if (item.chain?.renameAsk) {
      const from = item.chain.renameAsk.from || null;
      const slug = (x) => { try { return handleFromName(String(x || "")); } catch { return String(x || "").toLowerCase(); } };
      if (from && slug(from) === slug(node.cleanName)) {
        return reject("name", `${DUPLICATE} — the namer gave the same name again ("${from}")`);
      }
      const at = await deps.now();
      await db.ref(`${ITEMS}/${pid}/renames/${at}`).set({ from, to: node.cleanName || null, at });
      log(`${pid}: renamed "${from}" → "${node.cleanName}" (the old web address was taken)`);
      chain.renamed = true;
    }
    await stampStep("name", { name: node.cleanName });
    if (item.chain?.renameAsk) await db.ref(`${ITEMS}/${pid}/chain/renameAsk`).set(null);
  }

  // (c) condition Excellent
  if (!chain.condition) {
    const bad = precheck.condition(EXCELLENT);
    if (bad) return reject("condition", bad);
    const res = await decide(db, pid, node, conditionMutator, { condition: EXCELLENT }, await ctx());
    if (!res.ok) return reject("condition", res.message);
    node = res.node;
    await stampStep("condition");
  }

  // (d) approve on the publisher card — once, ever (ledger claim + the mutator's own isOn gate)
  if (!chain.publish) {
    // Shopify keeps its own price logic: it needs a RETAIL price (the groups
    // are priced at the stock price and are posted regardless). The photo,
    // name and condition above are set either way; only Shopify waits.
    // A WAIT, not a rejection: the item stays in the chain and resumes by itself
    // once a retail price exists — no Retry, no regeneration, no second post.
    // A price that looks wrong (functions/lib/price-sanity.mjs) waits the same way until it is fixed.
    const waitFor = !(Number(product.retailPrice) > 0) ? "retail price"
      : priceLooksWrong(product, (await db.ref(PRICE_CEILINGS_PATH).once("value")).val());
    if (waitFor) {
      if (item.chain?.waiting?.for !== waitFor) await db.ref(`${ITEMS}/${pid}/chain/waiting`).set({ for: waitFor, at: await deps.now() });
      return { pid, outcome: "waiting", step: "retail-price" };
    }
    if (item.chain?.waiting) await db.ref(`${ITEMS}/${pid}/chain/waiting`).set(null);
    // After a rename the publish is claimed already (that first publish was refused): publish the new name.
    // The mutator itself refuses a listing that is already on, so this can never double-publish.
    const afterRename = !!chain.renamed || !!item.chain?.renameAsk || Object.keys(item.renames || {}).length > 0;
    if (!afterRename && deps.claimPublish && !deps.claimPublish(pid)) {
      // Claimed by an earlier run that died before stamping. Only proceed if
      // the intent is visibly there; otherwise stop rather than risk a double.
      node = (await db.ref(`shopify_publish/${pid}`).once("value")).val();
      if (node?.desiredState !== "on") return reject("publish", "an earlier publish attempt did not finish — check the publisher card, then Retry");
    } else {
      const bad = precheck.publish(node.cleanName);
      if (bad) { deps.releasePublish?.(pid); return reject("publish", bad); }
      let res;
      try {
        res = await decide(db, pid, node, publishMutator, { name: node.cleanName, source: node.cleanNameSource }, await ctx());
      } catch (e) {
        // Nothing was written: the claim must not outlive a network error.
        deps.releasePublish?.(pid);
        throw e;
      }
      if (!res.ok) { deps.releasePublish?.(pid); return reject("publish", res.message); }
      node = res.node;
    }
    await stampStep("publish");
  }

  // (e) the reconciler's verdict
  node = (await db.ref(`shopify_publish/${pid}`).once("value")).val();
  if (node?.state === "live" && node?.liveState === "on") {
    const at = Number(node.liveAt) || await deps.now();
    await stampStep("shopify", { adminUrl: node.adminUrl || null });
    await move(db, pid, "chaining", "done", {
      "destinations": { ...(item.destinations || {}), shopify: { at, title: node.cleanName || null, adminUrl: node.adminUrl || null } },
    }, await deps.now());
    return { pid, outcome: "done" };
  }
  if (node?.state === "blocked" && isHandleCollision(node)) {
    const done = Object.keys(item.renames || {}).length + (chain.renamed ? 1 : 0);
    if (done < MAX_RENAMES) {
      // Ask the namer for a distinct name and go round again: name → Excellent → publish → reconciler.
      const now = await deps.now();
      await db.ref(`shopify_publish/${pid}`).update({ nameRerunRequestedAt: now, nameRerunReason: "the web address of this name is taken — a distinct name is needed" });
      await db.ref(`${ITEMS}/${pid}`).update({
        naming: { status: "pending", since: now, tries: 0, overloads: 0, distinct: true },
        "chain/renameAsk": { from: node.cleanName || null, n: done + 1, at: now },
        "chain/name": null, "chain/condition": null, "chain/publish": null, "chain/stuck": null,
      });
      log(`${pid}: the web address of "${node.cleanName}" is taken — a distinct name was asked for (${done + 1} of ${MAX_RENAMES})`);
      return { pid, outcome: "waiting", step: "name-pending", renaming: true };
    }
    return reject("shopify", `${DUPLICATE}: the web address is still taken after ${MAX_RENAMES} new names — ${String(node.blockedReason || "").replace(/ A new name has been asked for automatically.*$/, "").slice(0, 220)}`);
  }
  if (node?.state === "blocked") return reject("shopify", blockedReasonText(node.blockedReason));
  return { pid, outcome: "waiting", step: "shopify" };
}
