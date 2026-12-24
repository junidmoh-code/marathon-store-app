// ─── CONCRETE TV BOARD ────────────────────────────────────────────────────────
// The Concrete look of the customer pickup board (Junid's mockup, 29 Nov 2026),
// drawn for the Concrete division's TV (Section 1: Concrete + Pine — the board
// at ?section=1#tv, and the in-app DISPLAY role on a Concrete/Pine account).
// TvDisplayMockup picks it by division; it is the SAME board as Marathon's —
// same orders (decided upstream in App.jsx TvWithAutoCollect), same four
// columns, same paging, same watchdog — in a different skin:
//
//   top-left    the metallic C (public/tv/concrete/logo-c.png)
//   top-centre  the letter-spaced CONCRETE wordmark with a soft glow — real
//               SVG paths traced from the mockup (./concreteWordmark.js)
//   top-right   a live 24 h clock, the date below ("SUN 29 NOV 2026"), SAST
//   middle      dark frosted-glass columns — only while there are orders; an
//               empty queue is the clean mockup: background, header, bar
//   bottom      a thin rounded glass bar: small wordmark left, the REAL
//               connection status right (.info/connected): green "System
//               connected." / red "Reconnecting…"
//
// The background is the Concrete division's own photo list (Display Workshop
// → TV Ad → TV background → Concrete), else the clean plate cut from the
// mockup (scripts/tv/concrete-tv-assets.py). No Marathon specials, promo tape
// or Marathon ad overlay are drawn here: Concrete is its own brand.
//
// DISPLAY-ONLY: writes nothing. Its only own read is `.info/connected` plus
// the division's small background-metadata node.
import { useEffect, useMemo, useState } from "react";
import { serverNowMs } from "../../utils/serverTime";
import { buildBoard, clockText, shortDateText, pageRows } from "./queueBoardRows";
import { DEMO_BOARD, isDemoMode } from "./queueBoardDemo";
import { boardStatus } from "./boardHealth";
import { useBoardWatchdog } from "./useBoardWatchdog";
import { STAGE_W, STAGE_H, useStageScale, useRtdbConnected, useBoardBackground, BoardBackground } from "./boardShared";
import { CONCRETE_WORDMARK } from "./concreteWordmark";

export const CONCRETE_PLATE_URL = "/tv/concrete/plate-3840.jpg";
export const CONCRETE_LOGO_URL = "/tv/concrete/logo-c.png";
const PAGE_MS = 8000;
const FONT = "'Outfit', 'Helvetica Neue', Arial, sans-serif";

const COLORS = {
  green: "#5BE37D",
  red:   "#FF5A4F",
  amber: "#F2B33D",
  white: "#F4F4F5",
  steel: "#A9B1BC",
};

// The same four columns as the Marathon board, in the same order.
export const CONCRETE_COLUMNS = [
  { id: "incoming", title: "INCOMING ORDERS",        accent: COLORS.white },
  { id: "ready",    title: "READY FOR PICKUP",       accent: COLORS.green },
  { id: "oos",      title: "OUT OF STOCK",           accent: COLORS.amber },
  { id: "tomorrow", title: "SCHEDULED FOR TOMORROW", accent: COLORS.steel },
];

// The status line. Green only when the socket is connected AND the orders read
// is not being refused (a green dot over a dead feed is what 28 Nov taught us);
// anything else is "Reconnecting…" in red — the board is trying again.
export function concreteStatusFace({ connected, status = null }) {
  const ok = status ? (connected === true && status !== "refused" && status !== "offline") : connected === true;
  return ok
    ? { ok: true, color: COLORS.green, label: "System connected." }
    : { ok: false, color: COLORS.red, label: "Reconnecting…" };
}

// Order numbers are read from across the shop on a 65" 4K TV: a 3-digit order
// is drawn 112 stage px tall (≈ 6 cm cap height on the panel); a layby number
// ("L-366") steps down so it still fits its column.
export function concreteNumberSize(n) {
  const len = String(n).length;
  if (len <= 3) return 112;
  if (len <= 5) return 88;
  if (len === 6) return 76;
  return 64;
}

// Concrete's content reaches 56 px from the stage's sides (the bar), so the
// stage is never scaled past what keeps that on screen; on a 16:9 TV this is
// exactly full-screen.
export function concreteStageScale(vw, vh) {
  const cover = Math.max(vw / STAGE_W, vh / STAGE_H);
  return Math.min(cover, vw / (2 * 912), vh / STAGE_H);
}

export function Wordmark({ className, title = "CONCRETE" }) {
  const w = CONCRETE_WORDMARK;
  return (
    <svg className={className} viewBox={`0 0 ${w.width} ${w.height}`} role="img" aria-label={title}
         preserveAspectRatio="xMidYMid meet">
      {w.dim && <path d={w.dim} fill="#fff" fillOpacity={w.dimOpacity} />}
      <path d={w.bright} fill="#fff" fillRule="evenodd" />
    </svg>
  );
}

function ConcreteClock() {
  const [nowMs, setNowMs] = useState(() => serverNowMs());
  useEffect(() => {
    const t = setInterval(() => setNowMs(serverNowMs()), 1000);
    return () => clearInterval(t);
  }, []);
  return (
    <div className="cb-clock">
      <div className="cb-clock-time" data-testid="cb-clock-time">{clockText(nowMs)}</div>
      <div className="cb-clock-date" data-testid="cb-clock-date">{shortDateText(nowMs)}</div>
    </div>
  );
}

function Column({ column, data, pageTick }) {
  const { page, pages, rows } = pageRows(data, pageTick);
  return (
    <section className="cb-col" aria-label={column.title} style={{ "--cb-accent": column.accent }}>
      <header className="cb-col-head">
        <span className="cb-col-dot" />
        <span className="cb-col-title">{column.title}</span>
        <span className="cb-col-count">{data.total}</span>
      </header>
      <div className="cb-rows">
        {rows.map((row, i) => (
          <div className="cb-row" key={row.key} style={{ animationDelay: `${i * 60}ms` }}>
            <span className="cb-num" style={{ fontSize: concreteNumberSize(row.number) }}>{row.number}</span>
            <span className="cb-meta">{row.meta}</span>
          </div>
        ))}
      </div>
      {pages > 1 && (
        <div className="cb-pages" aria-hidden="true">
          {Array.from({ length: pages }, (_, i) => <span key={i} className={i === page ? "cb-page cb-page-on" : "cb-page"} />)}
        </div>
      )}
    </section>
  );
}

export default function ConcreteBoard({ orders, onExit, feed = null }) {
  const scale = useStageScale(false, concreteStageScale);
  const backgroundUrl = useBoardBackground("concrete", CONCRETE_PLATE_URL);

  const [nowMs, setNowMs] = useState(() => serverNowMs());
  useEffect(() => {
    const t = setInterval(() => setNowMs(serverNowMs()), 30_000);
    return () => clearInterval(t);
  }, []);
  const [demo] = useState(() => isDemoMode());
  const [pageTick, setPageTick] = useState(0);
  useEffect(() => {
    const t = setInterval(() => setPageTick((n) => n + 1), PAGE_MS);
    return () => clearInterval(t);
  }, []);
  const board = useMemo(() => (demo ? DEMO_BOARD : buildBoard(orders || [], nowMs)), [demo, orders, nowMs]);
  const anyOrders = CONCRETE_COLUMNS.some((c) => (board[c.id]?.total || 0) > 0);

  const connected = useRtdbConnected();
  const status = feed && !demo
    ? boardStatus({ connected, feedError: !!feed.error, lastOkAt: feed.lastOkAt ?? null })
    : null;
  useBoardWatchdog({
    healthy: status === null || status === "live",
    neverAnswered: !!feed && (feed.lastOkAt ?? null) == null,
    enabled: !!feed && !demo,
  });
  const face = concreteStatusFace({ connected, status });

  const exitTv = () => {
    if (!onExit) return;
    try { if (document.fullscreenElement) document.exitFullscreen?.(); } catch { /* ignore */ }
    onExit();
  };
  useEffect(() => {
    if (!onExit) return undefined;
    const onKey = (e) => { if (e.key === "Escape") exitTv(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [onExit]);
  const [exitVisible, setExitVisible] = useState(false);
  useEffect(() => {
    if (!onExit) return undefined;
    let timer;
    const onMove = () => {
      setExitVisible(true);
      clearTimeout(timer);
      timer = setTimeout(() => setExitVisible(false), 2500);
    };
    window.addEventListener("mousemove", onMove);
    return () => { clearTimeout(timer); window.removeEventListener("mousemove", onMove); };
  }, [onExit]);

  return (
    <>
      <link rel="preconnect" href="https://fonts.googleapis.com" />
      <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="" />
      <link href="https://fonts.googleapis.com/css2?family=Outfit:wght@300;400;500;600&display=swap" rel="stylesheet" />
      <style>{CONCRETE_CSS}</style>
      <div className="cb-viewport" data-division="concrete">
        <div className="cb-stage" style={{ transform: `translate(-50%, -50%) scale(${scale})` }}>
          <BoardBackground url={backgroundUrl} prefix="cb" />

          <img className="cb-logo" src={CONCRETE_LOGO_URL} alt="" aria-hidden="true" />
          <h1 className="cb-title"><Wordmark className="cb-wordmark" /></h1>
          <ConcreteClock />

          {anyOrders && (
            <main className="cb-cols" data-testid="cb-columns">
              {CONCRETE_COLUMNS.map((c) => <Column key={c.id} column={c} data={board[c.id]} pageTick={pageTick} />)}
            </main>
          )}

          <footer className="cb-bar">
            <Wordmark className="cb-bar-wordmark" />
            {demo && <span className="cb-demo">DEMO</span>}
            <span className="cb-conn" data-testid="cb-status" data-ok={String(face.ok)} role="status" aria-live="polite">
              <span className="cb-conn-dot" style={{ background: face.color, boxShadow: `0 0 12px ${face.color}99` }} />
              {face.label}
            </span>
          </footer>
        </div>
        {onExit && (
          <button type="button" onClick={exitTv} aria-label="Exit TV display" title="Exit TV display (Esc)"
                  className="cb-exit" style={{ opacity: exitVisible ? 0.95 : 0 }}>
            <span>✕</span>
          </button>
        )}
      </div>
    </>
  );
}

// Stage px from the mockup (1760×894): × 1080/894 ≈ 1.208 vertically; the
// header and bar keep the mockup's margins from the screen edges (the plate is
// the mockup's centred 16:9 window).
const CONCRETE_CSS = `
.cb-viewport { position: fixed; inset: 0; overflow: hidden; background: #000; color: ${COLORS.white};
  font-family: ${FONT}; -webkit-font-smoothing: antialiased; }
.cb-stage { position: absolute; left: 50%; top: 50%; width: ${STAGE_W}px; height: ${STAGE_H}px; transform-origin: 50% 50%; }
.cb-bg { position: absolute; inset: 0; overflow: hidden; background: #000; }
.cb-bg-photo { position: absolute; inset: 0; background-size: cover; background-position: center; background-repeat: no-repeat; }
.cb-bg-in { animation: cb-bg-in 1.5s ease both; }
@keyframes cb-bg-in { from { opacity: 0; } to { opacity: 1; } }
/* Only a whisper of shade at the top and bottom, so the header and the bar
   stay legible on a bright photo; the plate itself is already dark there. */
.cb-bg-dim { position: absolute; inset: 0;
  background: linear-gradient(180deg, rgba(0,0,0,0.32) 0%, rgba(0,0,0,0) 20%, rgba(0,0,0,0) 82%, rgba(0,0,0,0.28) 100%); }

.cb-logo { position: absolute; left: 72px; top: 30px; height: 160px; width: auto; pointer-events: none; }
.cb-title { position: absolute; left: 976px; top: 39px; width: 963px; height: 106px; margin: 0; transform: translateX(-50%); }
.cb-wordmark { display: block; width: 100%; height: 100%;
  filter: drop-shadow(0 0 2px rgba(255,255,255,0.85)) drop-shadow(0 0 10px rgba(255,255,255,0.45)) drop-shadow(0 0 26px rgba(255,255,255,0.18)); }

.cb-clock { position: absolute; right: 64px; top: 66px; text-align: right; }
.cb-clock-time { font-weight: 500; font-size: 78px; line-height: 1; letter-spacing: 0.5px;
  font-variant-numeric: tabular-nums; color: #fff; text-shadow: 0 2px 14px rgba(0,0,0,0.45); }
.cb-clock-date { margin-top: 12px; font-weight: 400; font-size: 26px; letter-spacing: 0.6px; color: rgba(255,255,255,0.92);
  text-shadow: 0 1px 8px rgba(0,0,0,0.5); }

/* ── Glass columns, in the band between the header and the bar ─────────── */
.cb-cols { position: absolute; left: 56px; right: 56px; top: 222px; height: 724px;
  display: grid; grid-template-columns: repeat(4, 1fr); gap: 24px; }
.cb-col { position: relative; min-width: 0; border-radius: 22px; padding: 26px 28px 0;
  background: rgba(0,0,0,0.42);
  -webkit-backdrop-filter: blur(30px) saturate(115%); backdrop-filter: blur(30px) saturate(115%);
  border: 1px solid rgba(255,255,255,0.16);
  box-shadow: 0 30px 60px rgba(0,0,0,0.45), inset 0 1px 0 rgba(255,255,255,0.08);
  overflow: hidden; }
@supports not ((backdrop-filter: blur(1px)) or (-webkit-backdrop-filter: blur(1px))) {
  .cb-col { background: rgba(8,8,9,0.82); }
}
.cb-col-head { display: flex; align-items: center; gap: 14px; height: 60px;
  border-bottom: 1px solid rgba(255,255,255,0.14); padding-bottom: 14px; }
.cb-col-dot { width: 12px; height: 12px; border-radius: 50%; flex-shrink: 0; background: var(--cb-accent);
  box-shadow: 0 0 12px var(--cb-accent); }
.cb-col-title { flex: 1; min-width: 0; font-weight: 500; font-size: 17.5px; letter-spacing: 2.2px; white-space: nowrap;
  overflow: hidden; text-overflow: clip; color: rgba(255,255,255,0.92); }
.cb-col-count { font-weight: 300; font-size: 48px; line-height: 1; font-variant-numeric: tabular-nums; color: #fff; }
.cb-rows { position: relative; }
.cb-row { height: 116px; display: flex; align-items: center; gap: 12px; border-bottom: 1px solid rgba(255,255,255,0.08);
  animation: cb-row-in 0.5s cubic-bezier(.2,.7,.2,1) both; }
@keyframes cb-row-in { from { opacity: 0; transform: translateY(12px); } to { opacity: 1; transform: none; } }
.cb-num { flex: 1; min-width: 0; font-weight: 600; line-height: 1; letter-spacing: -1px; color: #fff; white-space: nowrap;
  overflow: hidden; text-overflow: clip; font-variant-numeric: tabular-nums; text-shadow: 0 2px 16px rgba(0,0,0,0.5); }
.cb-meta { flex-shrink: 0; width: 104px; text-align: right; font-weight: 400; font-size: 22px; color: rgba(255,255,255,0.68);
  white-space: nowrap; font-variant-numeric: tabular-nums; }
.cb-pages { position: absolute; left: 0; right: 0; bottom: 18px; display: flex; justify-content: center; gap: 10px; }
.cb-page { width: 9px; height: 9px; border-radius: 50%; background: rgba(255,255,255,0.22); transition: background .4s; }
.cb-page-on { background: var(--cb-accent); box-shadow: 0 0 8px var(--cb-accent); }

/* ── The bar ──────────────────────────────────────────────────────────── */
.cb-bar { position: absolute; left: 56px; right: 56px; top: 972px; height: 71px; box-sizing: border-box;
  display: flex; align-items: center; gap: 22px; padding: 0 30px 0 34px; border-radius: 18px;
  border: 1.5px solid rgba(255,255,255,0.62);
  background: linear-gradient(180deg, rgba(255,255,255,0.05), rgba(255,255,255,0.015));
  -webkit-backdrop-filter: blur(8px); backdrop-filter: blur(8px);
  box-shadow: 0 0 0 1px rgba(0,0,0,0.55), 0 18px 40px rgba(0,0,0,0.35), inset 0 1px 0 rgba(255,255,255,0.10); }
.cb-bar-wordmark { height: 35px; width: 317px; flex-shrink: 0; margin-left: -18px; }
.cb-conn { margin-left: auto; display: flex; align-items: center; gap: 14px; font-weight: 500; font-size: 24px;
  color: rgba(255,255,255,0.95); white-space: nowrap; }
.cb-conn-dot { width: 22px; height: 22px; border-radius: 50%; flex-shrink: 0; }
.cb-demo { font-size: 13px; font-weight: 600; letter-spacing: 3px; color: ${COLORS.amber};
  border: 1px solid ${COLORS.amber}88; border-radius: 4px; padding: 3px 8px 3px 11px; }

.cb-exit { position: fixed; right: 14px; top: 14px; width: 40px; height: 40px; border-radius: 50%;
  display: flex; align-items: center; justify-content: center; cursor: pointer; z-index: 300;
  transition: opacity .3s; -webkit-tap-highlight-color: transparent;
  background: rgba(0,0,0,0.45); border: 1px solid rgba(255,255,255,0.35); padding: 0;
  color: #fff; font-size: 20px; line-height: 1; font-weight: 300; }

@media (prefers-reduced-motion: reduce) {
  .cb-row, .cb-bg-in { animation: none; }
}
`;
