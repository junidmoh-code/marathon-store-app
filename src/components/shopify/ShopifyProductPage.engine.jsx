// ─── ENGINE of ShopifyProductPage.jsx ───
// Moved out of ShopifyProductPage.jsx word for word by scripts/diag/newapp/lift.mjs (S145-REDESIGN).
// Made by the lifter: do not edit. The old screen and the new app both run THIS code. The text
// between "@lift" and "@end" is the original; src/engine/lift.test.js proves nothing changed.
// useShopifyProductPageEngine: one product's publishing page: name, condition, RRP, publish, on and off
import { useEffect, useMemo, useRef, useState } from "react";
import { CONDITIONS, checkCleanName, blockStatus, reviewStateFor, effectiveNameFor, isOn, isPendingSwitch, canGoLive, effectivePhotoList, effectiveMediaList, normalizedState } from "./shopifyPublishCore";
import { describeOff } from "./publishAudit";
import { buildDescriptionHtml } from "./publishShared";
import { approveName, publishProduct, setDesiredState } from "./shopifyPublishStore";

/*@lift core1*/

// What the storefront would show — the facts the confirmation dialog states.
// The photo count prices the EFFECTIVE publishing set (custom list when one
// exists, else the record's photos) — the same set the reconciler pushes.
function publicFacts(product, node, name) {
  const price = Number(product?.retailPrice);
  return {
    name,
    condition: node?.condition || null,
    price: price > 0 ? `R ${price.toFixed(2)}` : "no price set",
    photoCount: effectivePhotoList(product, node).photos.length,
  };
}/*@end core1*/

export {
  publicFacts,
};

export function useShopifyProductPageEngine({ product, node, onBack, onChanged }) {/*@lift useShopifyProductPageEngine*/
  const effective = useMemo(() => effectiveNameFor(product, node), [product, node]);
  const [draft, setDraft] = useState(effective.name);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const [confirming, setConfirming] = useState(null); // "publish" | "switch-on"

  const state = reviewStateFor(node);
  const on = isOn(node);
  const pending = isPendingSwitch(node);
  const photoList = useMemo(() => effectivePhotoList(product, node), [product, node]);
  const mediaCount = useMemo(() => effectiveMediaList(product, node).items.length, [product, node]);
  const videoCount = mediaCount - photoList.photos.length;
  const verdict = checkCleanName(draft); // the LIVE trigger check
  const { blocked, staleNote } = blockStatus(node, effectiveNameFor(product, node).name);
  const isLive = state === "live";
  // Why it came off the shop, in one sentence — null while it is on. DECLARED
  // AFTER isLive, not beside `on`: a const read before its declaration is in
  // the temporal dead zone and throws at render.
  const offStory = isLive && !on ? describeOff(node) : null;
  // An edit after approval un-approves in the UI: saving returns to approving
  // until the new text is signed off, so Publish can never ship a name the
  // reviewer hasn't actually confirmed (the dialog shows the draft verbatim).
  // A live-OFF product's name is editable too (the reconciler re-syncs it at
  // turn-on) — and the switch refuses to go On while an edit sits unsaved
  // (the dialog must show the name that will ship).
  const nameLocked = isLive && on;
  const nameSaved = !!node?.cleanName && draft.trim() === node.cleanName;
  const needsSave = !nameLocked && draft.trim() !== "" && !nameSaved;

  // The source recorded on approval: an untouched saved name keeps its
  // provenance, an untouched lexicon suggestion records "lexicon", any edit
  // is "manual".
  const sourceForDraft = () =>
    node?.cleanName && draft.trim() === node.cleanName ? (node.cleanNameSource || "manual")
      : effective.source === "lexicon" && draft.trim() === effective.name ? "lexicon"
      : "manual";

  // finally-reset: the store never throws today, but a page frozen for the
  // session because a future caller broke that invariant is too costly.
  const run = async (fn, after) => {
    setBusy(true); setError(null);
    try {
      const res = await fn();
      if (!res?.ok) { setError(res?.message || "Not saved."); return; }
      after?.(res);
    } catch (e) {
      setError(String(e?.message || e));
    } finally {
      setBusy(false);
    }
  };

  const approve = () => {
    if (busy || !verdict.ok || !needsSave) return;
    run(() => approveName(product.id, node, draft, sourceForDraft()),
        (res) => onChanged(product.id, res.node));
  };

  // Publish: the condition gate is checked BEFORE the dialog opens — a dialog
  // stating "no condition" would be confirming a write the store refuses
  // anyway. The photo gate is the same one the reconciler enforces, surfaced
  // NOW instead of as a blocked row minutes after a script run.
  const requestPublish = () => {
    if (busy || !verdict.ok) return;
    if (!canGoLive(node)) {
      setError("Pick a condition grade first — a product cannot go live without one.");
      return;
    }
    if (photoList.photos.length === 0) {
      setError("No photos — add one above; an imageless product cannot go live.");
      return;
    }
    setConfirming("publish");
  };

  const requestSwitchOn = () => {
    if (busy) return;
    if (needsSave) { setError("Save the edited name first."); return; }
    // The name that would ship must be a real, valid one BEFORE the dialog
    // opens. A legacy node (pre-migration "draft") can reach this switch with
    // no cleanName at all, and if the lexicon can't clean its title either
    // the draft is empty — the dialog would then ask Junid to confirm putting
    // a blank name on the storefront. The dialog is exactly where the
    // compliance-critical field gets signed off; it must never be blank
    // (reviewer finding, 2026-08-14).
    const shipping = node?.cleanName || draft.trim();
    const shippingVerdict = checkCleanName(shipping);
    if (!shippingVerdict.ok) {
      setError(`Give this product a listing name first — ${shippingVerdict.problems.join(" · ")}.`);
      return;
    }
    if (photoList.photos.length === 0) {
      setError("No photos — add one above; an imageless product cannot go live.");
      return;
    }
    setConfirming("switch-on");
  };

  const confirmGoLive = () => {
    const write = confirming === "publish"
      ? () => publishProduct(product.id, node, draft, sourceForDraft())
      : () => setDesiredState(product.id, node, "on");
    run(write, (res) => onChanged(product.id, res.node));
    setConfirming(null);
  };

  const dialogName = confirming === "switch-on" ? (node?.cleanName || draft.trim()) : draft.trim();

  // ─── THE CONFIRMATION CANNOT OUTLIVE ITS FACTS ─────────────────────────────
  // The node changes UNDER this page: the reconciler runs outside the session
  // and the list refreshes pending nodes on a tick while the user sits here. A
  // dialog that opened against an awaiting product and is still on screen after
  // that product went live is stating facts that are no longer true, and
  // confirming it would fire a write the store refuses anyway.
  //
  // The test is a SNAPSHOT of the publishing state the dialog was raised
  // against, compared field by field — not a hand-written list of the
  // transitions I happened to think of. An intent flipped off in another
  // session leaves `state` and the live state untouched, so a
  // transition-by-transition check would have missed it and let the
  // confirmation re-arm a publish the operator had just cancelled elsewhere.
  const confirmBasis = useRef(null);
  const stateNow = `${normalizedState(node)}|${node?.liveState ?? "-"}|${node?.desiredState ?? "-"}`;
  useEffect(() => {
    if (!confirming) { confirmBasis.current = null; return; }
    if (confirmBasis.current === null) { confirmBasis.current = stateNow; return; }
    if (confirmBasis.current === stateNow) return;
    confirmBasis.current = null;
    setConfirming(null);
    setError("This product's publishing state changed while the confirmation was open — nothing was sent. The page below now shows where it actually is.");
  }, [confirming, stateNow]);

  // The description preview — the EXACT html the reconciler pushes, or the
  // plain reason there is none yet. buildDescriptionHtml throws on an unset
  // condition (NO default), so gate before calling.
  const descriptionHtml = CONDITIONS.includes(node?.condition) ? buildDescriptionHtml(node.condition) : null;

  const price = Number(product?.retailPrice);/*@end useShopifyProductPageEngine*/
  return {
    effective, draft, setDraft, busy, setBusy, error, setError, confirming, setConfirming, state, on, pending, photoList, mediaCount, videoCount,
    verdict, blocked, staleNote, isLive, offStory, nameLocked, nameSaved, needsSave, sourceForDraft, run, approve, requestPublish, requestSwitchOn,
    confirmGoLive, dialogName, confirmBasis, stateNow, descriptionHtml, price,
  };
}
