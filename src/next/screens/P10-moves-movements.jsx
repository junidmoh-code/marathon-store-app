// ─── MOVEMENT HISTORY (stock.movements, C130) ────────────────────────────────
// Today: src/components/stock/MovementHistory.jsx, read only. Its engine (MovementHistory.engine.jsx) holds the
// search, the chosen product, the ledger read (useMovements) and the names of who did each (useUserNames).
// Only the way a line is worded is drawn here.
import React, { useState } from "react";
import { labelFor } from "../../components/stock/locations";
import { SizeTag } from "../../components/SizeTag";
import { Group, Page, Row, Search, SkeletonRows, State } from "../kit";
import { useMovementsEngine } from "../hosts/P10-moves.jsx";
import { ProductPic, useGrow } from "./shared";

const IN = new Set(["received", "opening", "transfer_in", "return"]), OUT = new Set(["sold", "transfer_out"]);
const WORD = { received: "Received", opening: "Opening", transfer_in: "Transfer In", transfer_out: "Transfer Out", return: "Return", sold: "Sold", adjustment: "Adjustment" };
const when = (ts) => { if (!ts) return ""; try { return new Date(ts).toLocaleString("en-ZA", { dateStyle: "short", timeStyle: "short" }); } catch { return ts; } };

function Movement({ m, product, registry, actor }) {
  const adj = m.type === "adjustment";
  const sign = adj ? (m.to ? "+" : "−") : IN.has(m.type) ? "+" : OUT.has(m.type) ? "−" : "";
  const tone = adj ? "" : IN.has(m.type) ? "nx-green" : OUT.has(m.type) ? "nx-red" : "";
  const L = (l) => labelFor(l, registry);
  const route = m.from && m.to ? `${L(m.from)} → ${L(m.to)}` : m.to ? `→ ${L(m.to)}` : m.from ? `${L(m.from)} →` : "";
  const oldNew = m.before && m.after && Object.keys(m.after).length ? Object.keys(m.after).map((l) => `${L(l)} ${m.before?.[l] ?? "?"}→${m.after[l]}`).join(" · ") : "";
  return (
    <div className="nx-item" style={{ "--nx-ph": "0px", minHeight: 60 }} data-movement={m.id}>
      <span className="nx-row__t" style={{ flex: 1, minWidth: 0 }}>
        <span><b className={tone}>{WORD[m.type] || m.type}</b> <span className="nx-l2">size <SizeTag size={m.size} item={product} /></span></span>
        {route && <span className="nx-t-fn nx-l2">{route}</span>}
        {oldNew && <span className="nx-t-fn nx-l2 nx-num">{oldNew}</span>}
        {m.reason && <span className="nx-t-fn nx-amber">“{m.reason}”</span>}
        <span className="nx-t-c1 nx-l3">{when(m.ts)} · by {actor}</span>
      </span>
      <b className={`nx-num nx-t-h ${tone}`}>{sign}{m.qty}</b>
    </div>
  );
}

export function MovementsScreen() {
  const E = useMovementsEngine();
  const list = E?.product ? E.movements : [];
  const [n, end] = useGrow(list.length, E?.productId);
  // The field keeps its own text so the caret never waits for the engine; the engine gets every change.
  const [text, setText] = useState("");
  const type = (v) => { setText(v); E?.setQ(v); };
  const search = <Search value={text} onChange={type} placeholder="Search product or barcode" />;
  if (!E) return <Page title="Movement History" under={search}><SkeletonRows n={6} photo={44} /></Page>;
  const p = E.product, q = E.q.trim();
  return (
    <Page title="Movement History" under={search}>
      {!p && (q === "" ? <State icon="clock" title="Search for a Product" text="Its movement history shows here." />
        : !E.matches.length ? <State icon="search" title="No Results" text={`No products match “${q}”.`} />
          : <Group inset={72}>{E.matches.map((m) => (
            <button key={m.id} type="button" className="nx-row nx-row--2" data-act="history" onClick={() => { E.setProductId(m.id); type(""); }}>
              <ProductPic product={m} size={44} />
              <span className="nx-row__t"><span className="nx-clip2">{m.name}</span>{m.category && <span className="nx-t-fn nx-l2">{m.category}</span>}</span>
              <span className="nx-t-fn nx-amber">History</span>
            </button>))}</Group>)}
      {p && <>
        <Group inset={72}>
          <div className="nx-row nx-row--2">
            <ProductPic product={p} size={44} />
            <span className="nx-row__t"><span className="nx-clip">{p.name}</span><span className="nx-t-fn nx-l2">{E.movements.length} movement{E.movements.length === 1 ? "" : "s"}</span></span>
            <button type="button" className="nx-cap nx-cap--tint" data-act="change" onClick={() => E.setProductId("")}>Change</button>
          </div>
        </Group>
        {!list.length ? <State icon="clock" title="No Movements" text="None recorded for this product yet." />
          : <>{list.slice(0, n).map((m) => <Movement key={m.id} m={m} product={p} registry={E.registry} actor={E.actorOf(m)} />)}{end}</>}
      </>}
    </Page>
  );
}
