// ─── P13-cleanup: pieces the duplicates, merge and clean-up screens share ─────
// Drawing only, and one hand-over. No read, no write, no sum: every number on
// these rows comes from the old code (hubCleanupCore.locationsHolding, the lifted
// engines), exactly as today.
import React, { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from "react";
import { copyText } from "../../components/shared/IdentityLine.engine.jsx";
import { labelFor } from "../../components/stock/locations";
import { formatStyleCodeForDisplay } from "../../utils/styleCode";
import { useNav, useScreen } from "../nav";
import { writeSwitch } from "../writes";
import { CART_FIRST, useLeave } from "./lead-exits";
import { ProductPic } from "./shared";

// ── The merge hand-over ──────────────────────────────────────────────────────
// Today every caller draws <MergeProducts …/> over itself while its own `merge`
// state is set, and passes its live allStock, onEnsureStock, onClose and onMerged.
// Here the merge is a screen of its own (stock.duplicates.merge). The caller keeps
// its engine (it stays mounted under the pushed screen) and offers the SAME props,
// live, through this store; the merge screen reads them. Closing the merge screen
// calls the caller's own onClose, exactly as today's ✕ Close did.
let offer = null; const subs = new Set();
const tell = () => subs.forEach((f) => f());
const setOffer = (v) => { if (offer !== v) { offer = v; tell(); } };
export const useMergeOffer = () => useSyncExternalStore((f) => { subs.add(f); return () => subs.delete(f); }, () => offer);

/** In the screen that owns the merge state: props is what today's caller passes to MergeProducts, or null while closed. */
/** key: which door the merge opens through. Today a stock admin opens it from the Stock console's Duplicates tab (card
 *  stock_admin) and a hub counter from the Duplicates card (hub_count): two keys, one screen, each with its own card. */
export function useOfferMerge(props, backTitle, key = "stock.duplicates.merge") {
  const nav = useNav(), scr = useScreen(); const open = !!props; const id = useRef(0); const mine = useRef(null);
  useLayoutEffect(() => {
    if (open) { if (!mine.current) mine.current = { n: ++id.current }; setOffer({ ...props, from: scr.id, n: mine.current.n, door: key }); }
    else { mine.current = null; if (offer && offer.from === scr.id) setOffer(null); }
  });
  useEffect(() => { if (open) nav.push(key, { title: backTitle }); }, [open]);   // eslint-disable-line react-hooks/exhaustive-deps
}

// ── Buttons that write: off until tested (Junid, 23 Dec 22:55) ───────────────
// The preview runs on the shop's live data. Every button of this package that writes stays switched off, with
// "Not tested yet" beside it, until its same-writes job (scripts/diag/newapp/writes/P13-cleanup.mjs) AND its
// review have passed. The ONE switch (src/next/writes.js): a job goes in PASSED as `job: true` only with its named
// passed test and review. Every button is disabled while !mayWrite(job), and its handler starts with
// `if (!mayWrite(job)) return;`. One key per write job:
//   merge       mergeProducts (MergeProducts.engine.jsx commit)
//   notSame     duplicatesResolve "dismissed" (DuplicatesReview)
//   notThisOne  duplicatesResolve "exclude" (DuplicatesReview)
//   labelRead   the PAID tongue-label reader (readStyleCodeLabel, learnLabelLayout) on Merge's "which product is it really?"
// Hub Clean-up (P13-cleanup-hub.jsx) uses the same switch with its own keys, one per write job.
export const PASSED = {
  // notThisOne: job "P13-cleanup-s/possible duplicates: three in a group, Not This One"; run 51461979195 (batch 3,
  // LOOK, provisional: must pass again on batch 4 version B); review R1 keys-P12-P13 / keys-P11-P16 PASS.
  notThisOne: true,
};
export const mayWrite = writeSwitch(PASSED);
/** Beside a switched-off button. */
export const Untested = () => <span className="nx-t-c1 nx-yellow" data-testid="untested" style={{ display: "block", textAlign: "center", marginTop: 4 }}>Not tested yet</span>;
/** In place of the paid tongue-label reader while "labelRead" is off: the reader is not mounted at all (no camera, no
 *  paid read). Its options stay one tap away in the current app. door: the screen key to open there. */
export function ReaderOff({ door }) {
  const { held, leave } = useLeave();   // leaving goes through lead-exits: off while a cart or an order is in hand
  return (
  <div style={{ display: "grid", gap: 8 }} data-testid="reader-off">
    <Untested />
    <button type="button" className="nx-btn nx-btn--tint" data-act="reader-current" disabled={held} onClick={() => leave(door)}>Read the Label in the Current App</button>
    {held && <span className="nx-t-c1 nx-l2" style={{ textAlign: "center" }}>{CART_FIRST}</span>}
  </div>
  );
}

// ── Drawing ──────────────────────────────────────────────────────────────────
/** Every location with its quantity, as today's chips. locs comes from locationsHolding. */
export function StockChips({ locs, registry, sizes, empty }) {
  if (!locs || !locs.length) return empty ? <span className="nx-t-fn nx-l2">{empty}</span> : null;
  return (
    <span style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
      {locs.map((l) => (
        <span key={l.loc} className="nx-tag" style={{ height: "auto", minHeight: 24, whiteSpace: "normal", color: l.qty < 0 ? "var(--m-red)" : undefined }}>
          {labelFor(l.loc, registry)} {l.qty}{sizes && l.sizeText ? <span className="nx-l3" style={{ fontWeight: 400 }}>&nbsp;{l.sizeText}</span> : null}
        </span>
      ))}
    </span>
  );
}

/** One code or wording, copied in one tap, as today's IdentityLine chip: "✓ copied" or "copy failed" for 1.4 s.
 *  The copy itself is today's copyText (lifted from IdentityLine.jsx); this only draws. */
function CopyChip({ text, label, plain }) {
  const [state, setState] = useState(null);
  const timer = useRef(null);
  useEffect(() => () => { if (timer.current) clearTimeout(timer.current); }, []);
  return (
    <button type="button" className={`nx-cap ${plain ? "nx-cap--grey" : "nx-cap--tint"}`} data-act="copy" title={`Tap to copy ${text}`}
      style={{ pointerEvents: "auto", position: "relative", zIndex: 1, minHeight: 44, maxWidth: "100%", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}
      onClick={async (e) => {
        e.stopPropagation();
        const ok = await copyText(text);
        setState(ok ? "copied" : "failed");
        if (timer.current) clearTimeout(timer.current);
        timer.current = setTimeout(() => { timer.current = null; setState(null); }, 1400);
      }}>
      {state === "copied" ? "✓ copied" : state === "failed" ? "copy failed" : (label || text)}
    </button>
  );
}

/** The codes and label wordings a product answers to, each copyable in one tap (today's IdentityLine). */
export function IdentityText({ codes = [], aliases = [], empty }) {
  const c = (codes || []).filter(Boolean);
  if (!c.length && !(aliases || []).length) return <span className="nx-t-fn nx-l3">{empty}</span>;
  return (
    <span style={{ display: "flex", flexWrap: "wrap", gap: 6, alignItems: "center" }}>
      {c.length > 0 && <span className="nx-t-c1 nx-l2">Code</span>}
      {c.map((x) => <CopyChip key={`c_${x}`} text={x} label={formatStyleCodeForDisplay(x) || x} />)}
      {(aliases || []).length > 0 && <span className="nx-t-c1 nx-l2">Label Says</span>}
      {(aliases || []).map((t, i) => { const words = Array.isArray(t) ? t.join(" ") : String(t); return <CopyChip key={`a_${i}`} text={words} plain />; })}
    </span>
  );
}

/** Today's CandidateCards: photo, name, the number that matched, why. The whole row picks. */
export function CandidateRows({ suggestions, limit, photo = 76, cta = "Tap", disabled, onPick }) {
  return (suggestions || []).slice(0, limit ?? (suggestions || []).length).map((s) => (
    <div key={s.product.id} className="nx-item" style={{ "--nx-ph": `${photo}px`, minHeight: photo + 16 }}>
      <button type="button" className="nx-item__tap" data-act="pick" aria-label={`${cta}: ${s.product.name || "Unnamed product"}`} disabled={disabled} onClick={() => onPick(s.product)} />
      <ProductPic product={s.product} size={photo} />
      <span className="nx-row__t">
        <span className="nx-clip2">{s.product.name || "Unnamed product"}</span>
        {s.code && <span className="nx-t-fn nx-l2">{formatStyleCodeForDisplay(s.code)}{s.field === "pending" ? " (pending)" : ""}</span>}
        <span className="nx-t-fn nx-amber">{(s.reasons || []).join(" · ")}</span>
      </span>
    </div>
  ));
}

/** A plain wide button under a list, as "Show more" is today. */
export const MoreButton = ({ children, onClick, disabled, act = "more" }) => (
  <div className="nx-under"><button type="button" className="nx-btn nx-btn--grey" data-act={act} disabled={disabled} onClick={onClick}>{children}</button></div>
);
