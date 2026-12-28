// TvWithAutoCollect and everything only it uses, fetched when it is opened (utils/lazyScreen.jsx). Moved out of App.jsx by scripts/split/split-app.mjs.
import { useState, useEffect, useRef, useMemo } from "react";
import { httpsCallable } from "../utils/callable.js";
import { functions } from "../firebase";
import { serverNowMs } from "../utils/serverTime";
import { setTvBoardMounted } from "../update/updateChecker";
import TvDisplayMockup from "../components/TvDisplayMockup";
import { createVoiceKeeper, isKioskLaunch, readVoiceArmed, shouldShowVoiceHint, voiceWanted } from "../components/tv/tvVoiceKeeper";
import { useSpecials } from "../components/TvSpecialsRail";
import { useSkyOff } from "../components/sky/Sky.jsx";
import { useNetwork } from "../utils/useNetwork";
import { tvBoardOrders, tvDivisionForSection } from "../utils/tvBoardOrders";
import { feedAnswered, REFUSED_SHOW_MS } from "../components/tv/boardHealth";
import { useLaybyPulls } from "../components/layby/useLayby";
import { pullOnTvBoard, PULL_STATUS, DISPOSITION, dispositionOf } from "../components/layby/contract";
import { holdHub2Ready } from "./shared.jsx";
import { STATUS, FONT } from "./base.jsx";

export const TV_EXPIRY_MS                  = 8 * 60 * 1000;
export const TV_EXPIRY_CHECK_MS            = 10 * 1000;

// ─── TV DISPLAY-TIDY WRAPPER ──────────────────────────────────────────────────
// Side-effects layer around <TvDisplayMockup>. This is now DISPLAY-ONLY — it
// never writes order state to RTDB. Collection is confirmed solely by a real POS
// sale (marathon-pos-app sell-by-order-number), so an order stays live in /orders
// until it's actually sold. Watches the live orders list purely to tidy the board:
// • IN-STOCK READY → display-hidden after TV_EXPIRY_MS = 8 min (NO DB write; the
//   order stays READY/live so a still-browsing customer can pay later). This used
//   to auto-flip READY→COLLECTED, which retired orders mid-visit and broke the POS
//   lookup — removed.
// • OUT-OF-STOCK → display-hidden after TV_EXPIRY_MS (stays OOS as kept demand).
// • COMING_TOMORROW → display-hidden after TV_TOMORROW_HIDE_MS = 15 min.
// All three are display-only; Ref-Sets dedupe across multiple TV screens and prune
// entries on order removal. Manual warehouse "Collected" (changeStatus) is separate
// and unchanged — a deliberate human action still collects + logs restock.
const TV_TOMORROW_HIDE_MS = 15 * 60 * 1000;

// TV display form of a layby invoice number: strip the padding zeros so the board
// shows "L-45" instead of "L-00045" (the padded form is too wide for the number
// slot). Falls back to the raw value for any non-standard / migrated invoice shape.
function laybyTvNumber(invoiceNo) {
  const s = String(invoiceNo || "").trim();
  const m = s.match(/^([A-Za-z]+)[-\s]?0*(\d+)$/);
  return m ? `${m[1].toUpperCase()}-${m[2]}` : s;
}

// ─── PICKUP-BOARD VOICE (preloaded OpenAI clips, network-free playback) ────────
// The board speaks "Order number <digits>, <phrase>" when an order NEWLY becomes
// ready / out-of-stock / tomorrow. The store network is always slow, so we DO NOT
// fetch audio at announcement time (a live callable + clip download stalls and the
// order never gets read). Instead the TV preloads a tiny FIXED vocabulary of
// OpenAI-generated clips ONCE at startup — "Order number", the ten digit words,
// and the three phrase clips — decodes them into a single Web Audio context, and
// then assembles every announcement LOCALLY (gapless, works even if the network
// later drops). The old robotic browser speechSynthesis engine and the per-clip
// callable playback are gone; the voice is a single hardcoded OpenAI voice.
// The browser's autoplay unlock is kept alive by tvVoiceKeeper (no tap on a
// TV launched from deploy/tv; any incidental touch re-arms it elsewhere).
const TV_VOICE_VOICE        = "nova"; // hardcoded OpenAI TTS voice for the board
const ANNOUNCE_REPEATS      = 2;      // say each announcement this many times
const ANNOUNCE_WORD_GAP_S   = 0.05;   // silence between words inside one announcement
const ANNOUNCE_REPEAT_GAP_S = 0.45;   // silence between repeats / back-to-back orders
const ANNOUNCE_MAX_AGE_MS   = 5 * 60 * 1000; // only read out a transition this recent — a late vocab load must not recite long-since-ready orders (margin also tolerates modest warehouse↔TV clock skew)
// Fixed vocabulary: token → the exact text each preloaded clip says. Digit-by-digit
// number reading keeps the whole set to ~15 tiny clips (vs a clip per 1–999 number).
// The pickupVoice callable's `vocab` mode generates + caches exactly these.
const VOICE_VOCAB = {
  order_number: "Order number",
  d0: "zero", d1: "one", d2: "two",   d3: "three", d4: "four",
  d5: "five", d6: "six", d7: "seven", d8: "eight", d9: "nine",
  ready:    "ready for collection",
  oos:      "out of stock",
  tomorrow: "scheduled for tomorrow",
  enabled:  "Pickup announcements on",
};

export function TvWithAutoCollect({ orders: ordersRaw, onExit, section = null }) {
  // ── IS THE ORDERS READ LIVE? (28 Nov 2026) ──────────────────────────────────
  // Read off the list itself (its error / settled / answered flags — no extra
  // listener): the status line and the watchdog in TvDisplayMockup act on it.
  const [boardFeedOkAt, setBoardFeedOkAt] = useState(null);
  const feedOk = feedAnswered(ordersRaw);
  const feedErr = !!ordersRaw?.error;
  // The status is the CURRENT read's: a new scope's read that has not answered
  // yet (useOrders hands an unsettled list after a shop switch) is "Waiting
  // for orders", never "live" on the strength of the previous shop's answer
  // (CodeRabbit, #1027). Stamped on the first good answer of each read — not
  // on every order update.
  useEffect(() => {
    if (feedOk) setBoardFeedOkAt((at) => at ?? Date.now());
    else if (!feedErr) setBoardFeedOkAt(null);
  }, [feedOk, feedErr]);
  // A refusal shows red only once it has lasted REFUSED_SHOW_MS: the first
  // retry (3 s) usually mends a passing cancel.
  const [refusedShown, setRefusedShown] = useState(false);
  useEffect(() => {
    if (!feedErr) { setRefusedShown(false); return undefined; }
    const t = setTimeout(() => setRefusedShown(true), REFUSED_SHOW_MS);
    return () => clearTimeout(t);
  }, [feedErr]);
  const boardFeed = useMemo(() => ({ error: feedErr && refusedShown, lastOkAt: boardFeedOkAt }), [feedErr, refusedShown, boardFeedOkAt]);
  // The customer board keeps its own world (background manager #724): the sky
  // room and the global glass layer step aside while it is up.
  useSkyOff();
  // The customer pickup board shows REAL customer orders only. "Shop Refill"
  // rows are internal clothing-refill (CR) requests that live in the SAME
  // /orders node — the warehouse Order Queue already excludes them (see the
  // hubOrders filter), but the TV historically merged everything, so fulfilled
  // refills leaked onto the customer board as stuck "Incoming" (their base
  // status stays "incoming"; the CR flow resolves via clothingRefillStatus).
  // Drop them here so they never reach the board, the announcer, or the timers.
  // Steady clock so the Hub 2 dispatch hold reveals on time (a held order flips
  // INCOMING → READY purely with the passage of time, not a data change).
  const [revealClock, setRevealClock] = useState(() => serverNowMs());
  useEffect(() => {
    const id = setInterval(() => setRevealClock(serverNowMs()), 10 * 1000);
    return () => clearInterval(id);
  }, []);
  // Each board shows its own division's orders only (Junid, 9 Nov 2026), and
  // no website order at all (Junid, 30 Nov 2026) — utils/tvBoardOrders.js.
  // Everything downstream (columns, timers, the pickup voice) reads `orders`,
  // so a website order is neither shown nor spoken.
  const { registry: boardNetwork } = useNetwork();
  const orders = useMemo(
    () => tvBoardOrders(ordersRaw, boardNetwork, section)
      .map(o => holdHub2Ready(o, revealClock)),      // hold Hub 2 "Ready" until its reveal instant
    [ordersRaw, revealClock, boardNetwork, section]
  );
  // Dedupe markers are keyed by a composite of order.id + createdAt rather
  // than id alone. order.id is daily-scoped (it's the orderNumber, which
  // resets each day — see project memory project_order_number_daily_reset),
  // so without the createdAt suffix yesterday's "001" marker would silently
  // carry over to today's brand-new "001" and either auto-collect it the
  // instant it appears or hide it forever from COMING_TOMORROW.
  const orderKey = (o) => `${o.id}:${o.createdAt || ""}`;
  const hiddenReadyRef    = useRef(new Set());  // READY rows hidden from the TV after 8 min (display-only — NO collect)
  const hiddenOosRef      = useRef(new Set());  // OOS hidden from the TV (display-only)
  const hiddenTomorrowRef = useRef(new Set());
  const [tick, setTick]   = useState(0);

  // ── VOICE PICKUP ANNOUNCEMENTS (preloaded OpenAI clips) ──────────────────────
  // Speak "Order number <digits>, <phrase>" when an order NEWLY becomes ready /
  // out-of-stock / tomorrow. The fixed vocabulary (VOICE_VOCAB) is fetched + decoded
  // ONCE at mount into a single Web Audio context, then every announcement is
  // assembled from those buffers and scheduled LOCALLY — no per-order network, so it
  // survives the store's slow link. TV device ONLY. Orders already terminal at load
  // are SEEDED (never read out). The audio unlock is owned by tvVoiceKeeper: it
  // starts audio on load with no gesture where the browser allows it (the kiosk
  // launcher's autoplay flag), re-arms on any touch/focus, and only reports
  // "blocked" when the browser really refused — the one case a hint is shown.
  const kiosk = useMemo(() => isKioskLaunch(typeof window === "undefined" ? "" : window.location.search), []);
  // Armed on an earlier load (localStorage): this screen tries to speak even
  // before audio is confirmed running — each announcement resumes it itself.
  const armedBefore = useMemo(() => { try { return readVoiceArmed(window.localStorage); } catch { return false; } }, []);
  const [voiceState, setVoiceState] = useState("starting");
  const voiceUnlocked = voiceWanted({ kiosk, state: voiceState, armedBefore }); // kiosk speaks on the first event, gesture or not
  const keeperRef    = useRef(null);
  const [hintGone, setHintGone] = useState(false); // the corner hint dismisses itself; comes back when audio is blocked again or an announcement is dropped
  const liveSrcRef   = useRef(new Set()); // every scheduled clip not yet ended, so a stuck queue can be cancelled whole
  const [vocabReady, setVocabReady] = useState(false); // true once the clip vocabulary is decoded — STATE (not just the ref) so a late load re-fires the announce effect and catches orders that went ready during the load window
  const announcedRef = useRef(null); // Set of announced order keys; null until seeded with the load-time backlog
  const audioCtxRef  = useRef(null); // shared AudioContext (created on mount for decode; resumed on the unlock tap)
  const bufsRef      = useRef(null); // Map token → decoded AudioBuffer; null until the vocabulary finishes loading
  const chainEndRef  = useRef(0);    // AudioContext time cursor so queued clips schedule back-to-back, never overlap
  const MAX_QUEUE_AHEAD_S = 25;      // never schedule more than this far past now — a batch of ready orders must not become a minutes-long recital (there is no mute)

  // Preload the vocabulary once: pull each clip's URL from the pickupVoice callable
  // (`vocab` mode generates + caches them server-side), fetch the bytes, and decode
  // into AudioBuffers. Retries a few times because startup may hit the slow network —
  // unlike a live announcement, startup has time to wait. No user gesture needed to
  // decode; only playback later requires the unlock tap.
  useEffect(() => {
    let cancelled = false;
    let retryTimer = null;
    const Ctx = window.AudioContext || window.webkitAudioContext;
    if (!Ctx) return;                                  // no Web Audio → board runs silent (no crash)
    const ctx = audioCtxRef.current || (audioCtxRef.current = new Ctx());
    const TOKENS = Object.keys(VOICE_VOCAB);
    const decoded = new Map();                         // persists ACROSS retries — a flaky link only re-fetches the clips still missing, never the whole set again
    const load = async (attempt = 0) => {
      try {
        const res = await httpsCallable(functions, "pickupVoice")({ vocab: true, voice: TV_VOICE_VOICE });
        const urls = res?.data?.urls || {};
        await Promise.all(TOKENS.map(async (tok) => {
          if (decoded.has(tok)) return;                // already have this clip from a prior attempt
          const url = urls[tok];
          if (!url) return;
          const r = await fetch(url);
          if (!r.ok) throw new Error(`clip ${tok} http ${r.status}`); // don't hand an error body to decodeAudioData
          const ab = await r.arrayBuffer();
          const buf = await ctx.decodeAudioData(ab.slice(0));
          if (buf) decoded.set(tok, buf);              // legacy callback-style decode returns undefined — skip, don't store a dud
        }));
        if (cancelled) return;
        // Require the FULL vocabulary — a partial set would drop digits mid-number.
        if (decoded.size === TOKENS.length) {
          bufsRef.current = decoded;
          setVocabReady(true);                         // re-fires the announce effect → orders that went ready mid-load still get read
          return;
        }
        throw new Error(`vocab incomplete (${decoded.size}/${TOKENS.length})`);
      } catch (e) {
        if (cancelled) return;
        // Never give up permanently (the point is surviving a flaky link), but widen
        // the interval sharply once it's clearly a persistent failure (corrupt clip,
        // unsupported decoder) so a doomed load can't hammer the callable forever.
        const delay = attempt < 20 ? Math.min(120000, 4000 * (attempt + 1)) : 20 * 60000;
        retryTimer = setTimeout(() => load(attempt + 1), delay);
      }
    };
    load();
    return () => {
      cancelled = true;
      if (retryTimer) clearTimeout(retryTimer);
      // Close the context on unmount so scheduled clips stop (no ghost audio over the
      // admin UI after exit) and we don't leak toward Chrome's ~6-context ceiling.
      // close() REJECTS if already closed — swallow it (an unhandled rejection trips
      // the app's fatal error banner).
      try { const p = audioCtxRef.current?.close?.(); if (p && p.catch) p.catch(() => {}); } catch { /* ignore */ }
      audioCtxRef.current = null;
    };
  }, []);

  // Keep the audio unlock alive for the page's whole life (declared AFTER the
  // vocab effect so the context exists when the keeper first pokes it).
  useEffect(() => {
    const keeper = createVoiceKeeper({
      getCtx: () => audioCtxRef.current,
      storage: (() => { try { return window.localStorage; } catch { return null; } })(),
      win: window, doc: document,
      onChange: (st) => { setVoiceState(st); if (st === "blocked") setHintGone(false); },
      onDrop: () => setHintGone(false),
    });
    keeperRef.current = keeper;
    keeper.start();
    return () => { keeper.stop(); keeperRef.current = null; };
  }, []);

  // Tell the update checker a TV board is on screen — also when it is mounted
  // in-app for the DISPLAY role, where there is no #tv hash — so nothing
  // reloads it while the store is open (updateChecker.isTvScreen).
  useEffect(() => {
    setTvBoardMounted(true);
    return () => setTvBoardMounted(false);
  }, []);

  // The hint is small and goes away by itself; any touch re-arms regardless.
  const showHint = shouldShowVoiceHint({ kiosk, state: voiceState }) && !hintGone;
  useEffect(() => {
    if (!showHint) return undefined;
    const t = setTimeout(() => setHintGone(true), 60 * 1000);
    return () => clearTimeout(t);
  }, [showHint]);

  // Schedule a list of vocabulary tokens to play gaplessly, one after another, after
  // anything already queued (chainEndRef). Silently no-ops until the buffers are
  // loaded and voice is wanted, so a call before either is harmless. Waits for the
  // context to be running (resume + one retry), and if the audio clock has not
  // moved 3 s after scheduling, cancels the stuck queue and retries once.
  const playTokens = (tokens, label = tokens.join(" "), isRetry = false, gapBefore = 0) => {
    const keeper = keeperRef.current;
    if (!audioCtxRef.current || !bufsRef.current || !voiceUnlocked || !keeper) return;
    keeper.whenRunning(() => {
      const ctx = audioCtxRef.current, bufs = bufsRef.current;
      if (!ctx || !bufs) return;
      const sources = [];
      // The gap is applied HERE, when the clips are actually scheduled — not
      // up front, where a wait for audio to resume would stack the gaps.
      let t = Math.max(ctx.currentTime + 0.02, Math.max(chainEndRef.current, ctx.currentTime) + gapBefore);
      for (const tok of tokens) {
        const buf = bufs.get(tok);
        if (!buf) continue;
        try {
          const src = ctx.createBufferSource();
          src.buffer = buf;
          src.connect(ctx.destination);
          src.start(t);
          sources.push(src);
          liveSrcRef.current.add(src);
          src.onended = () => liveSrcRef.current.delete(src);
        } catch (e) {
          console.warn(`TV voice: could not schedule "${tok}" for "${label}":`, e?.message || e);
          continue;
        }
        t += buf.duration + ANNOUNCE_WORD_GAP_S;
      }
      chainEndRef.current = t;
      keeper.guardStart({
        // The WHOLE queue on the frozen clock, not just this announcement — or
        // the earlier ones would play over the retry once the clock moves.
        sources: [...liveSrcRef.current], label,
        onCancel: () => { liveSrcRef.current.clear(); chainEndRef.current = 0; },
        retry: isRetry ? null : () => playTokens(tokens, label, true, gapBefore),
      });
    }, label);
  };

  const enableVoice = () => {
    // The corner hint was tapped. The capture-phase listener in tvVoiceKeeper
    // has already resumed the context inside this same gesture; this confirms
    // out loud that it worked (the only time the board says "Pickup
    // announcements on" — the silent re-arm on any other touch says nothing).
    setHintGone(true);
    keeperRef.current?.poke("hint tap");
    const ctx = audioCtxRef.current, bufs = bufsRef.current;
    if (ctx && bufs?.get("enabled")) {
      try {
        const src = ctx.createBufferSource();
        src.buffer = bufs.get("enabled");
        src.connect(ctx.destination);
        src.start(ctx.currentTime + 0.05);
        chainEndRef.current = ctx.currentTime + 0.05 + bufs.get("enabled").duration;
      } catch { /* ignore */ }
    }
  };

  // Status → phrase-clip token. Keyed by orderKey:status so each TRANSITION is
  // announced once (e.g. Out-of-stock → Ready later gets both). The board's other
  // column (Incoming) is intentionally not announced.
  const ANNOUNCE_PHRASE = {
    [STATUS.READY]:           "ready",
    [STATUS.OUT_OF_STOCK]:    "oos",
    [STATUS.COMING_TOMORROW]: "tomorrow",
  };
  const announceKey = (o) => `${orderKey(o)}:${o.status}`;

  // Detect newly-announceable status transitions → announce once each.
  useEffect(() => {
    if (announcedRef.current === null) {
      if (!orders || orders.length === 0) return;                          // wait for the first populated load
      announcedRef.current = new Set(orders.filter(o => ANNOUNCE_PHRASE[o.status]).map(announceKey)); // seed backlog, don't read out
      return;
    }
    const seen = announcedRef.current;
    const liveKeys = new Set((orders || []).map(orderKey));
    for (const k of seen) if (!liveKeys.has(k.slice(0, k.lastIndexOf(":")))) seen.delete(k); // prune vanished orders
    for (const o of (orders || [])) {
      const phraseTok = ANNOUNCE_PHRASE[o.status];
      if (!phraseTok) continue;
      // A website order is on the board but is NEVER spoken: no customer is
      // waiting at the counter for it (Junid, 2026-10-21).
      if (o.channel === "online") continue;
      const k = announceKey(o);
      if (seen.has(k)) continue;
      // Unlocked but the vocabulary hasn't loaded yet → do NOT mark seen; leave the
      // order so this effect re-fires when vocabReady flips and reads it then. Without
      // this, an order that goes ready during the (slow-network) load window is marked
      // done and silently lost forever — the exact failure this feature exists to fix.
      if (voiceUnlocked && !vocabReady) continue;
      seen.add(k);                                                          // mark announced even when locked so unlocking later won't dump a backlog
      if (!voiceUnlocked) continue;
      // Freshness guard: only announce a RECENT transition. After a long vocab-load
      // outage (retry-forever) the catch-up would otherwise recite orders that went
      // ready many minutes ago — already collected or hidden from the board. Marked
      // seen above, so a stale one is skipped for good, not re-evaluated.
      // Key the timestamp to the status being ANNOUNCED — updateStatus stamps only the
      // new status and never clears the old ones, so a fixed readyAt||oosAt||… chain
      // would read a stale earlier stamp on a corrective 2nd transition (Ready→OOS)
      // and wrongly drop it. Only these 3 statuses reach here (ANNOUNCE_PHRASE gate).
      const ts = (o.status === STATUS.READY ? o.readyAt
                : o.status === STATUS.OUT_OF_STOCK ? o.outOfStockAt
                : o.comingTomorrowAt) || o.updatedAt;
      if (!ts || serverNowMs() - new Date(ts).getTime() > ANNOUNCE_MAX_AGE_MS) continue;
      const ctx = audioCtxRef.current;
      // Backlog cap: if clips are already queued far past now (a batch of orders just
      // went ready), skip rather than pile on — there's no mute, so an unbounded queue
      // would become a multi-minute recital. Skipped orders are already on-screen.
      if (ctx && chainEndRef.current - ctx.currentTime > MAX_QUEUE_AHEAD_S) continue;
      // Read the order number digit-by-digit from the preloaded clips (leading zeros
      // dropped, but a bare "0" kept). Customer order ids are numeric; a non-numeric
      // id (shouldn't reach here — laybys aren't announced) is skipped, not misread.
      const num = String(o.id ?? "").replace(/^0+(?=\d)/, "");
      const digits = num.split("").filter(c => /[0-9]/.test(c)).map(d => "d" + d);
      if (!digits.length) continue;
      const seq = ["order_number", ...digits, phraseTok];
      for (let i = 0; i < ANNOUNCE_REPEATS; i++) {                          // repeat so it's not missed
        playTokens(seq, `Order ${num}`, false, ANNOUNCE_REPEAT_GAP_S);
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [orders, voiceUnlocked, vocabReady]);
  // Layby collections tracked on the customer board exactly like orders: when the
  // cashier sends a pull request the invoice number appears in INCOMING; once the
  // warehouse marks it Sent it moves to READY and hides on the SAME 8-min timer as
  // orders. Only "collect" pulls (return_to_stock are internal cancellations).
  const laybyPulls = useLaybyPulls();
  const laybyOrders = useMemo(() => (laybyPulls || [])
    .filter(p => p && p.invoiceNo && dispositionOf(p) !== DISPOSITION.RETURN_TO_STOCK && pullOnTvBoard(p, section))
    .map(p => {
      const st = p.status || PULL_STATUS.PENDING;
      const num = laybyTvNumber(p.invoiceNo);
      if (st === PULL_STATUS.PENDING) {
        return { id: num, status: STATUS.INCOMING, isLayby: true,
                 createdAt: p.requestedAt || p.createdAt || p.updatedAt || "" };
      }
      if (st === PULL_STATUS.SENT) {
        return { id: num, status: STATUS.READY, isLayby: true,
                 readyAt: p.sentAt, updatedAt: p.sentAt, createdAt: p.sentAt || p.requestedAt || "" };
      }
      return null; // rejected / returnedToStock → not shown on the board
    })
    .filter(Boolean), [laybyPulls, section]);
  const allOrders = useMemo(() => [...(orders || []), ...laybyOrders], [orders, laybyOrders]);

  // Live specials for the advertising band (fail-open inside the hook: an
  // unreadable /specials just leaves the rail off). Subscribed here so BOTH
  // TV mounts (#tv kiosk and the in-app DISPLAY role) carry the ads.
  // The Concrete board draws no Marathon specials, so it does not read them.
  const boardDivision = tvDivisionForSection(section);
  const specials = useSpecials(boardDivision !== "concrete");

  // ── NO SELF-RELOAD ON THE TV ────────────────────────────────────────────────
  // This board used to poll index.html every 60 s and reload the page
  // the moment a new bundle was deployed. Every reload is a fresh page with no
  // user gesture, so Chrome re-locks audio — with 5–10 hosting deploys a day,
  // that is why the pickup voice switched on in the morning was silent by
  // midday. The TV route is now never force-reloaded (updateChecker exempts it
  // too): a new bundle reaches the TV when the deploy/tv launcher restarts
  // Chrome — at boot, after a crash, and once a night at 04:30 while the store
  // is shut — and that restart comes back with audio allowed by the kiosk flag.
  // Pinned by src/tvScreenWiring.pin.test.js.

  useEffect(() => {
    const check = () => {
      const nowMs    = serverNowMs();
      const liveKeys = new Set(allOrders.map(orderKey));
      for (const k of hiddenReadyRef.current)    if (!liveKeys.has(k)) hiddenReadyRef.current.delete(k);
      for (const k of hiddenOosRef.current)      if (!liveKeys.has(k)) hiddenOosRef.current.delete(k);
      for (const k of hiddenTomorrowRef.current) if (!liveKeys.has(k)) hiddenTomorrowRef.current.delete(k);

      let changed = false;
      allOrders.forEach(o => {
        const key = orderKey(o);
        // IN-STOCK READY → DISPLAY-ONLY hide after 8 min (NO RTDB write). The
        // order stays READY/live in /orders so a customer who's still in-store can
        // pay later: it is now ONLY a real POS sale that marks an order collected
        // (marathon-pos-app sell-by-order-number). This used to auto-flip
        // READY→COLLECTED on the timer, which retired the order while the customer
        // was still browsing — they'd then fail the POS lookup ("no live order").
        // The timer now just tidies the board; collection = a confirmed sale.
        if (o.status === STATUS.READY && !hiddenReadyRef.current.has(key)) {
          const ts = o.readyAt || o.updatedAt;
          if (ts && nowMs - new Date(ts).getTime() >= TV_EXPIRY_MS) {
            hiddenReadyRef.current.add(key);
            changed = true;
          }
        }
        // OUT-OF-STOCK → display-only hide from the customer TV after 8 min (NO RTDB
        // write; the order stays OOS in /orders as unfulfilled-demand data).
        if (o.status === STATUS.OUT_OF_STOCK && !hiddenOosRef.current.has(key)) {
          const ts = o.outOfStockAt || o.updatedAt;
          if (ts && nowMs - new Date(ts).getTime() >= TV_EXPIRY_MS) {
            hiddenOosRef.current.add(key);
            changed = true;
          }
        }
        // Hide COMING_TOMORROW after 15 min (display-only)
        if (o.status === STATUS.COMING_TOMORROW && !hiddenTomorrowRef.current.has(key)) {
          const ts = o.comingTomorrowAt || o.updatedAt;
          if (ts && nowMs - new Date(ts).getTime() >= TV_TOMORROW_HIDE_MS) {
            hiddenTomorrowRef.current.add(key);
            changed = true;
          }
        }
      });
      if (changed) setTick(n => n + 1);
    };
    check();
    const id = setInterval(check, TV_EXPIRY_CHECK_MS);
    return () => clearInterval(id);
  }, [allOrders]);

  // eslint-disable-next-line react-hooks/exhaustive-deps
  const filteredOrders = useMemo(
    () => allOrders.filter(o =>
      (o.status !== STATUS.COMING_TOMORROW || !hiddenTomorrowRef.current.has(orderKey(o))) &&
      (o.status !== STATUS.OUT_OF_STOCK    || !hiddenOosRef.current.has(orderKey(o))) &&
      (o.status !== STATUS.READY           || !hiddenReadyRef.current.has(orderKey(o)))
    ),
    [allOrders, tick]
  );

  return (
    <>
      <TvDisplayMockup orders={filteredOrders} specials={specials} onExit={onExit} feed={boardFeed} division={boardDivision} />
      {/* Corner hint, ONLY when the browser really blocked audio and never on a
          ?kiosk=1 launch. Any touch anywhere re-arms (tvVoiceKeeper); the hint
          dismisses itself after a minute. There is no mute toggle. */}
      {showHint && (
        <button
          type="button"
          // pointerdown, not click: the keeper's capture listener arms audio on
          // this same pointerdown and the hint unmounts before a click lands.
          onPointerDown={enableVoice}
          aria-label="Enable pickup announcements"
          style={{
            position: "fixed", right: 14, bottom:"calc(14px + env(safe-area-inset-bottom, 0px))", zIndex: 400,
            display: "flex", alignItems: "center", gap: 6,
            background: "rgba(40,36,32,.62)", color: "rgba(247,243,238,.85)", border: "1px solid rgba(255,244,230,.2)", borderRadius: 999,
            padding: "6px 12px", fontSize: 11.5, fontWeight: 600, letterSpacing: 0.2, cursor: "pointer",
            fontFamily: FONT, backdropFilter: "blur(8px)", WebkitBackdropFilter: "blur(8px)",
          }}
        >
          🔇 Touch the screen to turn on pickup voice
        </button>
      )}
    </>
  );
}
export default TvWithAutoCollect;
