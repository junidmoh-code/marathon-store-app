// ─── DISPLAY CHECKS (P02-displaychecks) ──────────────────────────────────────
// Today, Availability and Analytics are segments of one screen; Settings is its own screen, for
// those who manage checks. Every read, sum and save is the old module's own, lifted word for word
// into pages/DisplayChecks/*.engine.jsx: this file only draws what those hooks return and calls
// what they give. The shop is the app-wide active shop, switched the same way as today.
import React, { useEffect, useState } from "react";
import { WebOrderCode, WebWaitChip } from "../../components/online/WebOrderBadge";
import { formatSaTime, isNoStock, isOnlinePick } from "../../pages/DisplayChecks/feedModel";
import { useTick } from "../../pages/DisplayChecks/index.engine.jsx";
import { useTodayViewEngine } from "../../pages/DisplayChecks/TodayView.engine.jsx";
import { useWebsiteOrderRowEngine, useWebsiteOrdersEngine } from "../../pages/DisplayChecks/WebsiteOrdersStrip.engine.jsx";
import { useCheckSheetEngine } from "../../pages/DisplayChecks/CheckSheet.engine.jsx";
import { useStyleCodeCaptureEngine } from "../../pages/DisplayChecks/StyleCodeCapture.engine.jsx";
import { ScanCamera, useAvailabilityEngine, useResultCardEngine, useSizeTableEngine } from "../../pages/DisplayChecks/AvailabilityView.engine.jsx";
import { humanDuration, useAnalyticsEngine } from "../../pages/DisplayChecks/AnalyticsView.engine.jsx";
import { requestSwitch } from "../../utils/activeStore";
import { PACKER_INSTRUCTION } from "../../utils/onlineOrders";
import { SHOP_LABELS } from "../../utils/stores";
import { formatStyleCodeForDisplay, isKnownStyleCodeFormat } from "../../utils/styleCode";
import { useRoot } from "../engine";
import { writeSwitch } from "../writes";
import { useDisplayChecks } from "../hosts/P02-displaychecks.jsx";
import { ActionSheet, Button, Cover, DayHeader, Group, Icon, IconButton, Page, Row, Search, Segmented, Sheet, SkeletonRows, SplitBar, State, Warn, cx } from "../kit";
import { useNav, useScreen } from "../nav";
import { CurrentAppRow } from "../parts";
import { ProductPic, useGlide, useGrow } from "./shared";

// ── Buttons that write (Junid, 23 Dec 22:55) ──
// The preview runs on the shop's live data, so every button that writes ships switched off, with "Not tested yet"
// beside it, until its same-writes test and its review have passed. The one app-wide switch (../writes) decides;
// a job goes in PASSED as true only with a named passed test and review. Each handler checks again, so a key,
// a scan or a double tap cannot get round a switched-off button.
// Jobs: check (Display Confirmed), nostock (No Stock Available), override (Still Not There, Record No Stock),
// web-handed, web-notfound, web-putback (website lines, strip and sheet), stylecode (Save Style Code).
const PASSED = {
  "check": true, // jobs: P02-displaychecks-s/check: no stock, the system says 2, Check Again, then confirmed | P02-displaychecks/confirm a display; run 51461979195; review S145A review-keys.md PASS 76b1423b
  "nostock": true, // jobs: P02-displaychecks-s/check: no stock, the system says 2, Still Not There | P02-displaychecks-s/check: no stock, the system says 2, Check Again, then confirmed | P02-displaychecks/record no stock; run 51461979195; review S145A review-keys.md PASS 76b1423b
  "override": true, // jobs: P02-displaychecks-s/check: no stock, the system says 2, Still Not There; run 51461979195; review S145A review-keys.md PASS 76b1423b
  "web-handed": true, // jobs: P02-displaychecks/website line handed over; run 51461979195; review S145A review-keys.md PASS 76b1423b
  "web-notfound": true, // jobs: P02-displaychecks/website line not found, two taps; run 51461979195; review S145A review-keys.md PASS 76b1423b
  "web-putback": true, // jobs: P02-displaychecks/website return put back; run 51461979195; review S145A review-keys.md PASS 76b1423b
};
export const mayWrite = writeSwitch(PASSED);
export const NotTested = () => <span className="nx-t-fn nx-yellow" data-testid="not-tested">Not tested yet</span>;
const JOBS = ["check", "nostock", "override", "web-handed", "web-notfound", "web-putback", "stylecode"];

const sizeOf = (c) => (c?.size && c.size !== "_" ? String(c.size) : null);
const shopName = (id) => SHOP_LABELS[id] || id || "—";
/** The photo a check carries (the sale's snapshot), drawn like any product photo. */
const picOf = (c) => ({ id: c.productId, photoUrl: c.photoUrl || null, productType: "clothing" });
const Head = ({ children }) => <div className="nx-t-fn nx-l2" style={{ padding: "18px var(--m-side) 6px", textTransform: "uppercase" }}>{children}</div>;

/** Two to four shops: one tap, as today's shop buttons, under the title; the confirmation that follows is the same
 *  app-wide one. A long name goes onto two lines rather than being cut ("Marathon PE", "Concrete (off)" at 320). */
const segmentedShops = (E) => E.PICKER_STORES.length >= 2 && E.PICKER_STORES.length <= 4;
const twoLines = { display: "block", whiteSpace: "normal", lineHeight: 1.05, overflowWrap: "anywhere" };
export function ShopSegments({ E }) {
  if (!segmentedShops(E)) return null;
  return <div data-testid="dc-shops"><Segmented label="Shop" options={E.PICKER_STORES.map((s) => [s.id, <span key={s.id} style={twoLines}>{s.label}</span>])} value={E.store} onChange={(id) => requestSwitch(id)} /></div>;
}
/** For a Page's `under`: the shop switch, or nothing at all (so no empty bar is drawn). */
export const shopsUnder = (E) => (segmentedShops(E) ? <ShopSegments E={E} /> : undefined);

/** The shop over the large title when there is one shop, or more than four: pressing it lists every shop. */
export function ShopContext({ E }) {
  const [open, setOpen] = useState(false);
  if (E.PICKER_STORES.length < 2) return <span className="nx-context" style={{ color: "var(--m-l2)" }}>{E.storeLabel}</span>;
  if (segmentedShops(E)) return null;   // drawn under the title instead (ShopSegments)
  return (
    <>
      <button type="button" className="nx-context" data-testid="dc-shop" aria-label={`Display checks for ${E.storeLabel}. Change shop`} onClick={() => setOpen(true)}>{E.storeLabel}<Icon name="down" size={15} /></button>
      <ActionSheet open={open} onClose={() => setOpen(false)} title="Which shop?" items={E.PICKER_STORES.map((s) => ({ key: s.id, text: s.label, check: s.id === E.store, onClick: () => requestSwitch(s.id) }))} />
    </>
  );
}

/** "On duty", the person and a ticking clock, as in today's header. */
function OnDuty({ name }) {
  const now = useTick();
  return <div className="nx-t-fn nx-l2 nx-num" data-testid="dc-on-duty" style={{ padding: "0 var(--m-side) 4px" }}>On duty · {name} · {now.toLocaleTimeString("en-GB", { hour12: false })}</div>;
}

// ── The screen ──
export function DisplayChecks() {
  const E = useDisplayChecks(), app = useRoot(), nav = useNav(), scr = useScreen();
  if (!E) return <Page title="Display Checks"><SkeletonRows n={6} photo={60} /></Page>;
  const segs = E.visibleTabs.filter((t) => t.key !== "settings");
  const tab = segs.some((t) => t.key === E.tab) ? E.tab : "today";
  const products = app?.products;
  return (
    <Page title="Display Checks" stick={1} context={<ShopContext E={E} />}
      trail={E.canManage && <IconButton icon="gear" label="Display Check Settings" data-to="shop.checks.settings" onClick={() => nav.push("shop.checks.settings")} />}
      under={<><ShopSegments E={E} /><Segmented label="Display checks" options={segs.map((t) => [t.key, t.label])} value={tab} onChange={E.switchTab} /></>}>
      <OnDuty name={E.displayName} />
      {tab === "today" && <CurrentAppRow screen="shop.checks" may={JOBS.map(mayWrite)} />}
      {/* All segments stay mounted, only the open one shown: as today, a switch never drops a listener or a search. */}
      <div hidden={tab !== "today"}><Today E={E} products={products} active={scr.active && tab === "today"} /></div>
      <div hidden={tab !== "availability"}><Availability store={E.store} products={products} active={scr.active && tab === "availability"} /></div>
      {E.canManage && <div hidden={tab !== "analytics"}><Analytics E={E} /></div>}
    </Page>
  );
}

// ── Today ──
function Today({ E, products, active }) {
  const f = E.feed;
  const T = useTodayViewEngine({ store: E.store, active, activeItems: f.activeItems, completedItems: f.completedItems, ready: f.ready, error: f.error, products });
  const [waitOpen, setWaitOpen] = useState(false), [doneOpen, setDoneOpen] = useState(false);
  const box = useGlide();
  const [n, end] = useGrow(T.gridRows.length, E.store);
  useEffect(() => { if (!active) T.setSheetCheck(null); }, [active]);   // eslint-disable-line react-hooks/exhaustive-deps
  if (!E.store) return <State icon="shop" title="No Store in Scope" />;
  if (f.ready && f.error) return <State icon="warning" title="Feed Unavailable" text={`Today's checks couldn't be read for this store. This isn't an empty day, it's a read error${typeof f.error === "string" ? ` (${f.error})` : ""}. It clears on its own once the feed is reachable.`} />;
  const nothingYet = f.ready && !f.error && T.feed.outstanding.length === 0 && T.feed.waiting.length === 0 && T.feed.completed.length === 0;
  const s = T.feed.stats;
  return (
    <>
      <WebsiteOrders store={E.store} rows={T.websiteRows} />
      <div data-testid="dc-stats" style={{ display: "grid", gridTemplateColumns: "1fr 1.3fr 1fr", gap: 8, padding: "8px var(--m-side) 6px" }}>
        <Stat label="Assigned" value={s.assigned} />
        <Stat label="Completion" value={`${s.done} / ${s.assigned}`} />
        <Stat label="Outstanding" value={s.outstanding} sub={s.waiting > 0 ? `${s.waiting} waiting` : null} />
      </div>
      <div style={{ padding: "0 var(--m-side) 4px" }}><SplitBar thin parts={[[s.done, "amber", "done"], [s.outstanding, null, "outstanding"]]} /></div>
      {!f.ready ? <SkeletonRows n={5} photo={60} />
        : nothingYet ? <State icon="check" title="Nothing Outstanding" text="No clothing or perfume has sold today, or every display has been checked. New checks appear here the moment an item sells." />
          : null}
      {T.gridRows.length > 0 && <>
        <Head>Outstanding ({T.gridRows.length})</Head>
        <div ref={box}>{T.gridRows.slice(0, n).map((c) => <CheckRow key={c.key} c={c} variant="outstanding" onOpen={T.setSheetCheck} />)}{end}</div>
      </>}
      {T.feed.waiting.length > 0 && <>
        <DayHeader label="Waiting on Stock" count={T.feed.waiting.length} open={waitOpen} onToggle={() => setWaitOpen((o) => !o)} />
        {waitOpen && <Grown list={T.feed.waiting} variant="waiting" />}
      </>}
      {T.feed.completed.length > 0 && <>
        <DayHeader label="Completed" count={T.feed.completed.length} open={doneOpen} onToggle={() => setDoneOpen((o) => !o)} />
        {doneOpen && <Grown list={T.feed.completed} variant="completed" />}
      </>}
      <CheckSheetSlot E={E} check={T.sheetCheck} onClose={() => T.setSheetCheck(null)} progress={T.codeProgress} products={products} />
    </>
  );
}
const Stat = ({ label, value, sub }) => (
  <div style={{ minWidth: 0 }}>
    <div className="nx-t-fn nx-l2 nx-clip">{label}</div>
    <div className="nx-t-t2 nx-num nx-clip" style={{ fontWeight: 700 }}>{value}</div>
    <div className="nx-t-c1 nx-l3 nx-clip" style={{ minHeight: "1rem" }}>{sub || "\u00a0"}</div>
  </div>
);
function Grown({ list, variant }) {
  const [n, end] = useGrow(list.length, variant);
  return <div>{list.slice(0, n).map((c) => <CheckRow key={c.key} c={c} variant={variant} />)}{end}</div>;
}

/** One check. Outstanding: the whole row opens the check sheet. Waiting: grey, nothing to do. Completed: dimmed, with its result. */
function CheckRow({ c, variant, onOpen }) {
  const online = isOnlinePick(c), held = variant === "waiting", done = variant === "completed";
  const name = c.productName || "Unknown", size = sizeOf(c), sold = formatSaTime(c.lastSoldAt || c.firstSoldAt || c.createdAt), sales = Number(c.saleCount) || 1;
  const line = [size && `Size ${size}`, !online && sold && `Sold ${sold}`, !online && sales > 1 && `×${sales}`].filter(Boolean).join(" · ");
  const flags = [online && <span key="w" className="nx-green">{webLabel(c)}</span>, c.repeatOf && <span key="r" className="nx-amber">Repeat</span>, held && <span key="h" className="nx-l2">Waiting on stock</span>].filter(Boolean);
  return (
    <div className="nx-item" data-glide={c.key} data-check={c.key} data-variant={variant} style={{ "--nx-ph": "60px", opacity: done ? 0.6 : 1 }}>
      {onOpen && <button type="button" className="nx-item__tap" aria-label={`${online ? "Pick for website order" : "Check Display"}: ${name}${size ? `, size ${size}` : ""}`} onClick={() => onOpen(c)} />}
      <ProductPic product={picOf(c)} size={60} dim={held} />
      <span className="nx-row__t" style={{ flex: 1, minWidth: 0 }}>
        <span className="nx-clip2">{name}</span>
        {line && <span className="nx-t-fn nx-l2 nx-num">{line}</span>}
        {flags.length > 0 && <span className="nx-t-fn" style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>{flags}</span>}
        {online && !done && c.checkProperly === true && <span role="alert" className="nx-t-fn nx-red" style={{ fontWeight: 700 }}>Check properly. Website order</span>}
        {online && !done && <span className="nx-t-fn nx-green">{PACKER_INSTRUCTION}</span>}
        {done && <Result c={c} />}
      </span>
      {onOpen && <button type="button" className="nx-cap" data-act="check" aria-hidden="true" tabIndex={-1} onClick={() => onOpen(c)}>{online ? "Pick" : "Check"}</button>}
    </div>
  );
}
const webLabel = (r) => `Website · ${r.orderNumber != null ? `#${r.orderNumber}` : r.ref || "—"}${Number(r.qty) > 1 ? ` · ×${Number(r.qty)}` : ""}`;
function Result({ c }) {
  const who = (c.completedBy && (c.completedBy.name || c.completedBy.uid)) || "—", when = formatSaTime(c.completedAt);
  let text, tone;
  if (isOnlinePick(c)) { const handed = c.result === "handed"; text = handed ? "Handed to packer" : "Not found"; tone = handed ? "nx-green" : "nx-amber"; }
  else { const no = isNoStock(c), over = no && c.resultOverridden === true; text = over ? "No stock, overridden" : no ? "No stock" : "Confirmed"; tone = over ? "nx-amber" : no ? "nx-l2" : "nx-green"; }
  return <span className="nx-t-fn" data-testid="dc-result"><span className={tone} style={{ fontWeight: 600 }}>{text}</span><span className="nx-l2"> · {who} · {when}</span></span>;
}

// ── Website order lines (the old strip, at the top of Today) ──
function WebsiteOrders({ store, rows }) {
  const W = useWebsiteOrdersEngine({ store, rows });
  const box = useGlide();
  if (W?.engineReady !== true) return null;
  return (
    <section data-testid="web-strip" style={{ marginBottom: 6 }}>
      <div className="nx-t-h nx-red" style={{ display: "flex", alignItems: "center", gap: 8, padding: "8px var(--m-side) 6px" }}><Icon name="globe" size={18} />Website Orders<span className="nx-badge" data-testid="web-count">{rows.length}</span></div>
      <div ref={box}>{W.ordered.map((r) => <WebRow key={r.key} store={store} row={r} handover={W.handover} now={W.now} />)}</div>
    </section>
  );
}
function WebRow({ store, row, handover, now }) {
  const R = useWebsiteOrderRowEngine({ store, row, handover, now });
  return (
    <div className="nx-item nx-order" data-web="" data-glide={row.key} data-testid="web-row">
      <ProductPic product={picOf(row)} size={60} />
      <span className="nx-order__t">
        <span className="nx-order__h"><WebOrderCode code={R.code} size={22} />{R.note && <span className="nx-t-fn nx-clip" data-testid="web-code-note">{R.note}</span>}{!R.isReturn && <WebWaitChip since={row.createdAt || row.activatedAt} now={now} />}</span>
        <span className="nx-t-sub nx-clip2" style={{ fontWeight: 700 }}>{row.productName || "Item"}</span>
        <span className="nx-t-fn nx-l2 nx-num">{R.size ? `Size ${R.size} · ` : ""}Qty {row.qty || 1}</span>
        {row.movedNote && <span className="nx-t-fn nx-yellow" data-testid="web-moved-note">{row.movedNote}</span>}
        {row.checkProperly === true && <span role="alert" className="nx-t-fn nx-red" data-testid="web-check-properly" style={{ fontWeight: 700 }}>Check properly. Website order</span>}
        <span className={cx("nx-t-fn", R.isReturn && "nx-green")} data-testid={R.isReturn ? "web-return-text" : undefined}>
          {R.isReturn ? "Return to shelf. The customer swapped it. Put it back on the floor." : `Pull and ${handover.charAt(0).toLowerCase()}${handover.slice(1)}`}
        </span>
        {R.error && <span className="nx-t-fn nx-red" role="alert">{R.error}</span>}
        <span className="nx-order__f nx-live">
          {(R.isReturn ? mayWrite("web-putback") : mayWrite("web-notfound") && mayWrite("web-handed")) ? <span style={{ flex: 1 }} /> : <span style={{ flex: 1 }}><NotTested /></span>}
          {R.isReturn
            ? <button type="button" className="nx-cap" data-act="put-back" disabled={R.busy || !mayWrite("web-putback")} onClick={() => { if (!mayWrite("web-putback")) return; R.complete("put_back"); }}>Put Back</button>
            : <>
              <button type="button" className={cx("nx-cap nx-cap--grey", R.confirmNotFound && "nx-red")} data-act="notfound" disabled={R.busy || !mayWrite("web-notfound")}
                onClick={() => { if (!mayWrite("web-notfound")) return; if (R.confirmNotFound) R.complete("not_found"); else R.setConfirmNotFound(true); }}>{R.confirmNotFound ? "Tap Again: Not Found" : "Not Found"}</button>
              <button type="button" className="nx-cap" data-act="handed" disabled={R.busy || !mayWrite("web-handed")} onClick={() => { if (!mayWrite("web-handed")) return; R.complete("handed"); }}>Handed Over</button>
            </>}
        </span>
      </span>
    </div>
  );
}

// ── The check sheet ──
/** Keeps the last check while the sheet slides away, then lets go of it (its keyboard trap goes with it). */
function CheckSheetSlot({ E, check, onClose, progress, products }) {
  const [shown, setShown] = useState(check);
  if (check && check !== shown) setShown(check);
  useEffect(() => { if (check) return undefined; const t = setTimeout(() => setShown(null), 500); return () => clearTimeout(t); }, [check]);
  if (!shown) return null;
  const product = (products || []).find((p) => p && p.id === shown.productId) || null;
  return <CheckSheet key={shown.key} open={!!check} store={E.store} check={shown} onClose={onClose} progress={progress} product={product} />;
}
function CheckSheet({ open, store, check, onClose, progress, product }) {
  const C = useCheckSheetEngine({ store, check, onClose, styleCodeProgress: progress, product });
  const close = () => { if (!C.busy) onClose(); };
  // Each button its own job; the handler checks again, so nothing gets round a switched-off one.
  const jobs = C.online ? ["web-handed", "web-notfound"] : C.override ? ["override"] : ["check", "nostock"];
  const go = (job, ...args) => () => { if (!mayWrite(job)) return; C.complete(...args); };
  const footer = <>
    {!jobs.every((j) => mayWrite(j)) && <NotTested />}
    {C.online ? <>
      <Button data-act="handed" busy={C.busy} disabled={!mayWrite("web-handed")} onClick={go("web-handed", "handed")}>Handed to Packer</Button>
      <Button kind="grey" data-act="not-found" disabled={C.busy || !mayWrite("web-notfound")} onClick={go("web-notfound", "not_found")}>Not Found</Button>
      <Button kind="plain" disabled={C.busy} onClick={onClose}>Cancel</Button>
    </> : C.override ? <>
      <Button data-act="check-again" disabled={C.busy} onClick={() => C.setOverride(null)}>Check Again</Button>
      <Button kind="plain" data-act="record-no-stock" busy={C.busy} disabled={!mayWrite("override")} onClick={go("override", "no_stock", true)}>Still Not There, Record No Stock</Button>
    </> : <>
      <Button data-act="confirmed" busy={C.busy} disabled={!mayWrite("check")} onClick={go("check", "confirmed")}>Display Confirmed</Button>
      <Button kind="grey" data-act="no-stock" disabled={C.busy || !mayWrite("nostock")} onClick={go("nostock", "no_stock")}>No Stock Available</Button>
      <Button kind="plain" disabled={C.busy} onClick={onClose}>Cancel</Button>
    </>}
  </>;
  return (
    <Sheet open={open} onClose={close} scrimCloses={!C.busy} detent="content" title=" " label={`Complete display check: ${C.name}`} footer={footer}
      lead={<><ProductPic product={product || picOf(check)} size={64} /><span style={{ flex: "1 1 60%", minWidth: 0, display: "grid", gap: 1 }}>
        <span className="nx-t-h nx-clip2">{C.name}</span>
        <span className="nx-t-sub nx-l2 nx-num">{[C.size && `Size ${C.size}`, !C.online && C.soldAt && `Sold ${C.soldAt}`].filter(Boolean).join(" · ") || "\u00a0"}</span>
        {C.online && <span className="nx-t-fn nx-green">{webLabel(check)}</span>}
      </span></>}>
      <div ref={C.sheetRef} tabIndex={-1} style={{ outline: "none" }} data-testid="dc-sheet">
        {C.error && <div role="alert" className="nx-t-sub nx-red" style={{ padding: "4px 0 8px" }}>{String(C.error)}</div>}
        {C.override && <Group footer="Check the shelf again."><Row title={<span className="nx-yellow">Inventory shows {C.override.stockQty} × {C.size || "—"}</span>} /></Group>}
        {check.productId && !C.override && <StyleCode productId={check.productId} productName={C.name} existingCode={product && product.styleCodeNormalised} progress={progress} />}
        {C.online && check.checkProperly === true && <div role="alert" className="nx-t-sub nx-red" style={{ fontWeight: 700, padding: "8px 0" }}>Check properly. Website order</div>}
        {C.online && <div className="nx-t-sub nx-green" style={{ fontWeight: 600, padding: "8px 0" }}>{PACKER_INSTRUCTION}</div>}
      </div>
    </Sheet>
  );
}

/** The optional style code, as today: closed until asked for, never in the way of the check. */
function StyleCode({ productId, productName, existingCode, progress }) {
  const S = useStyleCodeCaptureEngine({ productId, productName, existingCode, progress });
  const note = progressText(progress);
  if (S?.engineReady !== true) {
    return <Group footer={note}><Row icon="check" title="Style Code" value={<span className="nx-num">{formatStyleCodeForDisplay(existingCode)}</span>} /></Group>;
  }
  if (!S.open) return <Group footer={note}><Row button icon="tag" title="Add Style Code (Optional)" data-act="add-style-code" onClick={() => S.setOpen(true)} /></Group>;
  if (S.done) return <Group footer="Its name, photo and category are unchanged. Anything the catalogue suggests waits for an admin to approve it."><Row icon="check" title="Style Code Saved" sub={`${formatStyleCodeForDisplay(S.normalised)} is queued against ${productName || "this product"}.`} /></Group>;
  return (
    <Group header="Style Code, Inside Tongue Label" footer={S.error ? <Warn text={String(S.error)} /> : "This only adds the code. The product's name, photo and category are not changed."}>
      <label className="nx-field"><span>Code</span><input data-testid="style-code" placeholder="CT8527-016" value={S.typed} onChange={(e) => S.setTyped(e.target.value)} autoComplete="off" autoCorrect="off" spellCheck={false} style={{ textTransform: "uppercase" }} /></label>
      {!!S.normalised && !isKnownStyleCodeFormat(S.normalised) && <Row title={<span className="nx-yellow nx-t-fn">Unusual format. Saved anyway, an admin will check it.</span>} />}
      <input ref={S.fileRef} type="file" accept="image/*" capture="environment" onChange={S.takePhoto} hidden />
      <Row button icon="camera" title={S.photo ? "Label Photo Added, Retake" : "Photo of the Label (Optional)"} right={S.photo ? <img src={S.photo.dataUrl} alt="Label" width={36} height={36} style={{ objectFit: "cover", borderRadius: 6 }} /> : null} onClick={() => S.fileRef.current && S.fileRef.current.click()} />
      <div style={{ display: "flex", gap: 8, padding: "8px 16px" }}>
        <Button kind="tint" data-act="save-style-code" disabled={!S.canSave || !mayWrite("stylecode")} busy={S.busy} onClick={() => { if (!mayWrite("stylecode")) return; S.save(); }}>Save Style Code</Button>
        <Button kind="plain" disabled={S.busy} onClick={() => { S.setOpen(false); S.setError(null); }}>Cancel</Button>
      </div>
      {!mayWrite("stylecode") && <div style={{ padding: "0 16px 10px" }}><NotTested /></div>}
    </Group>
  );
}
const progressText = (p) => (p && p.total ? `${p.confirmed}/${p.total} sneakers coded (${p.pct}%)${p.needsReview > 0 ? `, ${p.needsReview} awaiting review` : ""}` : undefined);

// ── Availability ──
/** The onKeyDown of the first <input> in a React element tree (the old search box), or nothing. */
export function keyHandlerOf(el) {
  if (!el || typeof el !== "object") return undefined;
  if (Array.isArray(el)) { for (const x of el) { const f = keyHandlerOf(x); if (f) return f; } return undefined; }
  if (el.type === "input") return el.props?.onKeyDown;
  return keyHandlerOf(el.props?.children);
}
function Availability({ store, products, active }) {
  const A = useAvailabilityEngine({ store, products, wide: false, active });
  // Enter acts on what is typed with today's own handler (the top match, else a code lookup only when it looks like a
  // code). It lives inside the old search box, which the lifter moved whole (inputPanel); it is taken from there, not copied.
  const onEnter = keyHandlerOf(A.inputPanel);
  return (
    <>
      <Search value={A.query} onChange={(v) => { A.setQuery(v); A.setNotFound(null); }} placeholder="Search a name, or key a barcode" inputMode={A.looksBarcode ? "numeric" : "text"} onKeyDown={onEnter} data-testid="dc-search">
        <IconButton icon="camera" size={20} label="Scan barcode" data-act="scan" onClick={() => A.setScanning(true)} />
      </Search>
      {A.results.length > 0 && <Group inset={64}>{A.results.map((p) => (
        <button type="button" key={p.id} className="nx-row" data-product={p.id} onClick={() => A.pick(p)}>
          <ProductPic product={p} size={36} radius={8} /><span className="nx-row__t"><span className="nx-clip">{p.name}</span></span>{A.selectedId === p.id && <Icon name="check" size={20} className="nx-amber" />}
        </button>))}</Group>}
      {A.trimmed && !A.looksBarcode && A.results.length === 0 && <div className="nx-t-fn nx-l2" style={{ padding: "4px var(--m-side) 8px" }}>No matches for “{A.trimmed}”</div>}
      {A.notFound ? <State icon="search" title="No Match" text={`Nothing matched ${A.notFound}. Check the code, or type the product name instead.`} />
        : A.selected ? <ResultCard product={A.selected} store={store} />
          : <State icon="barcode" title="Ready" text="Search, key a barcode, or scan to see live stock." />}
      {A.recent.length > 0 && <Group header="Recent">{A.recent.map((p) => <Row key={p.id} title={<span className="nx-clip">{p.name}</span>} onClick={() => A.pick(p)} />)}</Group>}
      <Cover open={A.scanning} onClose={() => A.setScanning(false)} title="Scan Barcode">
        {A.scanning && <ScanCamera onDetected={A.onScanDetected} onClose={() => A.setScanning(false)} />}
      </Cover>
    </>
  );
}
function ResultCard({ product, store }) {
  const R = useResultCardEngine({ product, storeId: store, big: false });
  return (
    <section data-testid="dc-result-card">
      <div style={{ display: "flex", gap: 14, alignItems: "center", padding: "12px var(--m-side) 4px" }}>
        <ProductPic product={product} size={88} radius={12} />
        <span style={{ minWidth: 0, display: "grid", gap: 2 }}><span className="nx-t-h nx-clip2">{product.name}</span><span className="nx-t-fn nx-amber">{shopName(store)} · Floor</span></span>
      </div>
      <SizeTable product={product} sizes={R.sizes} header={shopName(store)} />
      {R.others === null ? <Group><Row button title="Other Stores" data-act="other-stores" onClick={R.loadOthers} /></Group>
        : R.others === "loading" ? <Group><Row title={<span className="nx-l2">Reading other stores…</span>} /></Group>
          : R.otherStoreIds.map((s) => <SizeTable key={s} product={product} sizes={R.others[s]} header={shopName(s)} />)}
    </section>
  );
}
function SizeTable({ product, sizes, header }) {
  const { keys } = useSizeTableEngine({ product, sizes });
  if (sizes === "loading") return <Group header={header}><Row title={<span className="nx-l2">Reading stock…</span>} /></Group>;
  if (sizes === "error") return <Group header={header} footer={<Warn text="Couldn't read stock. Try again." />}><Row title={<span className="nx-l2">No answer</span>} /></Group>;
  if (!keys.length) return <Group header={header}><Row title={<span className="nx-l2">No sizes on record</span>} /></Group>;
  return (
    <Group header={header}>
      {keys.map((sz) => { const qty = typeof sizes?.[sz] === "number" ? sizes[sz] : 0, zero = qty <= 0; return (
        <Row key={sz} title={<span className={cx("nx-num", zero && "nx-red")}>{sz === "_" ? "One Size" : sz}</span>} right={<span className={cx("nx-num nx-t-h", zero && "nx-red")} data-size-qty={sz}>{qty}</span>} />); })}
    </Group>
  );
}

// ── Analytics ──
function Analytics({ E }) {
  const f = E.feed;
  const A = useAnalyticsEngine({ store: E.store, wide: false, activeItems: f.activeItems, completedItems: f.completedItems, ready: f.ready });
  if (!f.ready) return <SkeletonRows n={6} photo={0} />;
  const s = A.stats;
  return (
    <>
      <Group header={`Today · ${shopName(E.store)}`}>
        <Row title="Assigned" value={String(s.assigned)} />
        <Row title="Completed" value={`${s.done} · ${s.completionPct}%`} />
        <Row title="Outstanding" value={<span className={s.outstanding > 0 ? "nx-amber" : undefined}>{s.outstanding}</span>} />
        <Row title="Held" sub="Waiting on stock" value={String(s.waiting)} />
        <Row title="Average Time" sub="Open to done" value={humanDuration(A.avgMs)} />
      </Group>
      <Group header="Results">
        <Row title="Display Confirmed" value={<span className="nx-green">{s.confirmed}</span>} />
        <Row title="No Stock" value={<span className={s.noStock > 0 ? "nx-red" : undefined}>{s.noStock}</span>} />
      </Group>
      <Group header="By Staff">
        {A.staff.length === 0 ? <Row title={<span className="nx-l2">No completions yet today</span>} />
          : A.staff.map(([who, x]) => <Row key={who} title={<span className="nx-clip">{who}</span>} value={`${x.done}${x.noStock > 0 ? ` · ${x.noStock} no stock` : ""}`} />)}
      </Group>
      <Group header="Waiting on Stock, Buying Signal" footer="Today only. Month-over-month trends arrive with the stats function.">
        {A.heldProducts.length === 0 ? <Row title={<span className="nx-l2">Nothing held. Every sold size had stock to restock from.</span>} />
          : A.heldProducts.map(([name, k]) => <Row key={name} title={<span className="nx-clip">{name}</span>} value={<span className="nx-amber">{k}× held</span>} />)}
      </Group>
    </>
  );
}

