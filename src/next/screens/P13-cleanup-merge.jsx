// ─── MERGE PRODUCTS (P13-cleanup: stock.duplicates.merge, C116-C119) ─────────
// Today: src/components/stock/MergeProducts.jsx, drawn over whichever screen opened it (Possible Duplicates,
// the Stock console's Duplicates tab, Hub Clean-up's Leftovers and register panel). Its logic is lifted word for
// word into MergeProducts.engine.jsx: the target search, the label read, the plan, and the ONE write, the
// server's mergeProducts call. This file only draws.
// The confirm step is today's, in the same order and the same meaning: both products side by side, GOES AWAY
// and SURVIVES, what happens at each location, and one red MERGE button that stays off until the outcome is
// known. Nothing else merges.
// The opener keeps its own engine and hands its props over live (P13-cleanup-shared.jsx). Back is today's
// "✕ Close": it calls the opener's onClose. Done calls the opener's onMerged, as today.
import React, { useEffect, useRef } from "react";
import { useMergeProductsEngine, useOutcomePlanEngine, PAGE, PLAN_ERROR } from "../../components/stock/MergeProducts.engine.jsx";
import CameraScanner from "../../components/stock/CameraScanner.jsx";
import { TongueLabelReader } from "../../components/stock/TongueLabelReader.jsx";
import { locationsHolding } from "../../components/stock/hubCleanupCore";
import { sizeLabelOf } from "../../components/stock/hubCountCore";
import { rowLabel } from "../../components/stock/mergeSearch";
import { labelFor } from "../../components/stock/locations";
import { outcomeLines } from "../../components/stock/mergeDisposition";
import { identityFor } from "../../utils/labelIdentity";
import { Button, Cover, Group, Page, Row, Search, State, Warn } from "../kit";
import { useNav } from "../nav";
import { CART_FIRST, useLeave } from "./lead-exits";
import { ProductPic } from "./shared";
import { CandidateRows, IdentityText, MoreButton, ReaderOff, StockChips, mayWrite, Untested, useMergeOffer } from "./P13-cleanup-shared";

export function MergeScreen() {
  const P = useMergeOffer();
  if (!P) return <Page title="Merge Products" large={false}><State icon="swap" title="Nothing to Merge" text="Open a merge from Duplicates or Hub Clean-up." /></Page>;
  return <MergeBody key={P.n} P={P} />;
}

function MergeBody({ P }) {
  const nav = useNav();
  const E = useMergeProductsEngine(P);
  // Leaving this screen without Done is today's ✕ Close.
  const live = useRef(P); live.current = P; const finished = useRef(false);
  useEffect(() => () => { if (!finished.current) live.current.onClose?.(); }, []);
  const done = () => { finished.current = true; nav.pop(); live.current.onMerged?.(); };
  const { loser, survivor } = E;
  return (
    <>
      <Page title="Merge Products" large={false}>
        {E.done ? (
          <State icon="check" title="Merged."
            text={`${E.done.moved?.length || 0} stock cell${(E.done.moved?.length || 0) === 1 ? "" : "s"} joined · ${E.done.removed?.length || 0} already counted and removed · ${E.done.barcodesRepointed?.length || 0} barcode${(E.done.barcodesRepointed?.length || 0) === 1 ? "" : "s"} repointed${E.done.duplicateRowClosed ? " · duplicate flag closed" : ""}`}
            action={{ text: "Done", kind: "fill", onClick: done }} />
        ) : !survivor ? <PickTarget E={E} P={P} /> : <Confirm E={E} P={P} loser={loser} survivor={survivor} />}
      </Page>
      {/* C119: the shop barcode sticker scanner, today's own component; Close and the phone's back turn it off. */}
      <Cover open={E.cameraOpen} onClose={() => E.setCameraOpen(false)} title="Scan the real shoe">
        {E.cameraOpen && <CameraScanner title="Scan the real shoe" onScan={E.handleScan} onClose={() => E.setCameraOpen(false)} />}
      </Cover>
    </>
  );
}

// ── Step 1 (C116): which product is it really? ───────────────────────────────
function PickTarget({ E, P }) {
  const { loser, suggest } = E;
  const { held, leave } = useLeave();
  const pick = (p) => { E.setSurvivor(p); E.setError(""); };   // the tap wired to the engine's own setters, as today (line 260)
  return (
    <>
      <Group header="Merging Away">
        <div className="nx-item" style={{ "--nx-ph": "60px" }}>
          <ProductPic product={loser} size={60} />
          <span className="nx-row__t"><span className="nx-clip2">{loser ? rowLabel(loser) : ""}</span></span>
        </div>
      </Group>
      <Group header="Which Product Is It Really?"><div style={{ padding: 12 }}>
        {mayWrite("labelRead") ? <TongueLabelReader big busy={E.busy || E.reading || !mayWrite("labelRead")} onCode={(c, m) => { if (!mayWrite("labelRead")) return; E.handleLabelCode(c, m); }} onTokens={(t, m) => { if (!mayWrite("labelRead")) return; E.handleLabelTokens(t, m); }} /> : <ReaderOff door={P.door || "stock.duplicates.merge"} />}
      </div></Group>
      {suggest && (
        <Group header="From the Label" footer={<>
          {suggest.sweepFailed && <Warn text="The label-code index could not be reached. This label's other numbers were not fully checked." />}
          {suggest.unloadedIds?.length > 0 && <Warn text={`${suggest.unloadedIds.length} further product${suggest.unloadedIds.length === 1 ? "" : "s"} answer${suggest.unloadedIds.length === 1 ? "s" : ""} to this label but could not be loaded. Reload before trusting this list.`} />}
        </>}>
          <div className={`nx-t-fn ${suggest.exactCount ? "nx-l2" : "nx-yellow"}`} style={{ padding: "10px var(--m-side)" }}>
            {suggest.exactCount === 1
              ? "This label found one product. Tap it if it's the shoe in your hand. The rows beneath are the closest others."
              : suggest.exactCount > 1
                ? `This label's numbers found ${suggest.exactCount} products. Tap the right one. The rows beneath are the closest others.`
                : suggest.rows.length
                  ? "Nothing matched this label closely. These are the closest we have. Tap the photo that is the shoe in your hand, or search by name below."
                  : "Nothing matched this label, and there is nothing else in this catalogue to offer. Search by name below."}
          </div>
          <CandidateRows suggestions={suggest.rows} photo={96} disabled={E.busy} onPick={pick} />
        </Group>
      )}
      {/* Today "show me everything" builds its list inside the old drawing (MergeProducts.jsx 269-272), which the lifter
          cannot take and which may not be copied: here it opens today's app. */}
      {suggest && <MoreButton act="show-all" disabled={held} onClick={() => leave(P.door || "stock.duplicates.merge")}>It's Not One of These — Show Me Everything in Today's App</MoreButton>}
      <div style={{ marginTop: 8 }}><Search value={E.query} onChange={E.setQuery} placeholder="Or search by name" /></div>
      {E.error && <div className="nx-t-fn nx-red" role="alert" style={{ padding: "0 var(--m-side) 10px" }}>{E.error}</div>}
      <Group header={E.candidates.length === 0
        ? (E.pool.length === 0 ? "There is nothing else in this catalogue to merge into." : "Nothing matches that. Clear the box to see everything.")
        : `${E.candidates.length} product${E.candidates.length === 1 ? "" : "s"}${E.query.trim() ? " match" : ""} · showing ${Math.min(E.limit, E.candidates.length)}`}>
        {E.candidates.slice(0, E.limit).map((p) => <TargetRow key={p.id} product={p} E={E} P={P} onPick={() => pick(p)} />)}
      </Group>
      {E.candidates.length > E.limit && <MoreButton onClick={() => E.setLimit((n) => n + PAGE)}>Show {Math.min(PAGE, E.candidates.length - E.limit)} More — {E.candidates.length - E.limit} Still Below</MoreButton>}
      <MoreButton act="scan" onClick={() => E.setCameraOpen(true)}>Scan a Shop Barcode Sticker Instead</MoreButton>
    </>
  );
}


/** Today's TargetRow: photo, name, every location with its quantity, the codes it answers to. */
function TargetRow({ product, E, P, onPick }) {
  const { codes, aliases } = identityFor(product, E.identity.map);
  const locs = locationsHolding(product.id, P.allStock || {});
  return (
    <div className="nx-item" style={{ "--nx-ph": "72px", alignItems: "flex-start" }}>
      <button type="button" className="nx-item__tap" data-act="target" aria-label={`Merge into ${rowLabel(product)}`} onClick={onPick} />
      <ProductPic product={product} size={72} />
      <span className="nx-row__t" style={{ gap: 5 }}>
        <span className="nx-clip2">{rowLabel(product)}</span>
        <StockChips locs={locs} registry={P.registry} empty={P.allStock ? "No stock anywhere" : "Loading stock…"} />
        <IdentityText codes={codes} aliases={aliases} empty="No style code on record" />
      </span>
    </div>
  );
}

// ── Step 2 (C117): the confirm. Nothing merges without it. ───────────────────
function Confirm({ E, P, loser, survivor }) {
  const off = E.busy || !P.allStock || E.plan === null || E.plan === PLAN_ERROR || !mayWrite("merge");
  const { held, leave } = useLeave();
  return (
    <>
      <p className="nx-t-fn nx-l2" style={{ margin: "4px var(--m-side) 12px" }}>
        Stock never moves between locations. The first product <b className="nx-red">disappears</b> from search and every
        list; its barcodes will scan to the survivor. What happens to its quantity at each location is worked out below,
        from what has already been counted, and is not a choice.
      </p>
      <Party role="GOES AWAY" tone="nx-red" p={loser} P={P} />
      <Party role="SURVIVES" tone="nx-green" p={survivor} P={P} />
      <Outcome E={E} P={P} loser={loser} survivor={survivor} />
      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10, padding: "4px var(--m-side) 0" }}>
        <Button kind="grey" data-act="swap" disabled={E.busy} onClick={E.swap}>Swap Direction</Button>
        <Button kind="grey" data-act="choose-another" disabled={E.busy} onClick={() => { E.setSurvivor(null); E.setError(""); }}>Choose Another</Button>
      </div>
      {E.error && <div className="nx-t-fn nx-red" role="alert" style={{ padding: "12px var(--m-side) 0" }}>{E.error}</div>}
      {!P.allStock && <div className="nx-t-fn nx-yellow" style={{ padding: "12px var(--m-side) 0" }}>Loading the full stock picture…{P.onEnsureStock ? "" : " (unavailable)"}</div>}
      <div style={{ padding: "16px var(--m-side) 0" }}>
        {/* The kit's red kind is red words on the grey button; this one makes a product disappear, so its grey is turned
            red (the kit's own colour, through the kit's own variable). Faded while it is off, like every button. */}
        <Button kind="red" data-act="merge" busy={E.busy} disabled={off} onClick={() => { if (!mayWrite("merge")) return; E.commit(); }} style={{ minHeight: 60, "--m-f2": "var(--m-red)", color: "#fff" }}>
          {E.plan === PLAN_ERROR ? "Can’t merge — the outcome is unknown" : E.plan === null ? "Working out what happens…" : "MERGE — one product remains"}
        </Button>
        {!mayWrite("merge") && <Untested />}
        {/* Until this confirm can show today's before → after numbers (sums inside the old drawing, not liftable) and
            its merge has passed its test, the merge itself is done in the current app, from this same confirm. */}
        {!mayWrite("merge") && <div style={{ marginTop: 12 }}><Button kind="tint" data-act="merge-current" disabled={held} onClick={() => leave(P.door || "stock.duplicates.merge")}>Merge in the Current App</Button></div>}
      </div>
      <p className="nx-t-fn nx-l2" style={{ margin: "10px var(--m-side) 24px" }}>
        Only an admin can merge. It happens all at once or not at all, and it is recorded: the server refuses anything uncertain and keeps a full record of how everything stood before.
      </p>
    </>
  );
}

function Party({ role, tone, p, P }) {
  const locs = locationsHolding(p.id, P.allStock || {});
  return (
    <Group header={<b className={tone}>{role}</b>}>
      <div className="nx-item" style={{ "--nx-ph": "88px", alignItems: "flex-start" }}>
        <ProductPic product={p} size={88} />
        <span className="nx-row__t" style={{ gap: 4 }}>
          <span>{rowLabel(p)}</span>
          {p.styleCode && <span className="nx-t-fn nx-l2">{p.styleCode}</span>}
          {!locs.length ? <span className="nx-t-fn nx-l2">No stock anywhere.</span> : locs.map(({ loc, qty, sizes }) => (
            <span key={loc} className="nx-t-fn">
              <b className={qty < 0 ? "nx-red" : undefined}>{labelFor(loc, P.registry)} · {qty}</b>
              <span className="nx-l2" style={{ display: "block" }}>{Object.entries(sizes).map(([k, q]) => `${sizeLabelOf(k)}: ${q}`).join(" · ") || "—"}</span>
            </span>
          ))}
        </span>
      </div>
    </Group>
  );
}

/** Today's OutcomePlan: the plan the count records decide, per location, with before and after. */
function Outcome({ E, P, loser, survivor }) {
  const O = useOutcomePlanEngine({ plan: E.plan, planFailed: E.planFailed, loser, survivor, allStock: P.allStock, registry: P.registry });
  const { held, leave } = useLeave();
  if (!P.allStock) return null;
  if (E.plan === null) return <div className="nx-t-fn nx-yellow" style={{ padding: "0 var(--m-side) 12px" }} data-testid="plan-wait">Checking what has already been counted at each location…</div>;
  if (E.plan === PLAN_ERROR) {
    return <Group footer={<Warn text={`The outcome could not be worked out. The count records${E.planFailed.length ? ` at ${E.planFailed.map((l) => labelFor(l, P.registry)).join(", ")}` : ""} could not be read. Nothing has been changed and this merge cannot go ahead until they can be. Go back and try again.`} />}><Row icon="warning" title="Outcome Unknown" /></Group>;
  }
  if (O?.engineReady !== true) return null;
  return (
    <Group header="What Will Happen" footer="Removals are adjustment movements in the ledger naming this merge, never a silent deletion, and a full record of how everything stood before is kept so a merge can be reversed.">
      {E.plan.length === 0 ? (
        <div className="nx-t-fn nx-l2" style={{ padding: "12px var(--m-side)" }}>{rowLabel(loser)} holds no stock anywhere. Nothing moves and nothing is removed: the record simply becomes a redirect.</div>
      ) : E.plan.map((row) => {
        const label = labelFor(row.loc, P.registry);
        const before = O.survivorAt(row.loc);
        return (
          <div key={row.loc} style={{ padding: "10px var(--m-side)", borderTop: "1px solid var(--m-sep)" }} data-testid="plan-row">
            <b>{label}</b>
            {outcomeLines(row, label).map((line) => <span key={line.kind} className={`nx-t-fn ${line.kind === "remove" ? "nx-red" : "nx-green"}`} style={{ display: "block", marginTop: 4 }}>{line.kind === "remove" ? "✕ " : "→ "}{line.text}</span>)}
            <span className="nx-t-c1 nx-l2 nx-num" style={{ display: "block", marginTop: 6 }}>{rowLabel(survivor)} at {label} now: {before}</span>
          </div>
        );
      })}
      {/* Today each location also shows "<survivor> at X: before → after · <loser>: n → 0". Those two sums sit inside
          the old drawing (MergeProducts.jsx 149-163); the lifter cannot cut there and a sum may not be copied, so the
          numbers stay one tap away in the current app (never remove an existing option). */}
      {E.plan.length > 0 && <Row icon="count" title="Before → After Numbers" sub={held ? CART_FIRST : "Open in the Current App"} chevron disabled={held} data-act="before-after" onClick={() => leave(P.door || "stock.duplicates.merge")} />}
    </Group>
  );
}
