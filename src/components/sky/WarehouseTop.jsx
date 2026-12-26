// ─── WAREHOUSE, PHONE — THE TOP BAND (Junid, 6 Nov; revised the same day) ────
//
// The header is the SHELL's (App.jsx → SkyShellHeader: grid, wordmark, the
// WAREHOUSE pill whose chevron opens the view switcher, account). This band
// draws no header of its own and no "Switch View · Viewing as · Incoming"
// strip — the pill does Switch View, and the Incoming count is the Incoming
// chip's below. What stays: the hub pill + Switch Hub, the live line, and the
// tabs as glass tiles.
//
// Presentation only. onSwitchHub is the old "Switch Hub" (forget the hub, pick
// again), onTab the old tab strip's setMainTab; the tabs list is tabDefs,
// unchanged — this draws it, it does not decide it.

import { tabGrid } from "../../utils/tabGrid";

const I = {
  // Marathon (Hub 3 → Hub 1 / Hub 2): a send arrow. Concrete: a shoe box going out.
  marathon: <svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round"><path d="M22 2 11 13" /><path d="M22 2 15 22l-4-9-9-4z" /></svg>,
  concrete: <svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round"><path d="M21 8l-9-5-9 5v8l9 5 9-5z" /><path d="M3 8l9 5 9-5M12 13v8" /></svg>,
  grid: <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="1.9"><rect x="3.5" y="3.5" width="7" height="7" rx="2" /><rect x="13.5" y="3.5" width="7" height="7" rx="2" /><rect x="3.5" y="13.5" width="7" height="7" rx="2" /><rect x="13.5" y="13.5" width="7" height="7" rx="2" /></svg>,
  house: <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round"><path d="M3 10.5 12 4l9 6.5V20H3z" /><path d="M7.5 20v-7.5h9V20M7.5 15.5h9" /></svg>,
  swap: <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><polyline points="17 1 21 5 17 9" /><path d="M3 11V9a4 4 0 0 1 4-4h14" /><polyline points="7 23 3 19 7 15" /><path d="M21 13v2a4 4 0 0 1-4 4H3" /></svg>,
  chev: <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round"><path d="M6 9l6 6 6-6" /></svg>,
  right: <svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round"><path d="M9 6l6 6-6 6" /></svg>,
  queue: <svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinejoin="round"><path d="M12 2.8 20.5 7.4v9.2L12 21.2 3.5 16.6V7.4z" /><path d="M3.5 7.4 12 12l8.5-4.6M12 12v9.2" /></svg>,
  refills: <svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><polyline points="20 3.5 20 9 14.5 9" /><path d="M19.4 14.5A8 8 0 1 1 17.7 6.4L20 9" /></svg>,
  layby: <svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinejoin="round"><path d="M12 3 21 7.5 12 12 3 7.5z" /><path d="M3 12l9 4.5 9-4.5M3 16.5 12 21l9-4.5" /></svg>,
  clothing: <svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round"><path d="M16 4l-4 4-4-4M3 7l5-3h8l5 3M3 7v13a1 1 0 001 1h16a1 1 0 001-1V7M3 7l4 4M21 7l-4 4" /></svg>,
};

export default function WarehouseTop({ hubLabel, tabs = [], tab, onTab, onSwitchHub }) {
  // Hub 3's five tabs go on two rows, as in today's app (utils/tabGrid.js).
  const { cols, spans } = tabGrid(tabs.length);
  return (
    <div className="wht">
      {/* The hub name and Switch Hub were two buttons for one action: one pill now, both words in it. */}
      <div className="wht-row">
        <button type="button" className="id-chip wht-hub" onClick={onSwitchHub} aria-label={`${hubLabel} — switch hub`}>
          <span>{hubLabel}</span>{I.swap}
        </button>
        <span className="wht-live"><i aria-hidden="true" />Update order status in real time.</span>
      </div>

      <div className="wht-tiles" role="tablist" data-testid="warehouse-tab-row" style={{ gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))` }}>
        {tabs.map(([key, label, badge], i) => (
          <button key={key} type="button" role="tab" aria-selected={tab === key} className="wht-tile" data-testid={`wh-tab-${key}`} style={spans[i] > 1 ? { gridColumn: `span ${spans[i]}` } : undefined} onClick={() => onTab(key)}>
            <span className="wht-top">{I[key] || I.queue}{badge != null && badge > 0 && <span className="wht-badge">{badge}</span>}</span>
            <span className="wht-tlab">{label}</span>
          </button>
        ))}
      </div>
    </div>
  );
}

// THE IDENTITY (Junid, 24 Dec 2026): soft tiles with the count beside the icon,
// chips, cards on the room itself (the day is a quiet heading, not a box round
// the cards), a big light number, and pills as wide as their words.
const W = 'html[data-sky="on"] #root .wh-sky';
export const WAREHOUSE_SKY_CSS = `
.wh-sky{background:transparent!important;color:var(--sky-ink);padding-left:var(--sky-sal);padding-right:var(--sky-sar)}
.wht{padding:2px 0 4px}
.wht-row{display:flex;align-items:center;gap:12px;padding:0 var(--id-edge)}
.wht-hub svg{width:16px;height:16px}
.wht-live{flex:1 1 auto;min-width:0;display:flex;align-items:center;gap:8px;font:400 13px/1.25 var(--sky-font);color:var(--sky-ink-deep)}
.wht-live i{flex:0 0 auto;width:7px;height:7px;border-radius:50%;background:#33d17a}
.wht-tiles{display:grid;gap:8px;padding:0 var(--id-edge);margin-top:12px}
html[data-sky="on"] #root .wht-tile{display:flex;flex-direction:column;justify-content:space-between;align-items:stretch;gap:10px;min-height:84px;padding:12px 11px;border-radius:22px;cursor:pointer;text-align:left;
  background:var(--id-card);border:1px solid var(--id-line);box-shadow:none;color:var(--sky-ink-deep);font:500 13px/1.18 var(--sky-font)}
.wht-top{display:flex;align-items:center;justify-content:space-between;min-height:24px}
.wht-tile svg{width:21px;height:21px;color:currentColor}
html[data-sky="on"] #root .wht-tile[aria-selected="true"]{background:var(--sky-fill);border-color:transparent;color:var(--sky-on-fill)}
.wht-badge{font:300 21px/1 var(--sky-font);font-variant-numeric:tabular-nums}
${W} .wh-chips{display:flex;gap:6px!important;padding:14px 18px 12px!important;overflow-x:auto;scrollbar-width:none}
${W} .wh-chips--in{padding-left:0!important;padding-right:0!important}
${W} .wh-chip{flex:0 0 auto;height:var(--id-ctl);padding:0 11px!important;gap:5px!important;border-radius:999px!important;font:500 14px/1 var(--sky-font)!important;color:var(--sky-ink-deep)!important;background:var(--id-ctl-bg)!important;border:1px solid var(--id-line)!important;box-shadow:none}
${W} .wh-chip > span{width:auto!important;height:auto!important;background:none!important;color:inherit!important;opacity:.78;font:400 13px/1 var(--sky-font)!important}
${W} .wh-chip[data-on]{background:var(--sky-fill)!important;color:var(--sky-on-fill)!important;border-color:transparent!important}
.wh-qtabs{padding:14px var(--id-edge) 10px}
/* A day: a heading over its cards. */
${W} [data-day-section]{background:none!important;border:0!important;border-radius:0!important;box-shadow:none!important;overflow:visible!important}
${W} [data-day-head]{padding:8px 2px 10px!important;min-height:44px}
${W} [data-day-head] > div:first-child > div:first-child{font:500 18px/1.2 var(--sky-font)!important;color:var(--sky-ink-deep)!important}
${W} [data-day-head] > div:first-child > div:nth-child(2){background:none!important;border:0!important;padding:0!important;color:var(--id-quiet)!important;font:400 15px/1 var(--sky-font)!important}
${W} [data-day-head] svg{stroke:var(--sky-ink-deep)!important}
${W} [data-day-head] + div{border-top:0!important;padding:0 0 12px!important;gap:12px!important}
/* Cards. */
${W} :is([data-order-card],.wh-card){background:var(--id-card)!important;border:1px solid var(--row-line)!important;border-radius:var(--id-r-card)!important;box-shadow:none!important;-webkit-backdrop-filter:none!important;backdrop-filter:none!important}
/* The card a notification named: ringed for a few seconds (useFocusOrder). */
${W} [data-order-card][style*="0px 0px 0px 3px"]{outline:3px solid var(--sky-fill);outline-offset:2px}
${W} .wh-card{padding:15px!important}
${W} [data-order-card]:not([data-cr-card]) > div:first-child{display:none}
${W} [data-order-card]:not([data-cr-card]) > div:nth-child(2) > div:first-child{background:transparent!important;box-shadow:none!important;border:0!important}
${W} [data-order-card]:not([data-cr-card]) > div:nth-child(2) > div:nth-child(2) > div:not(:first-child),
${W} [data-order-card]:not([data-cr-card]) > div:nth-child(2) > div:nth-child(2) > div:first-child > div:first-child,
${W} [data-order-card]:not([data-cr-card]) > div:nth-child(2) > div:nth-child(2) > div:first-child > div:last-child{color:var(--sky-ink-deep)!important}
${W} [data-order-card]:not([data-cr-card]) > div:nth-child(2) svg{color:var(--sky-ink-deep)}
/* Actions: the two decisions side by side, the swap under them. */
.wh-sky .wh-actgrid{display:flex!important;flex-wrap:wrap;gap:8px!important}
${W} .wh-actgrid > button{flex:0 1 auto;min-height:44px;padding:0 17px!important;gap:7px!important;white-space:nowrap;border-radius:999px!important;font:500 14px/1 var(--sky-font)!important;
  color:var(--sky-ink-deep)!important;background:var(--id-ctl-bg)!important;border:1px solid var(--id-line)!important;box-shadow:none!important}
${W} .wh-actgrid > button *{color:inherit!important}
${W} .wh-actgrid > button.wh-act--sent{background:var(--sky-fill)!important;border-color:transparent!important;color:var(--sky-on-fill)!important}
${W} .wh-actgrid > button.wh-act--oos svg{color:var(--sky-bad)!important}
${W} .wh-actgrid > button:disabled{opacity:.5!important}
/* Quiet words that were loud tags. */
${W} .wh-tag{background:none!important;border:0!important;padding:0!important;font:400 13px/1.2 var(--sky-font)!important;color:var(--id-quiet)!important}
${W} .wh-tag[data-bad]{color:var(--sky-bad)!important}
${W} .wh-inv{font:300 31px/1.1 var(--sky-font)!important;color:var(--sky-ink-deep)!important;letter-spacing:-.01em!important}
${W} .wh-alert{margin:12px var(--id-edge) 4px!important;padding:13px 15px!important;border-radius:22px!important;background:var(--id-card)!important;border:1px solid var(--sky-bad-rim)!important}
${W} .wh-alert div{font-weight:400!important}
${W} .wh-alert b,${W} .wh-alert svg{font-weight:500;color:var(--sky-bad)!important;stroke:var(--sky-bad)}
@media (min-width:768px){.wht-tiles,.wht-row,.wh-sky .wh-chips{padding-left:22px!important;padding-right:22px!important}}
`;
