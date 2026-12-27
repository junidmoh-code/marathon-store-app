// ─── CONCRETE TV BOARD ────────────────────────────────────────────────────────
// The Concrete look of the customer pickup board (Junid's mock-up, 27 Dec 2026):
// three concrete pillars — INCOMING, READY, OUT OF STOCK — with the order
// numbers turning slowly through a lit slot. Drawn for the Concrete division's
// TV (Section 1: Concrete + Pine — the board at ?section=1#tv, and the in-app
// DISPLAY role on a Concrete/Pine account). TvDisplayMockup picks it by division.
//
// It is the SAME board as Marathon's underneath: the orders and which column
// each is in are decided upstream (App.jsx TvWithAutoCollect, buildBoard), and
// the watchdog is the shared one. Only the drawing differs:
//   concretePillars.js  where the pillars stand (the camera of the pictures)
//   concreteReel.js     which number is in which slot, and what comes next
//   concreteDemo.js     made-up orders for ?demo=…
//   public/tv/concrete  the pictures (scripts/tv/concrete-pillars makes them)
//
// Orders scheduled for tomorrow are deliberately not on this board (Junid,
// 27 Dec 2026), nor is any clock, count or connection mark. A lost connection
// is therefore not visible to customers: the last orders stay up and the
// watchdog mends the board, as before. data-status carries it for a technician.
//
// It runs all day on a TV: only transform and opacity ever change, the light is
// part of the pictures, and a window holds at most five numbers however long
// the queue is.
//
// DISPLAY-ONLY: writes nothing. Its only own read is `.info/connected`.
import { useEffect, useMemo, useRef, useState } from "react";
import { serverNowMs } from "../../utils/serverTime";
import { buildBoard } from "./queueBoardRows";
import { boardStatus } from "./boardHealth";
import { useBoardWatchdog } from "./useBoardWatchdog";
import { STAGE_W, STAGE_H, useStageScale, useRtdbConnected } from "./boardShared";
import { DEMO_SCENES, demoScene, demoSpeed } from "./concreteDemo";
import { PILLAR_FONT } from "./concreteFont";
import { advance, emptyReel, reelRows, FADE_MS, TURN_MS, RISE_MS, LIT_LONG, LIT_SHORT, PLAIN } from "./concreteReel";
import {
  PILLARS, LIT_BOX, RECESS_DEPTH, SLAB_DEPTH, backLeft, pillarsStageScale, planeMatrix, pose, slabBox, unitPx,
} from "./concretePillars";

const SEATS = { incoming: LIT_LONG, ready: LIT_SHORT, oos: PLAIN };
const ART = "/tv/concrete/";

// How visible a number is in each slot of its window (0 = the lit slot, where
// the slab covers it; out of sight elsewhere).
const DIM = {
  incoming: { "-1": 0.34, 0: 0.9, 1: 0.9, 2: 0.36 },
  ready: { "-1": 0.62, 0: 0.8, 1: 0.72 },
  oos: { 0: 0.8, 1: 0.8, 2: 0.62 },
};

// The reel's own clock. It moves on when a frame's time is up; a change in the
// orders only interrupts a reel that is at rest. A rebuild of the board that
// changes no order (every 30 s) does not reach it at all.
export function useReel(rows, seats, speed = 1) {
  const key = rows.map((r) => r.id).join("\n");
  const ids = useRef([]);
  ids.current = key ? key.split("\n") : [];
  const [frame, setFrame] = useState(() => advance(emptyReel(), ids.current, seats));
  const now = useRef(frame);
  const step = (timer) => {
    const was = now.current;
    const next = advance(was.state, ids.current, seats, { timer });
    // An order elsewhere in the list came or went and nothing in the window changes:
    // take note of it, and let the number's rest run out as it was.
    if (!timer && was.ms !== null && next.ms !== null && next.state.phase === "rest" && next.state.items === was.state.items) {
      now.current = { state: next.state, ms: was.ms };
      return;
    }
    now.current = next;
    setFrame(next);
  };
  const first = useRef(true);
  useEffect(() => {
    if (first.current) { first.current = false; return; }
    const { phase } = now.current.state;
    if (phase === "rest" || (phase === "idle" && now.current.ms === null)) step(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  useEffect(() => {
    if (frame.ms === null) return undefined;
    const t = setTimeout(() => step(true), frame.ms / speed);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [frame, speed]);
  return frame.state;
}

// The line through an out-of-stock number runs nearly from corner to corner of its block.
const STRIKE = (33 * Math.PI) / 180;

const box = ([l, t, r, b], s) => ({ left: l * s, top: t * s, width: (r - l) * s, height: (b - t) * s });

// A picture the shop's line dropped is asked for again, later each time (5 s … 5 min):
// the page stays up all day and nothing else would notice the hole.
function Picture({ name, at, scale, className, on = true }) {
  const [tries, setTries] = useState(0);
  const again = useRef(null);
  useEffect(() => () => clearTimeout(again.current), []);
  const onError = () => {
    clearTimeout(again.current);
    again.current = setTimeout(() => setTries((n) => n + 1), Math.min(300_000, 5000 * 2 ** Math.min(tries, 6)));
  };
  return (
    <img className={className} alt="" aria-hidden="true" draggable="false" style={{ ...box(at, scale), opacity: on ? 1 : 0 }} onError={onError}
         src={`${ART}${name}-${scale * (typeof window === "undefined" ? 1 : window.devicePixelRatio || 1) > 1.05 ? "4k" : "hd"}.webp${tries ? `?again=${tries}` : ""}`} />
  );
}

function Pillar({ pillar: p, column, scale, speed }) {
  const rows = useMemo(() => reelRows(column), [column]);
  const reel = useReel(rows, SEATS[p.id], speed);
  // A number that is fading out may already be off the list: remember its text.
  const names = useRef(new Map());
  for (const r of rows) names.current.set(r.id, r.number);
  const shown = new Set(reel.items.map((it) => it.id));
  for (const id of names.current.keys()) if (!shown.has(id) && !rows.some((r) => r.id === id)) names.current.delete(id);

  const k = unitPx(p, scale);
  const u1 = p.win[1];
  const lit = rows.length > 0;
  // Two planes: the back of the window, a little to the right of its opening, with the
  // dim numbers, and the slab standing in front, with the lit ones. The light stands
  // still: every number passes on both planes at once, spot on spot (see pose), and
  // the slab shows its lit side only within its own edges.
  const { min, max } = SEATS[p.id];
  const wall0 = useMemo(() => backLeft(p), [p]);
  const wide = (u1 - 0.002 - wall0) * k, high = p.pitch * k;
  const vTop = p.centre + p.pitch / 2;
  const onWall = planeMatrix(p, wall0, vTop, RECESS_DEPTH, scale);
  const put = (at, u0, v0) => `translate3d(${((at.u - u0) * k - (at.scale * wide) / 2).toFixed(2)}px,${((v0 - at.v) * k - (at.scale * high) / 2).toFixed(2)}px,0) scale(${at.scale.toFixed(4)})`;
  // A new order comes from below the floor: nothing of it shows before it is clear of it.
  const late = (slot) => (0.31 + (0.36 * (slot + 1)) / (max + 1)).toFixed(2);
  const items = reel.items.map((it) => {
    const text = names.current.get(it.id) || "";
    return { it, text, at: pose(p, it.slot, text) };
  });
  const number = (text, size, className) => <span className={`cb-num ${className}`} style={{ fontSize: size * k }}>{text}</span>;
  return (
    <section className={`cb-pillar cb-${p.id}`} aria-label={p.title} data-testid={`cb-${p.id}`} data-phase={reel.phase} data-lit={String(lit)}
             style={reel.rise ? { "--cb-turn": `${RISE_MS / speed}ms` } : undefined}>
      <Picture className="cb-light" name={`pillars-${p.id}`} at={LIT_BOX[p.id]} scale={scale} on={lit} />
      <div data-testid={`cb-${p.id}-window`}>
        {!p.slab && lit && [1, 2].filter((slot) => !reel.items.some((it) => it.slot === slot)).map((slot) => ( // a block without a number is still a block
          <div className="cb-joint" key={`joint${slot}`} style={{ width: wide, height: high, transform: `${onWall} translate3d(0,${(slot * high).toFixed(2)}px,0)` }}>
            <i className="cb-seam" style={{ left: 0, width: wide }} />
          </div>
        ))}
        {items.map(({ it, text, at }) => (
          <div className={`cb-item ${it.below ? "cb-below" : ""} ${!it.on ? "cb-off" : it.gone || it.slot < min ? "cb-leave" : reel.rise && reel.phase === "turn" ? "cb-rise" : it.slot === max ? "cb-enter" : ""}`}
               key={it.k} data-slot={it.slot} data-id={it.id}
               style={{ width: wide, height: high, transform: `${onWall} ${put(at.dim, wall0, vTop)}`, opacity: it.on && !it.gone ? DIM[p.id][it.slot] ?? 0 : 0,
                        "--cb-late": late(it.slot) }}>
            <i className="cb-seam" style={{ left: (p.slab ? 0.1 * wide : 0) - p.shift * k, width: p.slab ? 0.88 * wide : wide, opacity: it.slot > 0 ? 1 : 0 }} />
            {number(text, at.size, "cb-dim")}
            {!p.slab && <i className="cb-strike" style={{ width: (0.92 * high) / Math.sin(STRIKE), transform: `translate(-50%,-50%) rotate(${-STRIKE}rad)` }} />}
          </div>
        ))}
      </div>
      {p.slab && (
        <>
          <Picture className="cb-light" name={`slab-${p.id}`} at={slabBox(p)} scale={scale} on={lit} />
          <div className="cb-slab" data-testid={`cb-${p.id}-lit`}
               style={{ transform: planeMatrix(p, p.su[0], p.slab[1], SLAB_DEPTH, scale), width: (p.su[1] - p.su[0]) * k, height: (p.slab[1] - p.slab[0]) * k }}>
            {items.map(({ it, text, at }) => (
              <div className={`cb-item ${it.on ? "" : "cb-off"}`} key={it.k} data-slot={it.slot}
                   style={{ width: wide, height: high, transform: put(at.lit, p.su[0], p.slab[1]), opacity: it.on ? 1 : 0 }}>
                {number(text, at.litSize, "cb-lit")}
              </div>
            ))}
          </div>
        </>
      )}
    </section>
  );
}

function useDemoBoard(scene, speed) {
  const [at, setAt] = useState(0);
  useEffect(() => {
    if (!scene) return undefined;
    const timers = DEMO_SCENES[scene].slice(1).map(([ms], i) => setTimeout(() => setAt(i + 1), ms / speed));
    return () => timers.forEach(clearTimeout);
  }, [scene, speed]);
  return scene ? DEMO_SCENES[scene][at][1] : null;
}

export default function ConcreteBoard({ orders, onExit, feed = null }) {
  const scale = useStageScale(false, pillarsStageScale);

  const [nowMs, setNowMs] = useState(() => serverNowMs());
  useEffect(() => {
    const t = setInterval(() => setNowMs(serverNowMs()), 30_000);
    return () => clearInterval(t);
  }, []);
  const [demo] = useState(() => demoScene());
  const [speed] = useState(() => (demo ? demoSpeed() : 1));
  const demoBoard = useDemoBoard(demo, speed);
  const live = useMemo(() => (demo ? null : buildBoard(orders || [], nowMs)), [demo, orders, nowMs]);
  const board = demoBoard || live;

  const connected = useRtdbConnected();
  const status = feed && !demo
    ? boardStatus({ connected, feedError: !!feed.error, lastOkAt: feed.lastOkAt ?? null })
    : null;
  useBoardWatchdog({
    healthy: status === null || status === "live",
    neverAnswered: !!feed && (feed.lastOkAt ?? null) == null,
    enabled: !!feed && !demo,
  });

  // The parent may hand over a new function at any render; the listeners below must not restart for that.
  const exit = useRef(onExit);
  exit.current = onExit;
  const canExit = !!onExit;
  const exitTv = () => {
    if (!exit.current) return;
    try { if (document.fullscreenElement) document.exitFullscreen?.(); } catch { /* ignore */ }
    exit.current();
  };
  useEffect(() => {
    if (!canExit) return undefined;
    const onKey = (e) => { if (e.key === "Escape") exitTv(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [canExit]);
  const [exitVisible, setExitVisible] = useState(false);
  useEffect(() => {
    if (!canExit) return undefined;
    let timer;
    const onMove = () => {
      setExitVisible(true);
      clearTimeout(timer);
      timer = setTimeout(() => setExitVisible(false), 2500);
    };
    window.addEventListener("mousemove", onMove);
    return () => { clearTimeout(timer); window.removeEventListener("mousemove", onMove); };
  }, [canExit]);

  return (
    <>
      <style>{CONCRETE_CSS}</style>
      <div className="cb-viewport" data-division="concrete" data-status={status || undefined} data-demo={demo || undefined}
           style={{ "--cb-turn": `${TURN_MS / speed}ms`, "--cb-fade": `${FADE_MS / speed}ms` }}>
        <main className="cb-stage" style={{ width: STAGE_W * scale, height: STAGE_H * scale, marginLeft: (-STAGE_W * scale) / 2, marginTop: (-STAGE_H * scale) / 2 }}>
          <Picture className="cb-scene" name="pillars-dark" at={[0, 0, STAGE_W, STAGE_H]} scale={scale} />
          <h1 className="cb-title" style={{ top: 67 * scale, fontSize: 45 * scale }}>CONCRETE</h1>
          {PILLARS.map((p) => <Pillar key={p.id} pillar={p} column={board[p.id]} scale={scale} speed={speed} />)}
        </main>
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

const CONCRETE_CSS = `
@font-face { font-family: "Concrete Pillars"; font-weight: 700; font-display: block; src: url(${PILLAR_FONT}) format("woff2"); }
.cb-viewport { position: fixed; inset: 0; overflow: hidden; background: #0c0a09; color: #e9dfd5;
  font-family: "Concrete Pillars", "Helvetica Neue", Arial, sans-serif; font-weight: 700; -webkit-font-smoothing: antialiased; }
.cb-stage { position: absolute; left: 50%; top: 50%; overflow: hidden; }
.cb-scene, .cb-light { position: absolute; display: block; max-width: none; pointer-events: none; user-select: none; }
.cb-light { transition: opacity 1.4s ease; }
.cb-title { position: absolute; z-index: 1; left: 0; right: 0; margin: 0; text-align: center; font: inherit; line-height: 1;
  letter-spacing: 1.06em; text-indent: 1.06em; color: #ded3ca; white-space: nowrap; }
.cb-slab { position: absolute; left: 0; top: 0; transform-origin: 0 0; overflow: hidden; }
/* The turn: slow to start, long to settle — stone, not paper. A number leaving
   the window is gone before it reaches the top edge; one coming in shows only
   once it is clear of the floor. */
.cb-joint { position: absolute; left: 0; top: 0; transform-origin: 0 0; animation: cb-in var(--cb-fade) ease; }
.cb-item { position: absolute; left: 0; top: 0; box-sizing: border-box; transform-origin: 0 0; display: flex; align-items: center; justify-content: center;
  will-change: transform, opacity; animation: cb-in var(--cb-fade) ease;
  transition: transform var(--cb-turn) cubic-bezier(.6,.02,.18,1), opacity var(--cb-turn) ease; }
/* It started below the floor, out of sight: the fade-in every other number gets would show it there. */
.cb-below { animation: none; }
.cb-leave { transition: transform var(--cb-turn) cubic-bezier(.6,.02,.18,1), opacity calc(var(--cb-turn) * .4) ease; }
.cb-enter { transition: transform var(--cb-turn) cubic-bezier(.6,.02,.18,1), opacity calc(var(--cb-turn) * .5) ease calc(var(--cb-turn) * .45); }
.cb-rise { transition: transform var(--cb-turn) cubic-bezier(.6,.02,.18,1), opacity calc(var(--cb-turn) * .25) ease calc(var(--cb-turn) * var(--cb-late)); }
.cb-off { transition: opacity var(--cb-fade) ease; }
@keyframes cb-in { from { opacity: 0; } }
.cb-num { position: relative; line-height: 1; white-space: nowrap; font-kerning: normal; }

/* Unlit numbers: set into the block — dark along the upper edge, a little light on the lower one. */
.cb-dim { color: #82705f; text-shadow: 0 -.012em .012em rgba(0,0,0,.75), 0 .014em .01em rgba(255,226,196,.20), 0 .03em .09em rgba(0,0,0,.55); }
.cb-incoming .cb-dim { color: #a37c5a; }
.cb-ready .cb-dim { color: #857566; }
.cb-oos .cb-dim { color: #77695d; }
/* The joint between two blocks: a dark gap, and the light on the edge of the lower one. */
.cb-seam { position: absolute; top: -3px; height: 7px; transition: opacity var(--cb-turn) ease; background: linear-gradient(180deg, rgba(0,0,0,0), rgba(0,0,0,.88) 16%, rgba(0,0,0,.88) 58%, rgba(255,226,198,.34) 62%, rgba(255,226,198,.10) 80%, rgba(255,226,198,0)); }
.cb-strike { position: absolute; left: 50%; top: 50%; height: 2px;
  background: linear-gradient(90deg, rgba(222,198,174,0), rgba(240,216,192,.62) 22%, rgba(245,224,202,.92) 60%, rgba(222,198,174,0)); box-shadow: 0 1.5px 1px rgba(0,0,0,.4); }
.cb-incoming .cb-lit { color: #fad6a0; text-shadow: 0 .022em .018em rgba(48,26,8,.85), 0 .05em .10em rgba(30,15,4,.55), 0 0 .28em rgba(255,176,84,.28); }
.cb-ready .cb-lit { color: #2a2420; text-shadow: 0 .014em .008em rgba(255,250,242,.75), 0 -.010em .012em rgba(0,0,0,.65); }

.cb-exit { position: fixed; right: 14px; top: 14px; width: 40px; height: 40px; border-radius: 50%;
  display: flex; align-items: center; justify-content: center; cursor: pointer; z-index: 300;
  transition: opacity .3s; -webkit-tap-highlight-color: transparent;
  background: rgba(0,0,0,0.45); border: 1px solid rgba(255,255,255,0.35); padding: 0;
  color: #fff; font: 300 20px/1 "Helvetica Neue", Arial, sans-serif; }

/* No movement asked for: the numbers still change places, so everyone's turn in
   the light comes; they just appear there instead of rising. */
@media (prefers-reduced-motion: reduce) {
  .cb-item, .cb-leave, .cb-enter, .cb-rise { transition: opacity var(--cb-fade) ease; }
}
`;
