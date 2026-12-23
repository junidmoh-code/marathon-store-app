// ─── SHOPIFY PUBLISHING — THE PER-PRODUCT PAGE ───────────────────────────────
// One product's whole publishing workbench (owner spec 2026-08-14): the list
// on ShopifyPublishView is NAVIGATION — tapping a row lands here, where the
// name is fixed, the condition set, the photos sorted and edited, and the
// product published. Reached by hash route #shopify/{pid}, the same
// list→detail pattern as the admin catalogue's #product/{id} →
// AdminProductDetail (App.jsx); Back is window.history.back() and the list
// restores its scroll position and open category (UserManagement.jsx's
// listScrollRef treatment).
//
// The page carries: the publishing photo set (reorder / primary / remove /
// upload / AI Studio re-shoot — everything that was the row's on-demand strip),
// the editable cleaned name with the live trigger check, the original name
// for reference, the three condition chips, the generated description
// EXACTLY as it will appear on Shopify (same buildDescriptionHtml the
// reconciler pushes — single-sourced in publishShared.js), the current state,
// and ONE primary action: Publish for an awaiting product (behind the same
// going-live confirmation), the On/Off switch for a live one, the blocking
// reason and its cure for a blocked one.
//
// Writes go ONLY to /shopify_publish through the store; every colour and
// spacing value comes from stock/ui.js (PR #365/#366 design, no new tokens).
import React, { useEffect, useMemo, useRef, useState } from "react";
import { FONT, GRAY, GREEN, RED, BLUE_L, GLASS_SOLID, tabOn, tabOff, input as inputStyle, bBlue, bGray, bGreen } from "../stock/ui";
import {
  CONDITIONS, OFFERED_CONDITIONS, checkCleanName, blockStatus, reviewStateFor, effectiveNameFor,
  isOn, isPendingSwitch, canGoLive, effectivePhotoList, effectiveMediaList, normalizedState,
  pendingProposal, proposalApplyBlocker,
} from "./shopifyPublishCore";
import { describeOff } from "./publishAudit";
import { buildDescriptionHtml } from "./publishShared";
import { approveName, publishProduct, setDesiredState, setCondition, setRrpDiscount,
         applyNameProposal, dismissNameProposal } from "./shopifyPublishStore";
import { RRP_DISCOUNT_CHOICES, rrpDiscountPctOf, rrpPreview } from "../../utils/shopifyRrp";
import MediaStrip from "./MediaStrip";
/*@engine*/
import {
  publicFacts, useShopifyProductPageEngine,
} from "./ShopifyProductPage.engine.jsx";
/*@engine end*/

// The uppercase section label used across the full-page views.
const SECTION_LABEL = {
  fontSize: 10.5, letterSpacing: ".14em", textTransform: "uppercase",
  color: GRAY, fontWeight: 700,
};

// ─── SUGGESTED FROM THE PHOTO ────────────────────────────────────────────────
// The vision run (scripts/shopify/vision-name.mjs) reads a product's PHOTO and
// writes a proposed listing name to /shopify_publish/{pid}/nameProposal. It
// applies nothing — this card is where the proposal becomes the name, and it
// exists because the alternative is what Junid has been looking at: a lexicon
// title built from what staff typed, which for 69% of the live storefront is
// the single word "Sneaker" plus a colour.
//
// The card shows BOTH names because the decision is a comparison, and it shows
// the model's identity guess with its own confidence because that guess is a
// GUESS — it never reaches Shopify (it goes to /product_identity for search
// only) and Junid is entitled to see how sure the model claims to be before he
// trusts the description that came with it.
//
// Two buttons, no modal: taking a name is fully undoable (the previous name is
// recorded on the proposal), so it does not earn the going-live dialog's
// friction. Nothing here can put a product on the storefront.
export function NameProposalCard({ product, node, busy, onApply, onDismiss }) {
  const proposal = pendingProposal(node);
  if (!proposal) return null;
  const gate = proposalApplyBlocker(node);
  const identity = proposal.identity;
  const conf = Number(identity?.confidence);
  return (
    <div style={{ border: "1px solid rgba(74,127,255,.35)", background: "rgba(74,127,255,.06)",
                  borderRadius: 12, padding: "12px 13px", marginTop: 10 }}>
      <div style={{ fontSize: 10, letterSpacing: ".12em", textTransform: "uppercase",
                    color: BLUE_L, fontWeight: 800 }}>
        Suggested from the photo
      </div>
      <div style={{ fontSize: 15, fontWeight: 800, color: "#fff", marginTop: 8, lineHeight: 1.35,
                    overflowWrap: "break-word" }}>
        {proposal.name}
      </div>
      <div style={{ fontSize: 11.5, color: GRAY, marginTop: 6, lineHeight: 1.5 }}>
        Now: {proposal.previousName ? `“${proposal.previousName}”` : "no listing name yet"}
      </div>
      {identity?.text && (
        <div style={{ fontSize: 11, color: "rgba(255,255,255,.55)", marginTop: 7, lineHeight: 1.5 }}>
          The model thinks this is <span style={{ color: "#fff", fontWeight: 700 }}>{identity.text}</span>
          {Number.isFinite(conf) ? ` — ${Math.round(conf * 100)}% sure` : ""}.
          {" "}That is a guess for searching in the shop only; it never goes on the storefront.
        </div>
      )}
      {!gate.ok && (
        <div style={{ fontSize: 10.5, color: RED, marginTop: 7 }}>{gate.reason}</div>
      )}
      <div style={{ display: "flex", gap: 8, marginTop: 11 }}>
        <button disabled={busy || !gate.ok} onClick={() => onApply(proposal.proposedAt)}
          style={{ ...bBlue, padding: "7px 12px", fontSize: "0.72rem",
                   opacity: busy || !gate.ok ? 0.5 : 1 }}>
          Use this name
        </button>
        <button disabled={busy} onClick={() => onDismiss(proposal.proposedAt)}
          style={{ ...bGray, padding: "7px 12px", fontSize: "0.72rem" }}>
          Keep the old one
        </button>
      </div>
    </div>
  );
}
/*@lifted core1: publicFacts (ShopifyProductPage.engine.jsx)*/

// ─── THE ONE CONFIRMATION DIALOG ─────────────────────────────────────────────
// The publishing surface's rule is NO MODALS — with one deliberate exception
// (owner spec 2026-08-14): going live. Publishing puts a name on the PUBLIC
// storefront and the name is the compliance-critical field, so it is the most
// prominent thing here and the reviewer confirms it one last time. Switching
// OFF never asks (it only reduces exposure). Cancel is the default focus —
// Enter must never publish blind.
export function PublishConfirmDialog({ facts, busy, onCancel, onConfirm }) {
  const cancelRef = useRef(null);
  useEffect(() => { cancelRef.current?.focus(); }, []);
  // Escape CANCELS — it can never confirm. Together with Cancel holding
  // default focus, every reflex key press (Escape, Enter, Space) does the
  // safe thing: nothing goes public without a deliberate click.
  useEffect(() => {
    if (typeof window === "undefined") return undefined;
    const onKey = (e) => { if (e.key === "Escape" && !busy) onCancel(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [busy, onCancel]);
  return (
    <div onClick={onCancel}
      style={{ position: "fixed", inset: 0, zIndex: 200, background: "rgba(0,0,0,.62)",
               backdropFilter: "blur(5px)", WebkitBackdropFilter: "blur(5px)",
               display: "flex", alignItems: "center", justifyContent: "center", padding: 16 }}>
      <div onClick={(e) => e.stopPropagation()}
        role="dialog" aria-modal="true" aria-label="Put on the public storefront?"
        style={{ ...GLASS_SOLID, width: "100%", maxWidth: 420, padding: "22px 20px", fontFamily: FONT }}>
        <div style={SECTION_LABEL}>
          Put on the public storefront?
        </div>
        <div style={{ fontSize: 19, fontWeight: 800, color: "#fff", marginTop: 10, lineHeight: 1.3, overflowWrap: "break-word" }}>
          {facts.name}
        </div>
        <div style={{ fontSize: 12.5, color: "rgba(255,255,255,.75)", marginTop: 12 }}>
          {facts.condition || "— no condition set —"}
        </div>
        <div style={{ fontSize: 12.5, color: "rgba(255,255,255,.75)", marginTop: 4 }}>
          {facts.price} · {facts.photoCount} photo{facts.photoCount === 1 ? "" : "s"}
        </div>
        <div style={{ fontSize: 11.5, color: GRAY, marginTop: 12, lineHeight: 1.45 }}>
          This makes the product publicly visible on the online store, under exactly the
          name above. Check the name once more — it is what the compliance rules protect.
        </div>
        <div style={{ display: "flex", gap: 8, marginTop: 18 }}>
          <button ref={cancelRef} onClick={onCancel} disabled={busy} style={{ ...bGray, flex: 1 }}>Cancel</button>
          <button onClick={onConfirm} disabled={busy} style={{ ...bGreen, flex: 1 }}>
            {busy ? "Saving…" : "Put it live"}
          </button>
        </div>
      </div>
    </div>
  );
}

// ─── PHOTOS AND VIDEOS ───────────────────────────────────────────────────────
// The product's ordered publishing media — MediaStrip.jsx (it replaced the
// photo-only PhotoStrip on 6 Oct 2026, keeping its select-then-act pattern).

// ─── THE PAGE ────────────────────────────────────────────────────────────────
// `node` is the loaded /shopify_publish body (or null for a never-seen
// product) — the view mounts this page only once the body is in hand, exactly
// like a list section waits for its bodies, so the editable draft can seed
// from the node at mount. onChanged folds every committed write back into the
// view's state (the store returns the committed node — no refetch).
export default function ShopifyProductPage({ product, node, onBack, onChanged }) {/*@lifted useShopifyProductPageEngine (ShopifyProductPage.engine.jsx)*/
  const {
    effective, draft, setDraft, busy, error, setError, confirming, setConfirming, on, pending, photoList, videoCount, verdict, blocked, staleNote,
    isLive, offStory, nameLocked, nameSaved, needsSave, run, approve, requestPublish, requestSwitchOn, confirmGoLive, dialogName, descriptionHtml, price,
  } = useShopifyProductPageEngine({ product, node, onBack, onChanged });/*@back*/

  const section = (label, children) => (
    <div style={{ padding: "16px 2px 4px" }}>
      <div style={SECTION_LABEL}>{label}</div>
      <div style={{ marginTop: 9 }}>{children}</div>
    </div>
  );

  return (
    <div style={{ minHeight: "100vh", background: "#000", color: "#fff", fontFamily: FONT, maxWidth: 880, margin: "0 auto", overflowX: "hidden", paddingBottom: 40 }}>
      {/* TOP BAR — same shape as the list page's (LabelPrintView treatment) */}
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", padding: "50px 14px 12px" }}>
        {/* A real button, not a clickable div: this is the way back out of a
            page that owns every editing action (reviewer finding,
            2026-08-14). Styled to match the other full-page views' back
            control exactly — same tokens, no new values. */}
        <button onClick={onBack} type="button"
          style={{ background: "rgba(255,255,255,.06)", border: "1px solid rgba(255,255,255,.1)", borderRadius: 10, padding: "8px 14px", display: "flex", alignItems: "center", gap: 6, cursor: "pointer", fontFamily: FONT }}>
          <span style={{ fontSize: 12, color: "rgba(255,255,255,.7)" }}>← Publishing</span>
        </button>
        <div style={{ textAlign: "center" }}>
          <div style={{ fontSize: 10, color: "rgba(255,255,255,.4)", letterSpacing: "0.5px" }}>Viewing as:</div>
          <div style={{ fontSize: 15, fontWeight: 700, color: "#4A7FFF", letterSpacing: "0.5px" }}>SHOPIFY PRODUCT</div>
        </div>
        <div style={{ width: 92 }} />
      </div>

      <div style={{ padding: "0 14px" }}>
        {/* HEADER — original name (the reference), price, state */}
        <div style={{ padding: "6px 2px 0" }}>
          <div style={{ fontSize: 12, color: "rgba(255,255,255,.4)" }}>
            In the shop system: {product.name}
          </div>
          <div style={{ fontSize: 12, color: "rgba(255,255,255,.6)", marginTop: 4 }}>
            {price > 0 ? `R ${price.toFixed(2)}` : "no price set"} · {photoList.photos.length} photo{photoList.photos.length === 1 ? "" : "s"}
            {videoCount > 0 ? ` · ${videoCount} video${videoCount === 1 ? "" : "s"}` : ""}
          </div>
        </div>

        {section("Photos and videos — the first photo is what customers see", (
          <MediaStrip product={product} node={node} onChanged={onChanged} />
        ))}

        {section("Listing name — what the storefront shows", (
          <>
            <input
              value={draft}
              disabled={busy || nameLocked}
              onChange={(e) => { setDraft(e.target.value); if (error) setError(null); }}
              onKeyDown={(e) => {
                if (e.key !== "Enter") return;
                e.preventDefault();
                approve(); // Enter saves; it NEVER publishes — that path always goes through the dialog.
              }}
              placeholder={effective.needsAI ? `needs a name — ${effective.reason}` : "Cleaned listing name…"}
              style={{ ...inputStyle, width: "100%", boxSizing: "border-box",
                       border: !verdict.ok && draft !== "" ? "1px solid rgba(248,113,113,.6)" : inputStyle.border }}
            />
            {!verdict.ok && draft !== "" && (
              <div style={{ fontSize: 10.5, color: RED, marginTop: 4 }}>{verdict.problems.join(" · ")}</div>
            )}
            {nameLocked ? (
              // NOT a dead sentence any more. "Switch it off to rename" was the
              // instruction that produced the whole "products go off by
              // themselves" report (docs/PUBLISH-AUTO-OFF.md): people followed
              // it, the switch recorded nothing, and the row afterwards could
              // only say "off". The action is here, it records off_to_rename,
              // and the row then says so and offers Publish once the new name
              // is saved.
              <div style={{ marginTop: 5 }}>
                <div style={{ fontSize: 10, color: GRAY }}>
                  Listing is ON — it has to come off the shop to be renamed. The reconciler
                  re-syncs the name at the next turn-on.
                </div>
                <button disabled={busy} onClick={() => run(
                  () => setDesiredState(product.id, node, "off", {
                    reasonCode: "off_to_rename",
                    detail: "switched off from the product page so its listing name could be changed",
                  }),
                  (res) => onChanged(product.id, res.node))}
                  style={{ ...bGray, padding: "7px 12px", fontSize: "0.72rem", marginTop: 7 }}>
                  Take it off the shop to rename
                </button>
              </div>
            ) : needsSave && verdict.ok ? (
              <button disabled={busy} onClick={approve}
                style={{ ...bBlue, padding: "7px 12px", fontSize: "0.72rem", marginTop: 7 }}>
                Save name
              </button>
            ) : nameSaved ? (
              <div style={{ fontSize: 10, color: GRAY, marginTop: 5 }}>Name saved.</div>
            ) : null}
            <NameProposalCard
              product={product} node={node} busy={busy}
              onApply={(seenProposedAt) => run(() => applyNameProposal(product.id, node, seenProposedAt), (res) => {
                // The input is a draft the reviewer may have typed into; the
                // saved name has just changed under it, so it follows.
                setDraft(res.node?.cleanName || draft);
                onChanged(product.id, res.node);
              })}
              onDismiss={(seenProposedAt) => run(() => dismissNameProposal(product.id, node, seenProposedAt),
                                   (res) => onChanged(product.id, res.node))}
            />
          </>
        ))}

        {section("Condition — sets the grade in the description", (
          <>
            <div style={{ display: "flex", flexWrap: "wrap", gap: 5 }}>
              {OFFERED_CONDITIONS.map((c) => (
                <button key={c} disabled={busy || nameLocked}
                  onClick={() => run(() => setCondition(product.id, node, c), (res) => onChanged(product.id, res.node))}
                  style={{ ...(node?.condition === c ? tabOn : tabOff), padding: "6px 11px", fontSize: "0.72rem" }}>
                  {c}
                </button>
              ))}
            </div>
            {nameLocked && (
              <div style={{ fontSize: 10, color: GRAY, marginTop: 5 }}>
                Listing is ON — switch it off to change the condition.
              </div>
            )}
          </>
        ))}

        {section("RRP on the website — struck through above the price", (
          price > 0 ? (
            <>
              <div style={{ display: "flex", flexWrap: "wrap", gap: 5 }}>
                {RRP_DISCOUNT_CHOICES.map((pct) => (
                  <button key={pct} disabled={busy || !node?.state}
                    onClick={() => run(() => setRrpDiscount(product.id, node, pct), (res) => onChanged(product.id, res.node))}
                    style={{ ...(rrpDiscountPctOf(node) === pct ? tabOn : tabOff), padding: "6px 11px", fontSize: "0.72rem" }}>
                    {`${pct}%`}
                  </button>
                ))}
              </div>
              <div style={{ fontSize: 12, color: "rgba(255,255,255,.75)", marginTop: 6 }}>
                {rrpPreview(price, rrpDiscountPctOf(node))?.label}
              </div>
              <div style={{ fontSize: 10, color: GRAY, marginTop: 4 }}>
                {node?.state
                  ? "Shown on Shopify only — the till price never changes. The website updates within a few minutes."
                  : "Available once the product is in publishing."}
              </div>
            </>
          ) : (
            <div style={{ fontSize: 11.5, color: GRAY }}>No price set — no RRP is shown on the website.</div>
          )
        ))}

        {section("Description — exactly as it will appear on Shopify", (
          descriptionHtml ? (
            <div
              style={{ border: "1px solid rgba(255,255,255,.08)", borderRadius: 10, padding: "12px 14px",
                       fontSize: 12.5, lineHeight: 1.55, color: "rgba(255,255,255,.75)" }}
              // The EXACT template the reconciler pushes (publishShared.js) —
              // fixed copy plus the escaped condition string, no user html.
              dangerouslySetInnerHTML={{ __html: descriptionHtml }}
            />
          ) : (
            <div style={{ fontSize: 11.5, color: GRAY }}>
              Pick a condition grade — the description is generated from it, and there is no default.
            </div>
          )
        ))}

        {/* STATE + THE PRIMARY ACTION */}
        <div style={{ marginTop: 18, borderTop: "1px solid rgba(255,255,255,.08)", padding: "14px 2px 0" }}>
          {blocked && (
            <div style={{ fontSize: 12, color: RED, fontWeight: 700, lineHeight: 1.5 }}>
              ⛔ Blocked: {blocked}
              <div style={{ fontSize: 11, color: GRAY, fontWeight: 400, marginTop: 4 }}>
                Fix the reason above, then Publish again — publishing clears the block and the
                reconciler re-checks everything before anything goes public.
              </div>
            </div>
          )}
          {staleNote && (
            <div style={{ fontSize: 11, color: GRAY, lineHeight: 1.5, marginBottom: 8 }}>{staleNote}</div>
          )}
          {isLive && (
            <div style={{ fontSize: 11, color: GRAY, marginBottom: 8 }}>
              {on
                ? (node?.liveAt ? `Went live ${new Date(node.liveAt).toLocaleDateString()}` : "Live")
                : (offStory?.text || "On Shopify, not published")}
              {node?.adminUrl && (
                <>
                  {" · "}
                  <a href={node.adminUrl} target="_blank" rel="noreferrer" style={{ color: BLUE_L }}>
                    Shopify admin ↗
                  </a>
                </>
              )}
            </div>
          )}
          {/* THE RETURN LEG, SAID OUT LOUD. A product taken off to be renamed,
              whose new name has since been saved, is finished waiting — and
              nothing in the app ever said so, which is why 97 of them have sat
              off since 22 August. This is a SENTENCE, not an action: nothing
              here switches a product on. */}
          {isLive && !on && offStory?.renamedSince && (
            <div style={{ fontSize: 11.5, color: GREEN, fontWeight: 700, marginBottom: 8, lineHeight: 1.5 }}>
              The new name is saved — this is ready to go back on the shop.
            </div>
          )}

          {isLive ? (
            // The on/off switch. OFF is instant intent — reversible, reduces
            // exposure, no dialog. ON re-confirms with the same dialog as
            // Publish. While pending, the switch waits for the reconciler.
            <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
              {pending && (
                <span style={{ fontSize: 11, color: BLUE_L }}>
                  Saved — waiting for the reconciler run to update Shopify.
                </span>
              )}
              <button disabled={busy || pending || on} onClick={requestSwitchOn}
                style={{ ...(on ? tabOn : tabOff), padding: "8px 16px", fontSize: "0.76rem" }}>
                On
              </button>
              <button disabled={busy || pending || !on}
                onClick={() => run(() => setDesiredState(product.id, node, "off", {
                  reasonCode: "switched_off",
                  detail: "switched off with the On/Off control on the product page",
                }), (res) => onChanged(product.id, res.node))}
                style={{ ...(!on ? tabOn : tabOff), padding: "8px 16px", fontSize: "0.76rem" }}>
                Off
              </button>
            </div>
          ) : pending ? (
            // A publish intent the reconciler hasn't applied yet — cancellable
            // without a dialog (cancelling only reduces exposure).
            <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
              <span style={{ fontSize: 11, color: BLUE_L }}>
                Saved — waiting for the reconciler run to send it to Shopify.
              </span>
              <button disabled={busy}
                onClick={() => run(() => setDesiredState(product.id, node, "off", {
                  reasonCode: "publish_cancelled",
                  detail: "the pending publish was cancelled from the product page",
                }), (res) => onChanged(product.id, res.node))}
                style={{ background: "none", border: "none", cursor: "pointer", fontFamily: FONT,
                         fontSize: "0.76rem", fontWeight: 700, color: GRAY, padding: "8px 4px" }}>
                Cancel
              </button>
            </div>
          ) : (
            <button disabled={busy || !verdict.ok} onClick={requestPublish}
              style={{ ...bBlue, padding: "10px 18px", fontSize: "0.82rem", opacity: verdict.ok ? 1 : 0.4 }}>
              Publish
            </button>
          )}
          {error && <div style={{ fontSize: 11, color: RED, fontWeight: 700, marginTop: 8 }}>{error}</div>}
        </div>
      </div>

      {confirming && (
        <PublishConfirmDialog
          facts={publicFacts(product, node, dialogName)}
          busy={busy}
          onCancel={() => setConfirming(null)}
          onConfirm={confirmGoLive}
        />
      )}
    </div>
  );
}
