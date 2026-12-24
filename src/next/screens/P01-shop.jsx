// ─── P01-shop: FIND BY LABEL and the SALE RE-TAG LIST (S145-REDESIGN) ─────────
// Find by Label (shop.label): today's AssistantLabelFinder, drawn as a screen. Every read, every rule and
// every message is the old finder's own code (AssistantLabelFinder.engine.jsx, lifted word for word); the
// camera is the shared TongueLabelReader, used as it is. A product found goes back to the order and opens
// its size sheet, exactly as the old finder does (close, resetSheet, setSelected).
// Sale Re-tag List (shop.retag, you.retag): today's BfSaleStoreList (#bf-sale-list[/<shop>]). Its one read,
// the bfSaleStoreList callable, is the old list's own code (BfSaleStoreList.engine.jsx). Read only.
import React, { useEffect, useRef, useState } from "react";
import { useLabelFinderEngine } from "../../components/assistant/AssistantLabelFinder.engine.jsx";
import { TongueLabelReader } from "../../components/stock/TongueLabelReader";
import { price, useBfSaleStoreListEngine } from "../../components/bfCandidates/BfSaleStoreList.engine.jsx";
import { bfCandidatesApi } from "../../components/bfCandidates/bfCandidatesApi";
import { formatStyleCodeForDisplay } from "../../utils/styleCode";
import { useShop } from "../engine";
import { Button, Group, Icon, Page, Photo, Row, Search, Segmented, SkeletonRows, State, Warn } from "../kit";
import { useNav, useScreen } from "../nav";
import { writeSwitch } from "../writes";
import { ProductPic } from "./shared";

// Reading a label photo costs money (readStyleCodeLabel) and saves what it read, so it is a write job:
// "labelRead": true only with a named passed same-writes test AND review.
const PASSED = {};
const mayWrite = writeSwitch(PASSED);

const plural = (n, w) => `${n} ${w}${n === 1 ? "" : "s"}`;
/** A heading over a plain list, in the look of a group's header. */
const Heading = ({ children, sub }) => <div style={{ padding: "16px var(--m-side) 6px" }}><div className="nx-t-fn nx-l2" style={{ textTransform: "uppercase" }}>{children}</div>{sub && <div className="nx-t-fn nx-l2">{sub}</div>}</div>;

// ── Find by Label ──
export function ShopLabel() {
  const S = useShop();
  if (!S) return <Page title="Find by Label" large={false}><SkeletonRows n={4} photo={76} /></Page>;
  if (S.noStoreAccess) return <Page title="Find by Label" large={false}><State icon="shop" title="No store assigned" text="Your account isn't assigned to any store yet, so you can't place orders. Contact an admin to get access." /></Page>;
  return <LabelFinder S={S} />;
}

function LabelFinder({ S }) {
  const nav = useNav(), { active } = useScreen(); const front = useRef(active);
  // The old finder's onFound: it closes, and the product opens on the order with its sizes.
  const done = useRef(false);   // once: a second tap (or a tap while the label opens the shoe by itself) must not go back twice
  const found = (p) => { if (done.current) return; done.current = true; if (front.current) nav.pop(); S.resetSheet(); S.setSelected(p); };
  // A label can be answered late. Only this screen may be closed, never whatever is in front by then: if another tab is, this one closes on coming back.
  useEffect(() => { front.current = active; if (active && done.current) nav.pop(); return () => { front.current = false; }; }, [active]);   // eslint-disable-line react-hooks/exhaustive-deps
  const E = useLabelFinderEngine({ products: S.base, onFound: found, onClose: () => { if (front.current) nav.pop(); } });
  const { busy, note, query, setQuery, showAll, setShowAll, allLimit, setAllLimit, finish, offerable, handleCode, handleTokens, searchRows } = E;
  // "Show me everything": every other product the finder may offer, under the rows already shown (the old drawing's own list).
  const shownIds = note ? new Set(note.rows.map((r) => r.product.id)) : null;
  const rest = note && showAll ? (S.base || []).filter(offerable).filter((p) => !shownIds.has(p.id)) : [];

  return (
    <Page title="Find by Label" large={false}>
      <p className="nx-t-sub nx-l2" style={{ margin: "4px var(--m-side) 12px" }}>
        Fold the tongue forward and photograph the printed label <u>inside</u> it, the small one with the style number and sizes. Not the shop barcode sticker, not the box.
      </p>
      <div data-testid="label-reader" style={{ padding: "0 var(--m-side)" }}>
        {mayWrite("labelRead") ? <TongueLabelReader big busy={busy} onCode={handleCode} onTokens={handleTokens} /> : <TypedLabel busy={busy} onCode={handleCode} />}
      </div>
      {busy && !note && <div style={{ marginTop: 12 }}><SkeletonRows n={3} photo={76} /></div>}
      {note && (
        <div data-testid="label-result" style={{ marginTop: 16 }}>
          <div className="nx-note" role="status">
            <Icon name={note.tone === "good" ? "check" : "warning"} size={20} className={note.tone === "good" ? "nx-green" : "nx-yellow"} />
            <div className="nx-t-sub" style={{ flex: 1, minWidth: 0 }}>{note.text}{note.warn && <div style={{ marginTop: 6 }}><Warn text={note.warn} /></div>}</div>
          </div>
          <div role="list">{note.rows.map((r) => <Candidate key={r.product.id} r={r} size={76} disabled={busy} onPick={finish} />)}</div>
          {!showAll && <div style={{ padding: "8px var(--m-side)" }}><Button kind="grey" data-act="show-all" onClick={() => setShowAll(true)}>It's Not One of These, Show Me Everything</Button></div>}
          {showAll && (
            <Heading sub="Narrow it with the name search below.">Everything else, {plural(rest.length, "product")}</Heading>
          )}
          {showAll && <div role="list">{rest.slice(0, allLimit).map((p) => <Candidate key={p.id} r={{ product: p, code: p.styleCodeNormalised || null, reasons: ["everything else in the catalog"] }} size={56} disabled={busy} onPick={finish} />)}</div>}
          {showAll && rest.length > allLimit && <div style={{ padding: "8px var(--m-side)" }}><Button kind="grey" data-act="show-more" onClick={() => setAllLimit((n) => n + 40)}>Show More</Button></div>}
        </div>
      )}
      {/* Name search sits under the label's suggestions, as today: the escape, not the design. */}
      <div style={{ marginTop: 16 }}>
        <div style={{ padding: "0 var(--m-side)" }}><Search value={query} onChange={setQuery} placeholder="Or search by name" data-testid="label-name-search" /></div>
        {searchRows.length > 0 && <div role="list">{searchRows.map((r) => <Candidate key={r.product.id} r={r} size={56} onPick={finish} />)}</div>}
      </div>
      <div style={{ height: 40 }} />
    </Page>
  );
}

/** While the photo reader is switched off it is not mounted at all: no camera, no paid read. The style number can still
 *  be typed, with the reader's own rules and words (TongueLabelReader, applyTyped). */
function TypedLabel({ busy, onCode }) {
  const [typed, setTyped] = useState(""), [bad, setBad] = useState(null);
  const apply = () => {
    if (busy) return;
    const v = typed.trim(); if (!v) return;
    const formatted = formatStyleCodeForDisplay(v);
    if (!formatted) { setBad(`“${v}” doesn't look like a style number — check the label inside the tongue.`); return; }
    setTyped(""); setBad(null);
    onCode(formatted, { source: "manual", labelPhoto: null });
  };
  return (
    <div style={{ display: "grid", gap: 10 }}>
      <Button kind="grey" disabled data-act="label-photo"><Icon name="camera" size={20} />Photograph the Tongue Label</Button>
      <Warn text="Not tested yet. Type the style number instead." />
      <form onSubmit={(e) => { e.preventDefault(); apply(); }} style={{ display: "grid", gap: 10 }}>
        <label className="nx-field"><span>Code</span><input value={typed} onChange={(e) => setTyped(e.target.value)} placeholder="Style number" data-testid="label-typed" autoComplete="off" autoCorrect="off" autoCapitalize="characters" spellCheck={false} enterKeyHint="search" /></label>
        {bad && <Warn text={bad} />}
        <Button disabled={!typed.trim() || busy} onClick={apply} data-act="label-set">Find</Button>
      </form>
    </div>
  );
}

/** One "is it this one?" row: photo, name, the code, and why it is offered. The whole row picks it. */
function Candidate({ r, size, disabled, onPick }) {
  const p = r.product;
  return (
    <div role="listitem" className="nx-item" style={{ "--nx-ph": `${size}px`, minHeight: size + 16 }} data-candidate={p.id}>
      <button type="button" className="nx-item__tap" aria-label={p.name || "Unnamed product"} disabled={disabled} onClick={() => onPick(p)} />
      <ProductPic product={p} size={size} />
      <span className="nx-row__t" style={{ flex: 1, minWidth: 0, display: "grid", gap: 2 }}>
        <span className="nx-clip2">{p.name || "Unnamed product"}</span>
        {r.code && <span className="nx-t-fn nx-l2 nx-num">{formatStyleCodeForDisplay(r.code)}{r.field === "pending" ? " (pending)" : ""}</span>}
        {!!r.reasons?.length && <span className="nx-t-fn nx-amber">{r.reasons.join(" · ")}</span>}
      </span>
      <Icon name="chevron" size={15} className="nx-row__c" />
    </div>
  );
}

// ── Sale Re-tag List ──
/** The shop in the address (#bf-sale-list/<shop>), read as the old app reads it (App.jsx, the #bf-sale-list route). */
const shopOf = (hash) => (hash ? decodeURIComponent(String(hash).split("/")[1] || "") || null : null);

export function SaleRetag({ hash }) {
  const nav = useNav();
  const { data, error, setAt, stores, shown } = useBfSaleStoreListEngine({ api: bfCandidatesApi, store: shopOf(hash), onExit: () => nav.pop() });
  // Today's button words: "Trophy (6 + 2 back)". The shop shown is always named over the title, with its counts.
  const counts = (s) => `${s.items.length}${(s.back || []).length ? ` + ${s.back.length} back` : ""}`;
  const label = (s) => `${s.name} (${counts(s)})`;
  // Two or three shops: segments. More: one row each, with a tick. One tap either way, as today's buttons.
  const pick = stores.length > 1 && stores.length <= 3
    ? <Segmented label="Shop" value={shown?.loc} onChange={setAt} options={stores.map((s) => [s.loc, s.name, counts(s)])} />
    : null;
  return (
    <Page title="Sale Re-tag List" under={pick} context={<span className="nx-context nx-l2" data-testid="retag-shop" style={{ color: "var(--m-l2)" }}>{shown ? label(shown) : "\u00a0"}</span>}>
      <p className="nx-t-fn nx-l2" style={{ margin: "0 var(--m-side) 8px" }}>One sale price for every customer. In-store only.</p>
      {stores.length > 3 && (
        <Group header="Shop">
          {stores.map((s) => <Row key={s.loc} title={label(s)} check={shown?.loc === s.loc} onClick={() => setAt(s.loc)} data-shop={s.loc} />)}
        </Group>
      )}
      {error ? <State icon="warning" title="This List Did Not Load" text={error} />
        : !data ? <SkeletonRows n={6} photo={56} />
        : !stores.length ? <State icon="tag" title="Nothing on Sale" text="Nothing is on sale right now, and no sale ended in the last two days." />
        : (
          <>
            {!shown.items.length && !(shown.back || []).length && <State icon="check" title="Nothing to Re-tag" text={`Nothing on sale at ${shown.name}.`} />}
            {!!shown.items.length && (
              <div role="list" data-testid="retag-list">
                {shown.items.map((it) => (
                  <RetagRow key={it.pid} it={it} sub={`${it.arriving ? `On its way to you (${it.arriving}): tag on arrival` : `${it.qty} here`} · ends ${it.until}`} right={<span className="nx-t-h nx-amber nx-num">{price(it.price)}</span>} />
                ))}
              </div>
            )}
            {(shown.back || []).length > 0 && (
              <>
                <Heading>Back to normal price: change these tags back</Heading>
                <div role="list" data-testid="retag-back">
                  {shown.back.map((it) => (
                    <RetagRow key={it.pid} it={it} sub={`${it.qty} here · sale ended${it.was ? ` (was ${price(it.was)})` : ""}`} right={<span className="nx-t-fn nx-l2">Normal price</span>} />
                  ))}
                </div>
              </>
            )}
          </>
        )}
      <div style={{ height: 24 }} />
    </Page>
  );
}

function RetagRow({ it, sub, right }) {
  return (
    <div role="listitem" className="nx-item" style={{ "--nx-ph": "56px", minHeight: 72 }} data-pid={it.pid}>
      <Photo src={it.photo ? bfCandidatesApi.thumb(it.photo) : null} size={56} />
      <span className="nx-row__t" style={{ flex: 1, minWidth: 0, display: "grid", gap: 2 }}>
        <span className="nx-clip2">{it.name}</span>
        <span className="nx-t-fn nx-l2">{sub}</span>
      </span>
      {right}
    </div>
  );
}
