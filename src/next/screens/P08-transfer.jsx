// ─── TRANSFER (P08-transfer) ─────────────────────────────────────────────────
// Today: components/stock/Transfer.jsx (C164-C168). Its logic runs here as an exact copy
// (hosts/P08-transfer-engine.jsx, Junid's yes of 23 Dec 2026) through the host (hosts/P08-transfer-transfer.jsx).
// This file only draws, and calls the engine's own handlers with the same arguments as the old drawing.
import React, { useEffect } from "react";
import { deniedHint } from "../../components/stock/transitDoc";
import { formatSize } from "../../utils/sizeLabel";
import { useRoot } from "../engine";
import { Button, Group, IconButton, Page, Row, Search, Sheet, SkeletonRows, State, showToast } from "../kit";
import { CurrentAppRow, Field, NumberField, PickerRow } from "../parts";
import { ProductPic, useGrow } from "./shared";
import { useTransfer } from "../hosts/P08-transfer-transfer.jsx";
import { destinations, draftCounts, goesInTransit, keyOf, labelFor, productSizes, realSizesOf, sizeLabel } from "../hosts/P08-transfer-engine.jsx";
import { NOT_TESTED, mayWrite, stockWho } from "../packages/P08-transfer.js";

const plural = (n, w) => `${n} ${w}${n === 1 ? "" : "s"}`;
const sizeText = (size, product) => sizeLabel(size) || formatSize(size, product);

export function StockTransfer() {
  const E = useTransfer(), app = useRoot();
  const toast = E?.toast;
  // The engine keeps its own clock for its message (3 s, 8 s after a failed send); shown while it is there.
  useEffect(() => { showToast(toast ? { text: toast.text, bad: toast.kind !== "ok", icon: toast.kind === "ok" ? "check" : undefined } : null, 0); }, [toast]);
  useEffect(() => () => showToast(null), []);
  const [n, end] = useGrow(E?.shown?.length || 0, `${E?.search}|${E?.cat}|${E?.from}`);
  // While the engine starts: the same first rows as the screen it becomes, so nothing moves when it arrives (press, c5).
  if (!E) return <Page title="Transfer"><CurrentAppRow screen="stock.transfer" may={["transfer-confirm", "transfer-retry"].map(mayWrite)} /><Group header="Transfer From" footer="Pick a source location to start a transfer."><SkeletonRows n={6} /></Group></Page>;
  const { from, to, registry, lines, totalUnits, overCount, busy } = E;
  const where = (id) => labelFor(id, registry);
  const actorRole = stockWho(app).actorRole;

  const footer = lines.length > 0 ? (
    <div className="nx-foot" data-testid="cart-bar">
      <div className="nx-t-fn nx-l2" style={{ paddingBottom: 6 }}>
        <span className="nx-l1">{plural(lines.length, "line")}, {plural(totalUnits, "unit")}</span> from {where(from)}{overCount ? <span className="nx-yellow">, {overCount} over source</span> : null}
      </div>
      <div style={{ display: "flex", gap: 8 }}>
        <Button kind="grey" onClick={E.clearBasket} data-act="clear" style={{ flex: 1 }}>Clear</Button>
        <Button onClick={() => E.setPicking(true)} data-act="destination" style={{ flex: 2 }}>Destination</Button>
      </div>
    </div>
  ) : null;

  return (
    <Page title="Transfer" footer={footer}>
      <CurrentAppRow screen="stock.transfer" may={["transfer-confirm", "transfer-retry"].map(mayWrite)} />
      {E.draftToRestore && <Restore E={E} where={where} />}
      {!from ? (
        <Group header="Transfer From" footer="Pick a source location to start a transfer.">
          {E.locations.length ? E.locations.map((l) => <Row key={l.id} title={where(l.id)} chevron onClick={() => E.pickSource(l.id)} data-src={l.id} />) : <SkeletonRows n={6} />}
        </Group>
      ) : (
        <>
          <Group><PickerRow label="Transfer From" value={from} onChange={E.pickSource} options={E.locations.map((l) => ({ value: l.id, label: where(l.id) }))} /></Group>
          <Group footer="Scanner armed: scan any item and it drops into the cart. The same product and size stack.">
            <Field label="Barcode" value={E.scan} onChange={E.setScan} inputRef={E.scanRef} autoFocus placeholder="Scan or type" data-act="scan"
              onEnter={(v) => { E.onScanCode(v, { forgiving: true }); E.setScan(""); requestAnimationFrame(() => E.scanRef.current?.focus()); }}
              suffix={<button type="button" className="nx-cap nx-cap--tint nx-live" data-act="add" onClick={() => { E.onScanCode(E.scan, { forgiving: true }); E.setScan(""); E.scanRef.current?.focus(); }}>Add</button>} />
          </Group>
          {E.failedLines.length > 0 && !busy && <Failed E={E} where={where} actorRole={actorRole} />}
          {E.cartGroups.length > 0 && <Cart E={E} />}
          {/* Its row is kept from the start, so Search does not jump when the source's categories arrive (press, c5); it can be
              used once there is more than one, which is when today's screen draws it. */}
          <Group><PickerRow label="Category" disabled={E.categories.length < 2} value={E.cat} onChange={E.setCat} options={[{ value: "all", label: "All" }, ...E.categories.map((c) => ({ value: c, label: c }))]} /></Group>
          <Search value={E.search} onChange={E.setSearch} placeholder={`Search in ${where(from)}`} />
          {E.shown.length === 0
            ? <State icon="search" title={E.search.trim() ? "No Results" : "Search or Scan"} text={E.search.trim() ? "No products match." : "Search above or scan to add items to the transfer."} />
            : <div data-testid="found-list">{E.shown.slice(0, n).map((p) => <Found key={p.id} E={E} p={p} />)}{end}</div>}
        </>
      )}
      <SizePrompt E={E} />
      <Destination E={E} where={where} />
    </Page>
  );
}

/** C165: an unsent cart left on this device. */
function Restore({ E, where }) {
  const d = E.draftToRestore, { dl, units } = draftCounts(d);
  return (
    <Group header="Unsent Transfer Found" footer={`${plural(dl.length, "line")}, ${plural(units, "unit")}${d.from ? ` from ${where(d.from)}` : ""}`}>
      <Row title="Restore Cart" button onClick={E.restoreDraft} data-act="restore" />
      <Row title="Discard" red onClick={E.discardDraft} data-act="discard" />
    </Group>
  );
}

/** C166: lines that did not move on the last send. */
function Failed({ E, where, actorRole }) {
  const { failedLines, lastAttempt, deniedFails, networkFails, stockFails } = E;
  const why = [
    deniedFails > 0 && `${deniedFails} refused by the database (permission)${deniedHint({ code: "PERMISSION_DENIED" }, actorRole)}. Retrying won't help until that is fixed.`,
    networkFails > 0 && `${networkFails} didn't send (network). Tap Retry.`,
    stockFails > 0 && `${stockFails} exceed stock at ${where(E.from)}. Lower the quantity, then retry.`,
  ].filter(Boolean);
  return (
    <Group header={`Transfer Incomplete${lastAttempt ? `, ${lastAttempt.sent} of ${lastAttempt.total} moved` : ""}`}
      footer={<>{plural(failedLines.length, "line")} saved. Lines already moved are done and won't send again.{why.map((t) => <span key={t} style={{ display: "block" }} className="nx-yellow">{t}</span>)}</>}>
      <Row title={`Retry ${plural(failedLines.length, "line")}`} sub={mayWrite("transfer-retry") ? undefined : NOT_TESTED} button disabled={E.busy || !E.to || !mayWrite("transfer-retry")} onClick={() => { if (!mayWrite("transfer-retry")) return; E.doTransfer(); }} data-act="retry" />
    </Group>
  );
}

/** The cart: one block per product, a line per size (C164). */
function Cart({ E }) {
  const { cartGroups, productsById, lineResults, totalUnits, overCount } = E;
  return (
    <>
      <div className="nx-t-fn nx-l2" style={{ padding: "16px var(--m-side) 0" }} data-testid="cart-head">
        Cart: {plural(cartGroups.length, "product")}, {plural(totalUnits, "unit")}{overCount > 0 ? `, ${overCount} over source` : ""}
      </div>
      {cartGroups.map((g) => (
        <Group key={g.productId}>
          <div className="nx-row nx-row--2" data-cart={g.productId}>
            <ProductPic product={productsById[g.productId]} size={44} />
            <span className="nx-row__t"><span className="nx-clip">{g.productName}</span>
              <span className={g.over ? "nx-t-fn nx-yellow" : "nx-t-fn nx-l2"}>{plural(g.total, "unit")}, {plural(g.sizes.length, "size")}{g.over ? ", over source" : ""}</span></span>
            <button type="button" className="nx-cap nx-cap--grey nx-live" data-act="remove-product" onClick={() => E.removeProduct(g.productId)}>Remove</button>
          </div>
          {g.sizes.map((s) => {
            const k = keyOf(g.productId, s.size), lr = lineResults[k], failed = lr?.status === "failed";
            const note = failed
              ? (lr.kind === "stock" ? "Not enough stock, lower the quantity" : lr.kind === "denied" ? "Refused (permission)" : lr.kind === "network" ? "Didn't send, retry" : "Failed, retry")
              : `${s.here} at source${s.over ? ", over" : ""}`;
            return (
              <NumberField key={s.size} label={sizeText(s.size, productsById[g.productId])} value={s.qty} onChange={(v) => E.setLineQty(k, v)} data-line={k}
                hint={failed || s.over ? undefined : note} error={failed || s.over ? note : undefined}
                suffix={<IconButton icon="close" size={16} label={`Remove size ${sizeText(s.size, productsById[g.productId])}`} onClick={() => E.removeLine(k)} style={{ minHeight: 44 }} />} />
            );
          })}
        </Group>
      ))}
    </>
  );
}

/** A search result: tap to open its sizes; each size is capped at what is here (C164). */
function Found({ E, p }) {
  const open = E.openId === p.id, { sizes, inBasket } = productSizes(p, E.avail, E.basket);
  return (
    <>
      <div className="nx-item" style={{ "--nx-ph": "44px" }} data-found={p.id}>
        <button type="button" className="nx-item__tap" aria-label={p.name} aria-expanded={open} onClick={() => E.setOpenId(open ? null : p.id)} />
        <ProductPic product={p} size={44} />
        <span className="nx-row__t"><span className="nx-clip2">{p.name}</span><span className="nx-t-fn nx-l2">{E.srcTotal(p.id)} in stock, {plural(sizes.length, "size")}</span></span>
        {inBasket > 0 && <span className="nx-amber nx-num nx-t-h">{inBasket}</span>}
      </div>
      {open && (
        <Group>
          {sizes.map((sz) => {
            const max = E.avail(p.id, sz), qty = E.basket[keyOf(p.id, sz)]?.qty || 0;
            return <NumberField key={sz} label={sizeText(sz, p)} value={qty || null} onChange={(v) => E.setQty(p, sz, v)} max={max} hint={`${max} here`} placeholder="0" data-size={sz} />;
          })}
        </Group>
      )}
    </>
  );
}

/** C167: a scanned code without a size, for a product that has sizes. */
function SizePrompt({ E }) {
  const sp = E.sizePrompt;
  return (
    <Sheet open={!!sp} onClose={() => E.setSizePrompt(null)} title="Which Size?" detent="content" footer={<Button kind="grey" onClick={() => E.setSizePrompt(null)}>Cancel</Button>}>
      {sp && <>
        <p className="nx-t-fn nx-l2">{sp.product.name}: the barcode didn't carry a size. Pick the one you scanned.</p>
        <div className="nx-sizes">
          {realSizesOf(sp.product).map((sz) => (
            <button type="button" key={sz} className="nx-sz" data-size={sz} onClick={() => { E.scanAdd(sp.product, sz); E.setSizePrompt(null); E.scanRef.current?.focus(); }}>
              <b>{sizeText(sz, sp.product)}</b><small>{E.avail(sp.product.id, sz)} here</small>
            </button>
          ))}
        </div>
      </>}
    </Sheet>
  );
}

/** C168: where the cart goes, then Confirm. */
function Destination({ E, where }) {
  const { from, to, busy, totalUnits, overCount } = E;
  const transit = goesInTransit(to, E.transitOn, from);
  const note = `${transit
    ? `Across buildings: it leaves ${where(from)} now and lands at ${where(to)} when they confirm receipt (In Transit).`
    : "Moves at once (no In Transit step)."}${overCount ? ` ${plural(overCount, "line")} exceed source stock and will be blocked.` : ""}`;
  return (
    <Sheet open={E.picking} onClose={() => { if (!busy) E.setPicking(false); }} title={`Send ${plural(totalUnits, "unit")}`} detent="large"
      footer={<>{!mayWrite("transfer-confirm") && <div className="nx-t-fn nx-yellow" style={{ paddingBottom: 6 }}>{NOT_TESTED}</div>}<div style={{ display: "flex", gap: 8 }}>
        <Button kind="grey" disabled={busy} onClick={() => E.setPicking(false)} style={{ flex: 1 }}>Back</Button>
        <Button busy={busy} disabled={!to || !mayWrite("transfer-confirm")} onClick={() => { if (!mayWrite("transfer-confirm")) return; E.doTransfer(); }} data-act="confirm" style={{ flex: 2 }}>{to ? `Confirm to ${where(to)}` : "Choose Where"}</Button>
      </div></>}>
      <Group header={`From ${where(from)} to`} footer={note}>
        {destinations(E.locations, from).map((l) => <Row key={l.id} title={where(l.id)} check={to === l.id} aria-pressed={to === l.id} onClick={() => E.setTo(l.id)} data-dest={l.id} />)}
      </Group>
    </Sheet>
  );
}

