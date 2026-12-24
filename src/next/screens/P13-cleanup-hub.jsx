// ─── HUB CLEAN-UP (P13-cleanup: stock.cleanup, C083-C094, and the stock.scan covers C018 C090 C162 C163) ──
// Today: src/components/stock/HubCleanup.jsx, the "Hub count & displays" segment of the Duplicates card
// (DuplicatesHome.jsx, card hub_count). Choose a hub, then three passes: Register, Count, Leftovers.
// Every read, sum and write is that file's own code, lifted word for word into HubCleanup.engine.jsx and run by
// the host (hosts/P13-cleanup.jsx) only while this screen is open in the tab in front. The panels' logic is
// lifted too (useRegisterPanelEngine, useCountPanelEngine, useChoosePanelEngine, useLinkPanelEngine).
// What could not be lifted is the glue written inside the old JSX itself (the choose panel's four answers, the
// "is this the shoe?" buttons, the colourway buttons, Go): it may not be copied (S145-ANSWERS: copies are for guarded
// files only), so those buttons open the current app (toCurrent).
// The cameras are today's own components (TongueLabelReader, CameraScanner), each inside a Cover.
// Every button that writes stays off with "Not tested yet" until its same-writes job and review pass: THE ONE WRITE
// SWITCH (src/next/writes.js). Each handler that writes also starts with `if (!mayWrite(job)) return;`.
// Today the Count tab opens (or resumes) a count session and publishes its total the moment it is entered
// (HubCleanup.engine.jsx, the "Count session opens" effect): entering Count is a write, so it uses the switch too.
// Nothing on this screen raises a refill request (CLAUDE.md): register, count, link, deactivate and the merge hand-over
// are the only writes, all today's own calls.
import React from "react";
import { useChoosePanelEngine, useCountPanelEngine, useLinkPanelEngine, useRegisterPanelEngine, countCardHubs, shopCodesOf } from "../../components/stock/HubCleanup.engine.jsx";
import CameraScanner from "../../components/stock/CameraScanner.jsx";
import { TongueLabelReader } from "../../components/stock/TongueLabelReader.jsx";
import {
  cleanupHubLabel, countPanelFor, displayStoreLabel, displayStoresForHub, locationsHolding, realSizes, registerPanelFor, STYLE_SKIP_REASONS,
} from "../../components/stock/hubCleanupCore";
import { lookupBarcode } from "../../components/stock/hubCleanupStore";
import { countsAllCategories, sizeLabelOf } from "../../components/stock/hubCountCore";
import { labelFor } from "../../components/stock/locations";
import { SizeTag } from "../../components/SizeTag.jsx";
import { deactivationLine } from "../../utils/deactivation.js";
import { identityFor } from "../../utils/labelIdentity";
import { formatStyleCodeForDisplay } from "../../utils/styleCode";
import { useRoot } from "../engine";
import { useCleanup } from "../hosts/P13-cleanup.jsx";
import { Button, Cover, Group, Icon, NavRow, Page, Row, Search, Segmented, SkeletonRows, State, Stepper, ToastView, Warn } from "../kit";
import { useScreen } from "../nav";
import { Field } from "../parts";
import { SCREENS } from "../registry";
import { CART_FIRST, useLeave } from "./lead-exits";
import { ProductPic } from "./shared";
import { PASSED, mayWrite } from "./P13-cleanup-shared";
import { CandidateRows, IdentityText, MoreButton, ReaderOff, StockChips, Untested, useOfferMerge } from "./P13-cleanup-shared";

// One key per write job (scripts/diag/newapp/writes/P13-cleanup.mjs). A key becomes true only with its named passed
// same-writes test and review.
//   register      registerDisplayUnit / addExtraDisplayUnit (doRegister, doExtra)
//   count         confirmCell / adjustCell / flagCell (doCount)
//   countSession  openOrResumeSession + publishSessionTotal, made by entering the Count tab
//   link          recordLabelCodes / addLabelAlias / recordUnresolvedScan / answerStyleCodeSibling / recordColourwayAnswer
//   deactivate    deactivateProduct / reactivateProduct
//   scanner       the hardware barcode listener the engine installs on start (each scan runs handleCode, which can
//                 write): until this passes the host gives the engine a listener that hears nothing (hosts/P13-cleanup.jsx)
//   labelRead     the PAID tongue-label reader (readStyleCodeLabel, learnLabelLayout) behind every TongueLabelReader
// ONE PASSED for all of P13 (P13-cleanup-shared.jsx), so one switch covers a key wherever it is used (labelRead on
// Hub Clean-up and Merge alike). Re-exported for the host.
export { PASSED, mayWrite };
/** The Count tab writes by opening: it is entered only when its session may be written. */
const tabAllowed = (t) => t !== "count" || mayWrite("countSession");

/** Where this screen cannot do what today's does (glue inside the old JSX), the button opens the current app. */
/** Leaving goes through useLeave (lead-exits): switched off while a cart or an order is in hand, asked again at the tap. */
const useToCurrent = () => { const { held, leave } = useLeave(); return { held, toCurrent: () => leave("stock.cleanup") }; };
const pad = { padding: "0 var(--m-side)" };
const Note = ({ children, tone = "nx-l2", style }) => <div className={`nx-t-fn ${tone}`} style={{ ...pad, margin: "0 0 12px", ...style }}>{children}</div>;
/** A box that says something has happened or needs answering, in the kit's grey. */
const Box = ({ children, tone }) => <div className={`nx-t-sub ${tone || ""}`} style={{ margin: "0 var(--m-side) 14px", padding: "12px 14px", borderRadius: 12, background: "var(--m-s1)" }}>{children}</div>;
const H = ({ children }) => <div className="nx-t-h" style={{ ...pad, margin: "16px 0 8px" }}>{children}</div>;

export function HubCleanupScreen() {
  const app = useRoot(), E = useCleanup(), scr = useScreen(), { held, toCurrent } = useToCurrent();
  const products = app?.products || [];
  // As today, lines 831-837: the merge opened from Leftovers, a duplicate code or the register panel.
  useOfferMerge(E && E.merge ? {
    initialLoser: E.merge.loser, initialSurvivor: E.merge.other, products, allStock: E.allStock, registry: E.registry,
    onEnsureStock: E.ensureAllStock, onScanLookup: lookupBarcode, onClose: () => E.setMerge(null), onMerged: E.refreshAfterMerge,
  } : null, "Hub Clean-up");
  // The screen opens for everyone who may open it today. While "scanner" is off the host gives the engine a listener
  // that hears nothing (hosts/P13-cleanup.jsx), and each write below stays behind its own key.
  if (!E) return <Page title="Hub Clean-up"><SkeletonRows n={4} photo={52} /></Page>;
  const toast = scr.active && E.toast ? { bad: E.toast.kind === "err", icon: E.toast.kind === "warn" ? "warning" : "check", text: E.toast.text } : null;

  // ── C083: choose a hub ──
  if (!E.hub) {
    return (
      <Page title="Hub Clean-up">
        <Group footer="Displays on the shop floor ARE hub stock. Register them here, then count the hub.">
          {countCardHubs().map((h) => {
            const off = countsAllCategories(h) && !mayWrite("countSession");   // setHub sends this hub straight to Count
            return <Row key={h} icon="building" title={cleanupHubLabel(h)} chevron data-act="hub" disabled={off} value={off ? "Not tested yet" : undefined}
              onClick={() => { if (off) return; E.setHub(h); }} />;
          })}
        </Group>
        {/* Today this card's other segment, "Duplicates" (DuplicatesHome.jsx), is one tap away. */}
        {SCREENS["stock.duplicates.review"] && <Group><NavRow to="stock.duplicates.review" icon="swap" title="Possible Duplicates" /></Group>}
      </Page>
    );
  }
  const hubName = cleanupHubLabel(E.hub);
  const tabs = <Segmented label="Pass" value={E.tab} onChange={(t) => { if (!tabAllowed(t)) return; E.setTab(t); }}
    options={[["register", "Register"], ["count", "Count"], ["leftovers", "Leftovers", E.hubStock && !E.leftoversUnknown ? E.leftovers.length : null]]} />;
  const p = E.progress;
  return (
    <>
      <Page title="Hub Clean-up" under={tabs} stick={56}
        context={<button type="button" className="nx-context" data-act="hubs" onClick={() => E.setHub("")} aria-label={`${hubName}. Choose another hub`}>{hubName}<Icon name="down" size={15} /></button>}>
        <Note>
          {!mayWrite("scanner") && <span className="nx-t-c1 nx-yellow" data-testid="scanner-untested" style={{ display: "block" }}>Scanner: not tested yet</span>}
          {E.tab === "register" && <span className="nx-num">Scanned <b className={p.seen >= p.expected && p.expected > 0 ? "nx-green" : "nx-amber"}>{p.seen}</b> of {p.expected} products holding stock here · {p.units} display units added</span>}
          {!mayWrite("countSession") && E.tab !== "count" && <span className="nx-t-c1 nx-yellow" data-testid="untested" style={{ display: "block" }}>Count: not tested yet (entering it opens a count session)</span>}
          {E.tab === "count" && <span className="nx-num">Counted <b className={E.countDone >= E.countTotal && E.countTotal > 0 ? "nx-green" : "nx-amber"}>{E.countDone}</b> of {Math.max(E.countTotal, E.countDone)} size cells</span>}
          {E.tab === "leftovers" && (E.leftoversUnknown ? "Checking which products carry a code, a claim or a label alias…" : `${E.leftovers.length} products hold stock here and carry no style code, claim or label alias`)}
        </Note>
        {/* Today the Hub 3 count mode switch sits here (CountModeToggle.jsx, P12's file): it is on Hub Count. */}
        {E.hub === "hub3" && E.canAdjust && <Group>{SCREENS["stock.count"] ? <NavRow to="stock.count" icon="pulse" title="Hub 3 Counting Switch" sub="On Hub Count" /> : <Row icon="pulse" title="Hub 3 Counting Switch" sub={held ? CART_FIRST : "Open in the Current App"} chevron disabled={held} onClick={toCurrent} />}</Group>}
        {/* As today: the error is said above the pass, and the pass is still drawn. */}
        {E.loadError && <Group footer={<Warn text={`Could not load. ${E.loadError}`} />}><div /></Group>}
        {E.loading ? <SkeletonRows n={5} photo={52} />
          : E.tab === "register" ? <RegisterTab E={E} hubName={hubName} />
          : E.tab === "count" ? <CountTab E={E} />
          : <Leftovers E={E} hubName={hubName} />}
      </Page>
      <Panels E={E} products={products} />
      <Cover open={E.cameraOpen} onClose={() => E.setCameraOpen(false)} title={E.tab === "register" ? "Scan the display" : "Scan the shoe"}>
        {E.cameraOpen && <CameraScanner title={E.tab === "register" ? "Scan the display" : "Scan the shoe"}
          onScan={(code) => { E.setCameraOpen(false); if (!mayWrite("link")) return; E.handleCode(code); }} onClose={() => E.setCameraOpen(false)} />}
      </Cover>
      {scr.id != null && <ToastView t={toast} onClose={() => E.setToast(null)} />}
    </>
  );
}

// ── Rows shared by the tabs ──
function ProductRow({ product, sub, act, label, onClick, disabled, size = 52, right }) {
  return (
    <div className="nx-item" style={{ "--nx-ph": `${size}px`, minHeight: size + 16 }}>
      <button type="button" className="nx-item__tap" data-act={act} aria-label={label || product.name} disabled={disabled} onClick={onClick} />
      <ProductPic product={product} size={size} />
      <span className="nx-row__t"><span className="nx-clip">{product.name}</span>{sub && <span className="nx-t-fn nx-l2">{sub}</span>}</span>
      {right}
    </div>
  );
}
function Hits({ E, onPick, sub }) {
  if (!E.searchHits.length) return E.query.trim() ? <State icon="search" title="No Results" text={`Nothing matches "${E.query.trim()}".`} /> : null;
  return (
    <>
      <Group>{E.searchHits.slice(0, E.searchShown).map((x) => <ProductRow key={x.id} product={x} act="hit" sub={sub(x)} onClick={() => onPick(x)} />)}</Group>
      {E.searchHits.length > E.searchShown && <MoreButton onClick={() => E.setSearchShown((n) => n + E.SEARCH_PAGE)}>Show More — {E.searchHits.length - E.searchShown} of {E.searchHits.length} Matches Below</MoreButton>}
    </>
  );
}
/** The optional shop-barcode shortcut, as today: camera, or type the digits and Go. */
function Shortcut({ E, writes }) {
  const off = E.busy || (writes && !mayWrite("link"));
  const { held, toCurrent } = useToCurrent();
  // Today Go is written inside the old JSX (HubCleanup.jsx 400-401): not liftable, not copied, so typed digits go in the current app.
  const go = toCurrent;
  return (
    <Group header="Shortcut, If This Shoe Carries One of Our Shop Barcode Stickers" footer={writes && !mayWrite("link") ? <Untested /> : null}>
      <Row icon="scan" title="Scan a Shop Barcode" chevron disabled={off} data-act="scan" onClick={() => { if (writes && !mayWrite("link")) return; E.setCameraOpen(true); }} />
      <div style={{ display: "flex", gap: 8, alignItems: "center", padding: "6px var(--m-side) 10px" }}>
        <div style={{ flex: 1, minWidth: 0 }}><Field value={E.manual} onChange={E.setManual} placeholder="Or type its digits" inputMode="numeric" onEnter={go} disabled={E.busy || held} /></div>
        <button type="button" className="nx-cap nx-cap--grey" data-act="go" disabled={E.busy || held} onClick={() => go()} style={{ minWidth: 56, minHeight: 44 }}>Go in the Current App</button>
      </div>
    </Group>
  );
}

// ── C084: Register ──
function RegisterTab({ E, hubName }) {
  const open = (x) => { E.setPanel(registerPanelFor(x)); E.ensureAllStock().catch(() => {}); };   // as today, lines 329 and 372
  return (
    <>
      <Search value={E.query} onChange={E.setQuery} placeholder="Search the catalogue by name" />
      <Hits E={E} onPick={(x) => { open(x); E.setQuery(""); }} sub={(x) => `${x.styleCodeNormalised ? "style № on file · " : ""}${realSizes(x).length} sizes`} />
      {!E.query.trim() && (
        <Group header={`Not Yet Registered — Holds Stock at ${hubName}`}
          footer={E.leftoversUnknown ? "Checking which products are registered…" : E.leftovers.length === 0 ? "Everything holding stock here has been registered. Search above for anything else on the floor." : null}>
          {E.leftovers.map(({ product, hubQty }) => (
            <ProductRow key={product.id} product={product} act="register-row" label={`Register ${product.name}`} sub={`${hubQty} in stock here · not seen on the floor yet`} onClick={() => open(product)}
              right={<span className="nx-t-fn nx-amber" style={{ flex: "none" }}>Register</span>} />
          ))}
        </Group>
      )}
      <Shortcut E={E} writes />
    </>
  );
}

// ── C085: Count ──
function CountTab({ E }) {
  const { held, toCurrent } = useToCurrent();
  const off = E.offSources;
  return (
    <>
      {countsAllCategories(E.hub) ? (
        <Box><b>{cleanupHubLabel(E.hub)} counts everything — shoes, clothing, one-size.</b> Scan an item's shop barcode: each scan of the same item and size adds one. When that shelf is done, tap {E.canAdjust ? "Adjust" : "Flag"} (or Shelf Matches). Shoes without a barcode: photograph the tongue label.</Box>
      ) : <Note>Pick up a shoe and photograph the label inside the tongue: the style number brings up its count. Not the shop barcode sticker, not the box.</Note>}
      {off && off.laybyItems > 0 && <Group footer={<Warn text={`${off.laybyItems} layby unit${off.laybyItems === 1 ? "" : "s"} pulled to shops are still booked at this hub. The layby records carry no product or size, so a shelf here can be short by units this screen cannot name. If a shortfall looks layby-shaped, flag it rather than adjusting.`} />}><div /></Group>}
      <div style={{ ...pad, marginBottom: 12 }} data-testid="count-reader">
        {mayWrite("labelRead") ? <TongueLabelReader big busy={E.busy || !mayWrite("link") || !mayWrite("labelRead")} onCode={(code, meta) => { if (!mayWrite("labelRead")) return; if (!mayWrite("link")) return; E.handleStyleNumber(code, meta); }}
          onTokens={(tokens, meta) => { if (!mayWrite("labelRead")) return; if (!mayWrite("link")) return; E.handleAliasTokens(tokens, meta); }} /> : <ReaderOff door="stock.cleanup" />}
        {mayWrite("labelRead") && !mayWrite("link") && <Untested />}
      </div>
      <Search value={E.query} onChange={E.setQuery} placeholder="Or search by name" />
      <Hits E={E} onPick={(x) => { E.setPanel(countPanelFor(x)); E.setQuery(""); }} sub={(x) => `${realSizes(x).length} sizes`} />
      <Shortcut E={E} writes />
      {/* Today: "Full list & variance" opens HubSneakerCount over this screen. Here that is Hub Count (stock.count). */}
      <Group>{SCREENS["stock.count"] ? <NavRow to="stock.count" icon="count" title="Full List & Variance" sub="Browse every cell" /> : <Row icon="count" title="Full List & Variance" sub={held ? CART_FIRST : "Open in the Current App"} chevron disabled={held} onClick={toCurrent} />}</Group>
      {Object.keys(E.unresolved).length > 0 && (
        <Group header="Scans Nothing Owns — Never Registered">
          {Object.entries(E.unresolved).map(([k, row]) => <Row key={k} icon="question" title={<span style={{ overflowWrap: "anywhere" }}>{row?.code || k}</span>} value={row?.context || ""} />)}
        </Group>
      )}
    </>
  );
}

// ── C086, C087: Leftovers ──
function LeftoverExits({ E, product }) {
  const twin = E.twinFor(product);
  return (
    <div style={{ display: "grid", gap: 8, padding: "4px var(--m-side) 14px" }}>
      {twin && (
        <div className="nx-item" style={{ "--nx-ph": "56px", padding: 8, borderRadius: 12, background: "var(--m-accent-soft)" }}>
          <button type="button" className="nx-item__tap" style={{ borderRadius: 12 }} data-act="merge-twin" aria-label={`Merge into ${twin.product.name}`} disabled={E.busy} onClick={() => E.openMerge(product, twin.product)} />
          <ProductPic product={twin.product} size={56} />
          <span className="nx-row__t"><span className="nx-t-c1 nx-amber" style={{ fontWeight: 700 }}>MERGE INTO THIS ONE</span><span className="nx-clip2">{twin.product.name}</span>
            <span className="nx-t-fn nx-l2">{twin.units > 0 ? `holds ${twin.units} unit${twin.units === 1 ? "" : "s"} · ` : "holds no stock · "}{twin.reason}</span></span>
        </div>
      )}
      <Button kind="tint" data-act="merge-other" disabled={E.busy} onClick={() => E.openMerge(product, null)}>{twin ? "Choose Another Product to Merge Into…" : "Merge Into Another Product…"}</Button>
      <Button kind="grey" data-act="deactivate" disabled={E.busy || !mayWrite("deactivate")} onClick={() => { if (!mayWrite("deactivate")) return; E.doDeactivate(product); }}>Deactivate — Finished Line, Stop Refills &amp; Ordering</Button>
      {!mayWrite("deactivate") && <Untested />}
    </div>
  );
}
function LeftoverCard({ E, product, sub, chips, size = 76, children }) {
  return (
    <Group>
      <div className="nx-item" style={{ "--nx-ph": `${size}px`, alignItems: "flex-start" }}>
        <ProductPic product={product} size={size} />
        <span className="nx-row__t" style={{ gap: 4 }}><span>{product.name}</span>{sub}{chips}</span>
      </div>
      {children || <LeftoverExits E={E} product={product} />}
    </Group>
  );
}
function Leftovers({ E, hubName }) {
  const ready = E.allStock && !E.leftoversUnknown;
  return (
    <>
      {!E.allStock && <Note>Loading every location…</Note>}
      {E.leftoversUnknown && <Note tone="nx-yellow">Checking which products are registered…</Note>}
      {E.identity.refreshing && !E.leftoversUnknown && <Note>Refreshing registrations…</Note>}
      {E.allStock && !E.leftoversUnknown && E.leftovers.length === 0 && <State icon="check" title="Nothing Left Over" text={`Every product holding stock at ${hubName} was seen on the floor.`} />}
      {E.leftovers.map(({ product, hubQty, locations }) => {
        const id = identityFor(product, E.identity.map);
        return (
          <LeftoverCard key={product.id} E={E} product={product} size={92}
            sub={<><span className="nx-t-fn nx-l2">Holds <b className="nx-amber">{hubQty}</b> at {hubName}, and carries no style code, claim or label alias</span>
              <IdentityText codes={[...id.codes, ...shopCodesOf(product)]} aliases={id.aliases} empty="No style code, label alias or shop barcode — find the twin by photo" /></>}
            chips={<StockChips locs={locations || locationsHolding(product.id, E.allStock || {})} registry={E.registry} />} />
        );
      })}
      {ready && E.finishedLines.length > 0 && (
        <>
          <H><span className="nx-amber">Finished Lines · {E.finishedLines.length}</span></H>
          <Note>No stock at any location, never registered — network-wide, wherever their empty cells sit. The engine still watches those cells. Deactivate the ones that are done.</Note>
          {E.finishedLines.map(({ product, cellLocs }) => (
            <LeftoverCard key={product.id} E={E} product={product} size={64} sub={<span className="nx-t-fn nx-l2">Zero stock everywhere · cells at {(cellLocs || []).map((l) => labelFor(l, E.registry)).join(", ")}</span>} />
          ))}
        </>
      )}
      {ready && E.unregisteredElsewhere.length > 0 && (
        <>
          <H>Unregistered, Not Held Here · {E.unregisteredElsewhere.length}</H>
          <Note>No style code, no claim, no label alias — and nothing on this hub's floor, so the list above cannot show them. Their stock sits elsewhere, or they hold none at all.</Note>
          {E.unregisteredElsewhere.map(({ product, net, cellLocs, locations }) => (
            <LeftoverCard key={product.id} E={E} product={product} size={64}
              sub={<span className="nx-t-fn nx-l2">{net > 0 ? `${net} unit${net === 1 ? "" : "s"} — none of it here` : cellLocs.length ? `No stock · cells at ${cellLocs.map((l) => labelFor(l, E.registry)).join(", ")}` : "No stock and no cells anywhere"}</span>}
              chips={<StockChips locs={locations || []} registry={E.registry} />} />
          ))}
        </>
      )}
      {E.allStock && E.deactivatedRows.length > 0 && (
        <>
          <H><span className="nx-l2">Deactivated · {E.deactivatedRows.length}</span></H>
          <Note>No refills, sizes not orderable. Receiving stock into one reactivates it automatically (a merge does not — tap Reactivate).</Note>
          {E.deactivatedRows.map(({ product, units, locations }) => (
            <LeftoverCard key={product.id} E={E} product={product} size={64}
              sub={<><span className="nx-t-fn nx-l2">{deactivationLine(product)}</span>{units > 0 && <span className="nx-t-fn nx-amber">Still holds {units} unit{units !== 1 ? "s" : ""} — reactivate or move it</span>}</>}
              chips={<StockChips locs={locations} registry={E.registry} />}>
              <div style={{ padding: "4px var(--m-side) 14px" }}>
                <Button kind="tint" data-act="reactivate" disabled={E.busy || !mayWrite("deactivate")} onClick={() => { if (!mayWrite("deactivate")) return; E.doReactivate(product); }}>Reactivate</Button>
                {!mayWrite("deactivate") && <Untested />}
              </div>
            </LeftoverCard>
          ))}
        </>
      )}
    </>
  );
}

// ── The panels: each a cover, as today each was a full-screen panel with ✕ Close (C088) ──
function Panels({ E, products }) {
  const pnl = E.panel, close = () => E.setPanel(null);
  const mode = pnl?.mode;
  const title = mode === "register" ? "Register Display" : mode === "count" ? "Count" : mode === "choose" ? chooseTitle(pnl) : mode === "link" ? (pnl.everything ? "Everything Close to This Label" : "Nothing Owns This Label") : "";
  const ac = E.aliasConfirm, cand = ac ? ac.candidates[ac.index] : null;
  return (
    <>
      <Cover open={!!pnl} onClose={close} title={title}>
        {mode === "register" && <RegisterPanel key={`reg_${pnl.product.id}_${pnl.size ?? ""}`} E={E} products={products} />}
        {mode === "count" && <CountPanel key={`cnt_${pnl.product.id}_${pnl.size ?? ""}`} E={E} />}
        {mode === "choose" && <ChoosePanel E={E} />}
        {mode === "link" && <LinkPanel key={`lnk_${pnl.kind === "code" ? pnl.normalised : (pnl.tokens || []).join("_")}`} E={E} products={products} />}
      </Cover>
      <Cover open={!!cand} onClose={() => E.setAliasConfirm(null)} title="Is This the Shoe?">
        {cand && <AliasConfirm E={E} cand={cand} />}
      </Cover>
    </>
  );
}
const chooseTitle = (pnl) => (pnl.siblings ? "Which Colourway Is It?" : pnl.multiToken ? "More Than One Product" : "One Code, More Than One Product");

/** Above buttons that open the current app: it opens on Hub Clean-up, not on this shoe, so the person is told to find
 *  it again there, with what they just had (name, code, label wording) to type or paste. Drawing only. */
function FindAgain({ name, names = [], codes = [], words }) {
  const all = [name, ...names].filter(Boolean);
  return (
    <div className="nx-t-fn" data-testid="find-again" style={{ textAlign: "left", margin: "0 0 14px", padding: "12px 14px", borderRadius: 12, background: "var(--m-s1)" }}>
      <b className="nx-yellow" style={{ display: "block", marginBottom: 6 }}>These buttons open the current app. It opens on Hub Clean-up, not on this shoe: find this shoe there again.</b>
      {all.length > 0 && <span className="nx-l2" style={{ display: "block", marginBottom: 6 }}>{all.length === 1 ? all[0] : all.join(" · ")}</span>}
      {codes.length > 0 && <IdentityText codes={codes} aliases={[]} />}
      {words && <span className="nx-l2" style={{ display: "block", marginTop: 6, overflowWrap: "anywhere" }}>Label reads: {words}</span>}
    </div>
  );
}

/** C089: the mid-band confirm, the candidate large, one question. */
function AliasConfirm({ E, cand }) {
  const ac = E.aliasConfirm;
  // Today Yes and No are written inside the old JSX (HubCleanup.jsx 854-874): not liftable, not copied, so both open
  // the current app. Cancel only closes this question.
  const { held, toCurrent } = useToCurrent();
  const yes = toCurrent, no = toCurrent;
  return (
    <div style={{ textAlign: "center", padding: "16px var(--m-side)" }}>
      <ProductPic product={cand} size={220} radius={20} />
      <div className="nx-t-t2" style={{ margin: "16px 0 6px" }}>{cand.name}</div>
      <div className="nx-t-fn nx-l2" style={{ marginBottom: 20 }}>Matched by this label's wording. Confirm it and this reading files itself for next time.</div>
      <FindAgain name={cand.name} codes={identityFor(cand, E.identity.map).codes} words={(E.aliasConfirm.tokens || []).join(" ")} />
      <Button data-act="alias-yes" disabled={E.busy || held} onClick={yes}>Yes — This Is the Shoe (Opens the Current App — Find This Shoe There Again)</Button>
      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10, marginTop: 12 }}>
        <Button kind="grey" data-act="alias-no" disabled={E.busy || held} onClick={no}>No — {ac.index + 1 < ac.candidates.length ? "Show the Next Match" : "None of These"} (Current App — Find It There Again)</Button>
        <Button kind="plain" onClick={() => E.setAliasConfirm(null)}>Cancel</Button>
      </div>
    </div>
  );
}

/** C092: one code on several products. The person taps the shoe in their hand. */
function ChoosePanel({ E }) {
  const panel = E.panel, tab = E.tab;
  // Today the four answers to this panel are written inside the old JSX (HubCleanup.jsx 755-805): not liftable, not
  // copied, so each opens the current app. A pick may first file a colourway answer (the lifted engine's own write).
  const { held, toCurrent } = useToCurrent();
  const onPick = toCurrent, onNone = toCurrent, onMerge = toCurrent, onShowAll = tab === "count" ? toCurrent : null;
  const C = useChoosePanelEngine({ panel, tab, busy: E.busy, onPick, onNone, onMerge, onShowAll, onClose: () => E.setPanel(null) });
  // C.pick files a colourway answer (recordColourwayAnswer) when siblings and a photo palette: a link write too.
  const pickOff = E.busy || !mayWrite("link") || held;
  const n = panel.claimants.length + (panel.unloadedIds?.length || 0);
  return (
    <div style={{ paddingBottom: 24 }}>
      <Note tone="" style={{ marginTop: 12 }}>
        {C.siblings ? <>“{panel.code}” is on <b>{panel.claimants.length} colourways</b>. The label can't tell them apart, but you can. Tap the shoe in your hand.</>
          : panel.multiToken ? <>This label prints more than one number, and between them they name <b>{n} products</b>. Every one of them is below. Tap the shoe in your hand; nothing is guessed for you.</>
          : <>“{panel.code}” is on <b>{n} products</b>. Tap the one in your hand. Nothing is guessed for you.</>}
      </Note>
      <input ref={C.fileRef} type="file" accept="image/*" capture="environment" onChange={C.handleShoePhoto} style={{ display: "none" }} />
      <Group footer={C.autoNote ? <span className="nx-yellow">{C.autoNote}</span> : null}>
        <Row icon="camera" data-act="shoe-photo" disabled={E.busy || C.shooting || !mayWrite("link")} onClick={() => { if (!mayWrite("link")) return; if (C.fileRef.current) C.fileRef.current.click(); }}
          title={C.shooting ? "Reading the colours…" : C.photoColours ? "Photo taken, likely match is first. Retake?" : C.siblings ? "Photo the shoe: a clear colour match picks it for you" : "Quick photo of the shoe (optional): puts the likely match first"} />
      </Group>
      <FindAgain codes={panel.code ? [panel.code] : []} names={panel.claimants.map((x) => x.name)} />
      <Group footer={!mayWrite("link") ? <Untested /> : null}>
        <CandidateRows suggestions={C.rows} photo={110} disabled={pickOff} onPick={(x) => { if (!mayWrite("link")) return; C.pick(x); }} />
      </Group>
      {panel.sweepFailed && <Note tone="nx-yellow">The label-code index couldn't be reached, so a product registered only under one of this label's other numbers may be missing here. Use "show me everything" if none of these is the shoe.</Note>}
      {(panel.unloadedIds || []).length > 0 && <Note tone="nx-yellow">{panel.unloadedIds.length} more product{panel.unloadedIds.length > 1 ? "s" : ""} own this code but {panel.unloadedIds.length > 1 ? "aren't" : "isn't"} loaded on this device. Reload before trusting this list.</Note>}
      <div style={{ display: "grid", gap: 10, ...pad }}>
        {onShowAll && <Button kind="tint" data-act="show-all" disabled={E.busy || held} onClick={onShowAll}>It's Not One of These — Show Me Everything (Current App — Find It There Again)</Button>}
        <Button kind="grey" data-act="new-colourway" disabled={E.busy || held} onClick={onNone}>None of These — It's a New Colourway (Current App — Find It There Again)</Button>
        {!C.siblings && <Button kind="plain" data-act="choose-merge" disabled={E.busy || held} onClick={onMerge}>These Are the Same Product Twice (Current App — Find It There Again)</Button>}
      </div>
    </div>
  );
}

/** C091: a clean read nothing owns. Link it to a product, or note it as never registered. */
function LinkPanel({ E, products }) {
  const L = useLinkPanelEngine({ panel: E.panel, products, busy: E.busy, onPick: E.doLinkPick, onNote: E.doLinkNote, onClose: () => E.setPanel(null) });
  const off = E.busy || !mayWrite("link");
  return (
    <div style={{ paddingBottom: 24 }}>
      <Note tone="" style={{ marginTop: 12 }}>
        <b style={{ display: "block", marginBottom: 6 }}>{L.everything ? "Every product close to this label's numbers: the ones that own them, and the ones that nearly do."
          : L.shown ? `“${L.shown}” reads cleanly but isn't registered to any product.` : "This label's wording doesn't match anything registered."}</b>
        <span className="nx-l2">Some brands print a different code on every size of the same shoe. If this is a shoe we already have, link it: the next scan of this label will resolve by itself.</span>
      </Note>
      {!mayWrite("link") && <Untested />}
      {L.suggestions.length > 0 ? (
        <>
          <Group header={L.anyRealMatch ? "Is It One of These? Compare the Shoe to the Photo." : "Nothing Matched Closely. Compare the Photos Carefully."}>
            <CandidateRows suggestions={L.suggestions} limit={L.suggestShown} photo={110} cta="Link" disabled={off} onPick={(x) => { if (!mayWrite("link")) return; E.doLinkPick(x); }} />
          </Group>
          {L.suggestions.length > L.suggestShown && <MoreButton onClick={() => L.setSuggestShown((n) => n + L.SUGGEST_PAGE)}>Show {L.suggestions.length - L.suggestShown} More Suggestion{L.suggestions.length - L.suggestShown === 1 ? "" : "s"}</MoreButton>}
        </>
      ) : <Group footer={<Warn text="No registered code or label reading is close to this one. If the shoe is in the catalogue, find it by name below." />}><div /></Group>}
      <Search value={L.q} onChange={L.setQ} placeholder="This is the same shoe as…" />
      {L.hits.length > 0 && (
        <Group>
          {L.hits.slice(0, L.linkShown).map((x) => <ProductRow key={x.id} product={x} act="link-hit" label={`Link to ${x.name}`} disabled={off} onClick={() => { if (!mayWrite("link")) return; E.doLinkPick(x); }}
            sub={`${x.styleCodeNormalised ? `${formatStyleCodeForDisplay(x.styleCodeNormalised)} · ` : ""}${realSizes(x).length} sizes`} right={<span className="nx-t-fn nx-amber" style={{ flex: "none" }}>Link</span>} />)}
        </Group>
      )}
      {L.hits.length > L.linkShown && <MoreButton onClick={() => L.setLinkShown((n) => n + L.LINK_PAGE)}>Show More — {L.hits.length - L.linkShown} of {L.hits.length} Matches Below</MoreButton>}
      {L.q.trim() && L.hits.length === 0 && <Note>No product matches “{L.q}”.</Note>}
      <div style={pad}><Button kind="grey" data-act="note-never" disabled={off} onClick={() => { if (!mayWrite("link")) return; E.doLinkNote(); }}>It's Genuinely Not in the Catalogue — Note as Never Registered</Button></div>
    </div>
  );
}

/** The size picker today's panels lead with: one button per size, the chosen one filled, a mark in its corner. */
function SizeGrid({ sizes, chosen, onPick, marks = {}, disabled, item }) {
  if (!sizes.length) return <Note tone="nx-yellow">This product has no sizes on record.</Note>;
  return (
    <div className="nx-sizes" style={pad}>
      {sizes.map((s) => (
        <button key={s} type="button" className="nx-sz" data-size={s} aria-pressed={chosen === s} disabled={disabled} onClick={() => onPick(s)}>
          <b><SizeTag size={s} item={item} /></b>{marks[s] != null && <small>{marks[s]}</small>}
        </button>
      ))}
    </div>
  );
}

/** C093: register one display: the style number, the size, the shop, how many. */
function RegisterPanel({ E, products }) {
  const R = useRegisterPanelEngine({ panel: E.panel, hub: E.hub, registered: E.registered, duplicates: E.duplicates, products, busy: E.busy, allStock: E.allStock,
    registry: E.registry, identityMap: E.identity.map, onRegister: E.doRegister, onExtra: E.doExtra, onMerge: (loser, other) => E.setMerge({ loser, other }), onClose: () => E.setPanel(null) });
  const { product, size, conflictOwners, chosenCode, siblingOk } = R;
  const busy = E.busy, onMerge = (loser, other) => E.setMerge({ loser, other });
  const id = identityFor(product, E.identity.map);
  // Today the colourway answers (HubCleanup.jsx 1306-1330) are written inside the old JSX: the lifter cannot take them
  // and they may not be copied, so both buttons open the current app (S145-ANSWERS: lift, else open today's app).
  const { held, toCurrent } = useToCurrent();
  const different = toCurrent, same = toCurrent;
  const regOff = !mayWrite("register");
  return (
    <div style={{ paddingBottom: 32 }}>
      <Group>
        <div className="nx-item" style={{ "--nx-ph": "84px", alignItems: "flex-start" }}>
          <ProductPic product={product} size={84} />
          <span className="nx-row__t" style={{ gap: 4 }}>
            <span className="nx-t-h">{product.name}</span>
            <span className="nx-t-fn nx-l2">Adds to {cleanupHubLabel(E.hub)} stock for the size you pick</span>
            <IdentityText codes={id.codes} aliases={id.aliases} empty="No style code on record" />
            {R.stockLocs === null ? <span className="nx-t-fn nx-l2">Loading stock by location…</span> : <StockChips locs={R.stockLocs} registry={E.registry} empty="No stock recorded anywhere yet." />}
          </span>
        </div>
      </Group>
      {R.dup && (
        <Group header={<span className="nx-yellow">Possible Duplicate</span>}>
          <Row title={<span className="nx-t-fn">This product shares a style number with {R.dupOther ? <b>{R.dupOther.name}</b> : "another product"}.</span>} />
          <Row button title="Review & Merge…" data-act="dup-merge" onClick={() => onMerge(product, R.dupOther)} />
        </Group>
      )}

      <H>1 · Style Number — the Label Inside the Tongue</H>
      <Note>Fold the tongue forward: the small printed label with a code like CT8527-016. Not the shop barcode sticker, not the box.</Note>
      {R.codeOnFile ? (
        <>
          <Box tone="nx-green">Style number already on file: <b>{product.styleCode || formatStyleCodeForDisplay(R.codeOnFile)}</b><span className="nx-t-fn nx-l2" style={{ display: "block", marginTop: 4 }}>Nothing to capture. Check it matches the tongue label of the shoe in your hand.</span></Box>
          {R.aliasTokens ? (
            <Group><Row title={<span className="nx-t-fn nx-green">Label wording captured too ({R.aliasTokens.slice(0, 4).join(" · ")}{R.aliasTokens.length > 4 ? " …" : ""}). It files as an extra way to find this shoe.</span>}
              right={<button type="button" className="nx-cap nx-cap--grey" aria-label="Remove the label wording" onClick={() => R.setAliasTokens(null)}>Remove</button>} /></Group>
          ) : !R.onFileReaderOpen ? (
            <div style={pad}><Button kind="plain" data-act="also-wording" onClick={() => R.setOnFileReaderOpen(true)}>Also Capture the Label Wording (Optional)</Button></div>
          ) : <div style={{ ...pad, marginBottom: 12 }}>{mayWrite("labelRead") ? <TongueLabelReader busy={busy || !mayWrite("labelRead")} onCode={(c, m) => { if (!mayWrite("labelRead")) return; R.takeCode(c, m); }} onTokens={(t, m) => { if (!mayWrite("labelRead")) return; R.takeTokens(t, m); }} /> : <ReaderOff door="stock.cleanup" />}</div>}
        </>
      ) : chosenCode && conflictOwners.length === 0 ? (
        <>
          <Group><Row title={<span className="nx-green">Style number: <b>{chosenCode}</b></span>} sub={R.codeSource === "label" ? "Read off the tongue label" : "Typed"}
            right={<button type="button" className="nx-cap nx-cap--grey" data-act="change-code" onClick={() => { R.setChosenCode(null); R.setCodeSource(null); }}>Change</button>} /></Group>
          {R.nearRelatives.length > 0 && <Group footer={<Warn text={`Heads-up: ${chosenCode} is close to “${R.nearRelatives[0].product.name}” (${formatStyleCodeForDisplay(R.nearRelatives[0].code)} — ${R.nearRelatives[0].reason}). Make sure the shoe you're holding is ${product.name} before saving.`} />}><div /></Group>}
        </>
      ) : chosenCode && conflictOwners.length > 0 && !siblingOk ? (
        <>
          <Group header={`${chosenCode} Is Already on ${conflictOwners.length > 1 ? `${conflictOwners.length} Shoes` : "This Shoe"}`}>
            {[...conflictOwners, product].map((x, i) => (
              <div key={x.id} className="nx-item" style={{ "--nx-ph": "110px" }}>
                <ProductPic product={x} size={110} />
                <span className="nx-row__t"><span>{x.name}</span><span className="nx-t-fn nx-l2">{i < conflictOwners.length ? "Already carries this code" : "The product you selected"}</span></span>
              </div>
            ))}
          </Group>
          <Note tone=""><b>Is {conflictOwners.length > 1 ? "any of those the same shoe" : "that the same shoe"}, or a different colourway?</b> <span className="nx-l2">The tongue label prints no colour, so one code on several colourways is normal. Look at the photos.</span></Note>
          {R.siblingErr && <Note tone="nx-red">{R.siblingErr}</Note>}
          <div style={{ display: "grid", gap: 8, ...pad, marginBottom: 16 }}>
            <Button kind="tint" data-act="different-colourway" disabled={busy || held} onClick={different}>
              {R.siblingBusy ? "Recording…" : conflictOwners.length > 1 ? "DIFFERENT Colourway to ALL of These — Keep Them All" : "DIFFERENT Colourway — Keep Both"} (Opens the Current App)
            </Button>
            <Button kind="grey" data-act="same-shoe" disabled={busy || held} onClick={same}>{conflictOwners.length > 1 ? "SAME as One of These" : "SAME Shoe"} (Opens the Current App — Find This Shoe There Again)</Button>

            <Button kind="plain" data-act="re-enter" onClick={() => { R.setChosenCode(null); R.setCodeSource(null); R.setSiblingErr(null); }}>Re-enter the Code</Button>
          </div>
        </>
      ) : chosenCode && conflictOwners.length > 0 && siblingOk ? (
        <Box tone="nx-green">Style number: <b>{chosenCode}</b>, shared with {conflictOwners.map((x) => x.name).join(", ")} as a <b>different colourway</b>. All keep the code; none is flagged.</Box>
      ) : R.aliasTokens ? (
        <Group><Row title={<span className="nx-t-fn nx-green">Label reading captured: no printed article number; the label's own wording ({R.aliasTokens.slice(0, 4).join(" · ")}{R.aliasTokens.length > 4 ? " …" : ""}) will identify this shoe.</span>}
          right={<button type="button" className="nx-cap nx-cap--grey" data-act="retake" onClick={() => R.setAliasTokens(null)}>Retake</button>} /></Group>
      ) : R.skipReason ? (
        <Group><Row title={`No style number — ${R.SKIP_LABELS[R.skipReason]}`} right={<button type="button" className="nx-cap nx-cap--grey" data-act="change-skip" onClick={() => R.setSkipReason(null)}>Change</button>} /></Group>
      ) : (
        <div style={{ ...pad, marginBottom: 16 }}>
          {mayWrite("labelRead") ? <TongueLabelReader busy={busy || !mayWrite("labelRead")} onCode={(c, m) => { if (!mayWrite("labelRead")) return; R.takeCode(c, m); }} onTokens={(t, m) => { if (!mayWrite("labelRead")) return; R.takeTokens(t, m); }} /> : <ReaderOff door="stock.cleanup" />}
          {!R.skipOpen ? <Button kind="plain" data-act="no-code" onClick={() => R.setSkipOpen(true)}>This Shoe Has No Readable Style Number</Button>
            : <div style={{ display: "grid", gap: 8, marginTop: 10 }}>{STYLE_SKIP_REASONS.map((r) => <Button key={r} kind="grey" onClick={() => { R.setSkipReason(r); R.setSkipOpen(false); }}>{R.SKIP_LABELS[r]}</Button>)}</div>}
        </div>
      )}

      <H>2 · Which Size Is on Display?</H>
      <SizeGrid sizes={R.sizes} chosen={size} onPick={R.setSize} marks={R.marks} disabled={busy} item={product} />

      {size && (
        <>
          <H>3 · Which Shop Is This Display At?</H>
          <div style={pad} data-testid="dispstore"><Segmented label="Shop" value={R.dispStore} onChange={(s) => { if (!busy) R.setDispStore(s); }} options={displayStoresForHub(E.hub).map((s) => [s, displayStoreLabel(s)])} /></div>
        </>
      )}
      {size && !R.existing && (
        <>
          <Group>
            <Row title={<>How many size <SizeTag size={size} item={product} /> on display?</>}
              right={<span style={{ display: "flex", alignItems: "center", gap: 10 }}><b className="nx-t-t3 nx-num" style={{ minWidth: 30, textAlign: "center" }}>{R.qty}</b>
                <Stepper label="displays" minusOff={busy || R.qty <= 1} plusOff={busy} onMinus={() => R.setQty((q) => Math.max(1, q - 1))} onPlus={() => R.setQty((q) => q + 1)} /></span>} />
          </Group>
          <div style={pad}>
            <Button data-act="register" busy={busy} disabled={!R.styleReady || !R.dispStore || regOff}
              onClick={() => { if (!mayWrite("register")) return; E.doRegister({ product, size, qty: R.qty, styleCode: R.styleCodePayload, store: R.dispStore }); }}>
              Register Size {size}{R.codeOnFile || chosenCode ? " + Style Number" : R.aliasTokens ? " + Label Reading" : ""}
            </Button>
            {regOff && <Untested />}
            {!R.styleReady && <div className="nx-t-fn nx-yellow" style={{ marginTop: 8 }}>{conflictOwners.length > 0 && !siblingOk ? "Answer the question above first: same shoe, or a different colourway?" : "Capture the style number off the tongue label first (or mark it unreadable)."}</div>}
            {R.styleReady && !R.dispStore && <div className="nx-t-fn nx-yellow" style={{ marginTop: 8 }}>Pick which shop the display stands at: the count needs to know where it is.</div>}
          </div>
        </>
      )}
      {size && R.existing && (
        <>
          <Box tone="nx-green">Already registered: {R.existing.qty} unit{R.existing.qty > 1 ? "s" : ""} of size <SizeTag size={size} item={product} />. Registering it again adds nothing.</Box>
          <div style={{ display: "grid", gap: 10, ...pad }}>
            <Button kind="tint" data-act="save-shop" disabled={busy || !R.dispStore || regOff} onClick={() => { if (!mayWrite("register")) return; E.doRegister({ product, size, qty: R.existing.qty || 1, styleCode: R.styleCodePayload, store: R.dispStore }); }}>
              Save Which Shop This Display Is At{R.dispStore ? ` — ${displayStoreLabel(R.dispStore)}` : ""}
            </Button>
            <Button kind="grey" data-act="extra" disabled={busy || regOff} onClick={() => { if (!mayWrite("register")) return; E.doExtra({ product, size, store: R.dispStore }); }}>This Is a SECOND Physical Display — Add One More</Button>
            {regOff && <Untested />}
          </div>
        </>
      )}
    </div>
  );
}

/** C094: count one size. The number to expect on the shelf leaves out what the system knows is elsewhere. */
function CountPanel({ E }) {
  const C = useCountPanelEngine({ panel: E.panel, hub: E.hub, hubStock: E.hubStock || {}, counted: E.counted, busy: E.busy, canAdjust: E.canAdjust, offSources: E.offSources,
    offError: E.offError, onRetryOffShelf: () => E.loadOffShelf(E.hub), registry: E.registry, identityMap: E.identity.map, onRecord: E.doCount, onClose: () => E.setPanel(null) });
  const { product, sizeKey, record, staleRecord, sources, off } = C, busy = E.busy, panel = E.panel;
  const id = identityFor(product, E.identity.map);
  const countOff = !mayWrite("count");
  return (
    <div style={{ paddingBottom: 32 }}>
      <Group>
        <div className="nx-item" style={{ "--nx-ph": "84px", alignItems: "flex-start" }}>
          <ProductPic product={product} size={84} />
          <span className="nx-row__t" style={{ gap: 4 }}><span className="nx-t-h">{product.name}</span><span className="nx-t-fn nx-l2">{cleanupHubLabel(E.hub)} · scan, confirm, continue</span>
            <IdentityText codes={id.codes} aliases={id.aliases} empty="No style code on record" /></span>
        </div>
      </Group>
      <H>Which Size Are You Counting?</H>
      <SizeGrid sizes={C.labels} chosen={sizeKey ? sizeLabelOf(sizeKey) : null} marks={C.marks} disabled={busy}
        onPick={(label) => { C.setSizeKey(C.keyByLabel[label]); C.setActual(""); }} />
      {sizeKey && (
        <div style={{ marginTop: 18 }}>
          {record && <Box tone="nx-green">Already counted this session ({record.action} · {record.actual} on the shelf{Number(record.offShelf) > 0 ? ` + ${record.offShelf} off-shelf` : ""}).</Box>}
          {staleRecord && <Box tone="nx-yellow">Counted {staleRecord.actual} on {String(staleRecord.at || "").slice(0, 10)}, then <b>+{Number(staleRecord.staleDelta) || 0} landed from a released shipment</b>{staleRecord.staleAt ? ` on ${String(staleRecord.staleAt).slice(0, 10)}` : ""}. Count this shelf again.</Box>}
          {!record && !sources && !E.offError && <Box tone="nx-yellow">Loading the off-shelf picture (displays, waiting orders)… one moment.</Box>}
          {!record && !sources && E.offError && (
            <>
              <Box tone="nx-red">The off-shelf picture could not load ({E.offError}). Counting is paused: recording against bare booked totals is how display units get destroyed.</Box>
              <div style={pad}><Button kind="grey" data-act="retry-offshelf" disabled={busy} onClick={() => E.loadOffShelf(E.hub)}>Retry Loading</Button></div>
            </>
          )}
          {!record && sources && (
            <>
              <div style={{ textAlign: "center", ...pad, marginBottom: 16 }}>
                <div className="nx-t-fn nx-l2">Expect on this shelf</div>
                <div className="nx-t-lt nx-num" data-testid="shelf-expected">{C.shelfExpected}</div>
                <div className="nx-t-fn nx-l2">{C.unitWord} of size {sizeLabelOf(sizeKey)}</div>
                {panel.tally > 0 && sizeKey === C.scannedKey && <div data-testid="scan-tally" className="nx-t-fn nx-amber" style={{ marginTop: 8 }}>Scanned {panel.tally}. Scan the next one, or tap {E.canAdjust ? "Adjust" : "Flag"} when the shelf is done.</div>}
                {off.total > 0 && <div className="nx-t-fn nx-amber" style={{ marginTop: 8 }}>{Math.max(0, C.expected)} booked{off.parts.map((x, i) => <span key={i}> · {x.qty} {x.label}</span>)} · expect {C.shelfExpected} here</div>}
                {C.hasUnverifiable && <div className="nx-t-fn nx-yellow" style={{ marginTop: 6 }}>Part of this cell is a display with no shop on record: you cannot check it from here. Count the shelf in front of you; the display unit stays booked.</div>}
                {C.shelfRaw < 0 && <div className="nx-t-fn nx-yellow" style={{ marginTop: 6 }}>The books disagree: {Math.max(0, C.expected)} booked but {off.total} known to be off the shelf. Count what you see; the difference is recorded honestly.</div>}
              </div>
              <div style={{ display: "grid", gap: 10, ...pad }}>
                {C.shelfRaw >= 0 && <Button data-act="shelf-matches" disabled={busy || countOff} onClick={() => { if (!mayWrite("count")) return; C.record_({ actualCount: C.shelfExpected }); }}>Shelf Matches — {C.shelfExpected}</Button>}
                <div style={{ display: "flex", gap: 10, alignItems: "center" }}>
                  <div style={{ flex: 1, minWidth: 0 }}><Field value={C.actual} onChange={(v) => C.setActual(String(v).replace(/\D/g, ""))} inputMode="numeric" placeholder="Different? Enter the real count" /></div>
                  <button type="button" className="nx-cap nx-cap--tint" data-act="adjust" style={{ minWidth: 76, minHeight: 44 }} disabled={busy || C.actual === "" || countOff} onClick={() => { if (!mayWrite("count")) return; C.record_({ actualCount: Number(C.actual) }); }}>{E.canAdjust ? "Adjust" : "Flag"}</button>
                </div>
                {countOff && <Untested />}
                {!E.canAdjust && <div className="nx-t-fn nx-l2">Mismatches are flagged for an admin to apply. Your count is never lost.</div>}
              </div>
            </>
          )}
        </div>
      )}
    </div>
  );
}
