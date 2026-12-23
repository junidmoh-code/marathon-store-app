// A real table for numbers: size grids, totals (S145-REDESIGN). The first column and the header stay; it scrolls sideways
// inside itself only. For up to about 200 rows; longer lists of things are a LongList.
import React, { useLayoutEffect, useMemo, useRef } from "react";
import "./parts.css";
import { cx } from "../kit";

const textOf = (c, r) => { const v = c.text ? c.text(r) : r[c.key]; return v == null || v === "" ? "–" : typeof v === "number" ? v.toLocaleString("en-US").replace(/,/g, "\u2009") : String(v); };
/** columns: [{ key, label, text(row), tone(row) → "red" | "amber" | "green" | "faint", width }], the first names the row. rows; rowKey(row);
 *  total: a last row in bold; onRow(row): the whole row can be tapped. first: width of the first column. */
export function Table({ columns, rows, rowKey = (r) => r.id, onRow, total, label, first = "8.5rem" }) {
  const head = useRef(null), body = useRef(null), box = useRef(null);
  const [grid, wide] = useMemo(() => {
    const all = total ? [...rows, total] : rows; const w = columns.slice(1).map((c) => c.width || `${Math.max(2.75, 1.25 + Math.max(String(c.label ?? "").length * 0.52, ...all.map((r) => textOf(c, r).length * 0.62))).toFixed(2)}rem`);
    return [[`minmax(${first}, 1.4fr)`, ...w.map((x) => `minmax(${x}, 1fr)`)].join(" "), `max(100%, calc(${[first, ...w].join(" + ")}))`];
  }, [columns, rows, total, first]);
  const sync = () => { const x = body.current.scrollLeft; head.current.scrollLeft = x; box.current.toggleAttribute("data-moved", x > 1); };
  useLayoutEffect(sync);
  const st = { gridTemplateColumns: grid, width: wide };
  const line = (r, k, bold) => {
    const go = onRow && !bold ? () => onRow(r) : undefined;
    return (
      <div key={k} role="row" className="nx-tb__r" data-total={bold ? "" : undefined} style={st} tabIndex={go ? 0 : undefined} data-tap={go ? "" : undefined} onClick={go} onKeyDown={go && ((e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); go(); } })}>
        {columns.map((c, i) => { const t = textOf(c, r), tone = c.tone?.(r) || (i && t === "–" ? "faint" : null); return <span key={c.key} role={i ? "cell" : "rowheader"} className={cx(i ? "nx-tb__n" : "nx-tb__f", tone && (tone === "faint" ? "nx-l3" : `nx-${tone}`))}>{i ? t : <span className="nx-clip2">{t}</span>}</span>; })}
      </div>
    );
  };
  return (
    <div className="nx-tb" role="table" aria-label={label} ref={box}>
      <div className="nx-tb__h" role="rowgroup"><div ref={head} className="nx-tb__hs"><div role="row" className="nx-tb__r nx-t-fn" style={st}>{columns.map((c, i) => <span key={c.key} role="columnheader" className={i ? "nx-tb__n" : "nx-tb__f"}>{c.label}</span>)}</div></div></div>
      <div className="nx-tb__b" ref={body} role="rowgroup" onScroll={sync}>{rows.map((r) => line(r, rowKey(r)))}{total && line(total, "total", true)}</div>
    </div>
  );
}
