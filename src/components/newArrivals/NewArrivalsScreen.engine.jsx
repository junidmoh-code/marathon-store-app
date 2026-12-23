// ─── ENGINE of NewArrivalsScreen.jsx ───
// Moved out of NewArrivalsScreen.jsx word for word by scripts/diag/newapp/lift.mjs (S145-REDESIGN).
// Made by the lifter: do not edit. The old screen and the new app both run THIS code. The text
// between "@lift" and "@end" is the original; src/engine/lift.test.js proves nothing changed.
// useNewArrivalsEngine: New Arrivals: the list per tab and group, prices, approve, skip, undo, love, generate, pause
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { useStageAsk } from "../shared/StageAsk";
import { useStableList } from "../shared/useStableList";
import { startLookFor, concreteCapable, lastHouseOf, concretePlateNeed } from "../../utils/genLook";
import { actionsFor, UNDO_MS, currentGenId, isGroupTab, stepGroup, rememberedGroup, rememberGroup, normalizeTab, choiceToSet, afterChoice, foldLive, liveStart, afterPick, afterPrices, afterLove, withoutItem, withItemBack, isGenerating, revertPick, revertLove, revertPrices, revertMethod, afterGenerated, named } from "./newArrivalsView";

/*@lift core1*/

const REFRESH_MS = 60_000;   // the quiet refresh of everything on screen
export const FAILED_RETRY_MS = 10 * 1000; // a list that could not be loaded: asked for again this often
const BACK_REFRESH_MS = 30_000; // away this long: the list is read again on coming back
const RELOAD_CHUNK = 100;    // the list callable's page ceiling
const LONG_LIST_EVERY = 5;   // a list longer than one page: re-read every 5th minute
const PAGE = 30;
const TOAST_MS = 6000;
const TOASTS_MAX = 3;
const WRITES_WAIT_MS = 10_000;
const FULL_LOAD_ROUNDS = 4;/*@end core1*/
/*@lift core2*/

const PAUSE_SWITCHES = Object.freeze([{ key: "generation", label: "New Arrivals generation" }, { key: "posting", label: "WhatsApp posting" }]);
const EMPTY = { items: null, total: null, nextCursor: null, tabCounts: {}, groupCounts: null, stats: null, defaultMethod: null, pause: null, canPause: false };
const deviceStorage = () => { try { return globalThis.localStorage || null; } catch { return null; } };
const ask = (text) => (typeof window !== "undefined" && window.confirm ? window.confirm(text) : true);

// The method assumed before the list has answered: Full Gemini.
const DEFAULT_METHOD = "full";
const reason = (e) => String(e?.message || e || "not saved").replace(/\.$/, "");
// A refusal the server actually gave (its own words are true) — as against a
// reply that never arrived, where the write may or may not have landed.
const DEFINITE = /failed[-_]precondition|invalid[-_]argument|permission[-_]denied|not[-_]found|unauthenticated/i;
const definite = (e) => DEFINITE.test(String(e?.code || ""));

/**
 * Run one write and say how it ended:
 *   { ok } — it landed · { refused: why } — the server said no · { unknown } — no answer (it may have landed).
 * `refusalOf(result)` reads a refusal out of a normal answer (or null).
 */
async function attempt(send, refusalOf = () => null) {
  try {
    const res = await send();
    const why = refusalOf(res);
    return why ? { refused: String(why).replace(/\.$/, "") } : { ok: true, res };
  } catch (e) {
    return definite(e) ? { refused: reason(e) } : { unknown: reason(e) };
  }
}/*@end core2*/

export {
  REFRESH_MS, BACK_REFRESH_MS, RELOAD_CHUNK, LONG_LIST_EVERY, PAGE, TOAST_MS, TOASTS_MAX, WRITES_WAIT_MS, FULL_LOAD_ROUNDS, PAUSE_SWITCHES, EMPTY,
  deviceStorage, ask, DEFAULT_METHOD, reason, DEFINITE, definite, attempt,
};

export function useNewArrivalsEngine({ api, onExit, initialTab = "new", storage = deviceStorage() }) {/*@lift useNewArrivalsEngine*/
  const [tab, setTab] = useState(() => normalizeTab(initialTab));
  const [group, setGroup] = useState(() => rememberedGroup(storage));
  const [data, setData] = useState(EMPTY);
  const [live, setLive] = useState({});       // pid → { status, thoughts, drafts, startedAt }
  const [toasts, setToasts] = useState([]);   // [{ id, text }] — newest last
  const [undo, setUndo] = useState(null);     // { entries: [entry], text }
  // THE CARDS AS DRAWN — frozen per list. `listFor` moves on in the same render the list is emptied for another
  // tab or group (so the old list never lingers greyed); Refresh (refreshN) starts it again from the data.
  const [listFor, setListFor] = useState(() => `${normalizeTab(initialTab)}|${rememberedGroup(storage) || ""}`);
  const [refreshN, setRefreshN] = useState(0);
  // (Nothing is frozen while the list is still loading — items null — so the first full snapshot is taken as it comes.)
  const list = useStableList(data.items || [], { getKey: (i) => i.pid, resetKey: `${listFor}|${refreshN}`, ready: data.items != null });
  const listRef = useRef(list);
  listRef.current = list;
  // THE STAGE SHEET (Junid, 2 Dec 2026): the stages to run and their order, with the house style inside its Gemini row.
  const { ask: askStages, sheet: lookSheet } = useStageAsk({ plateStatus: api.plateStatus, stagesApi: api.stages || null });

  const onStepGroup = (dir) => {
    const next = stepGroup(group, dir);
    if (!next) return;
    setGroup(next);
    rememberGroup(storage, next);
  };

  const groupFor = (t, g) => (isGroupTab(t) ? g : null);
  const viewKey = (t, g) => `${t}|${groupFor(t, g) || ""}`;
  const loadSeq = useRef(0);
  const taps = useRef(0);                      // bumped by every local change AND every write that finishes
  const writes = useRef(new Map());            // pid → the tail of its write chain
  const gone = useRef(new Map());              // pid → the entry of a card that has left the list (Approve, Skip)
  const undoPids = useRef(new Set());          // the skipped cards the Undo bar can still bring back
  const clock = useRef(0);                     // ticks each time a write finishes
  const fullLoads = useRef(0);                 // full list loads on their way
  const alive = useRef(true);
  const activeView = useRef(viewKey(tab, group));
  const viewRef = useRef({ tab, group });
  const dataRef = useRef(data);
  const liveRef = useRef(live);
  useLayoutEffect(() => { activeView.current = viewKey(tab, group); viewRef.current = { tab, group }; }, [tab, group]);
  useLayoutEffect(() => { dataRef.current = data; }, [data]);
  useLayoutEffect(() => { liveRef.current = live; }, [live]);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);

  // Messages stack (up to three) and each names its item: several can be at work at once.
  const toastId = useRef(0);
  const say = useCallback((item, text) => {
    if (!alive.current) return;
    const id = ++toastId.current;
    setToasts((ts) => [...ts, { id, text: named(item, text) }].slice(-TOASTS_MAX));
    setTimeout(() => { if (alive.current) setToasts((ts) => ts.filter((t) => t.id !== id)); }, TOAST_MS);
  }, []);

  const load = useCallback(async (which, g, { quiet = false } = {}) => {
    const key = viewKey(which, g);
    // The quiet refresh never competes with a full load.
    if (quiet && fullLoads.current > 0) return;
    if (!quiet) fullLoads.current += 1;
    try {
      for (let round = 0; round < (quiet ? 1 : FULL_LOAD_ROUNDS); round++) {
        // A full load waits (up to 10 s) for the writes still on their way: the list it reads must include them.
        if (!quiet && writes.current.size > 0) {
          let timer;
          await Promise.race([Promise.allSettled([...writes.current.values()]), new Promise((r) => { timer = setTimeout(r, WRITES_WAIT_MS); })]);
          clearTimeout(timer);
        }
        const seq = ++loadSeq.current;
        const tapsAtStart = taps.current, clockAtStart = clock.current;
        // Everything on screen is re-read (a quiet refresh covers the pages "Load more" added, too),
        // so a photo or price changed elsewhere shows within a minute however long the list is.
        const wanted = quiet ? Math.max(PAGE, (dataRef.current.items || []).length) : PAGE;
        let res, cursor = null;
        const all = [];
        try {
          do {
            res = await api.list(which, { ...(cursor ? { cursor } : {}), limit: Math.min(RELOAD_CHUNK, Math.max(PAGE, wanted - all.length)), group: groupFor(which, g) });
            if (!alive.current || seq !== loadSeq.current || key !== activeView.current) return;
            const have = new Set(all.map((i) => i.pid));
            all.push(...(res.items || []).filter((i) => !have.has(i.pid)));
            cursor = res.nextCursor || null;
          } while (cursor && all.length < wanted);
          res = { ...res, items: all, nextCursor: cursor };
        } catch (e) {
          if (!alive.current || seq !== loadSeq.current || key !== activeView.current) return;
          if (!quiet) { say(null, `Couldn't load: ${e?.message || e}`); setData((d) => ({ ...d, items: d.items || [], loadFailed: !(d.items && d.items.length) })); }
          return;
        }
        if (!alive.current || seq !== loadSeq.current || key !== activeView.current) return;
        // The list was read BEFORE a tap or a finished write: it must not paint over it.
        const overtaken = taps.current !== tapsAtStart || writes.current.size > 0;
        // …nor replace pages that "Load more" added while it was on its way.
        if (quiet && (overtaken || Object.keys(liveRef.current).length > 0 || (dataRef.current.items || []).length > wanted)) return;
        // With a list already on screen, an overtaken read is read again, and after
        // a few tries given up on (the screen is newer than it). With nothing on
        // screen yet — a list just opened — it is shown at once.
        if (!quiet && overtaken && dataRef.current.items) {
          if (round < FULL_LOAD_ROUNDS - 1) continue;
          return;
        }
        // A card that left is forgotten only once a list read AFTER its write finished is in hand
        // (and the Undo bar no longer holds it); until then it stays off the list, counts and all.
        for (const [pid, e] of [...gone.current]) if (e.settledAt != null && e.settledAt <= clockAtStart && !undoPids.current.has(pid)) gone.current.delete(pid);
        let next = {
          items: res.items || [], total: Number.isFinite(res.total) ? res.total : (res.items || []).length, nextCursor: res.nextCursor || null,
          tabCounts: res.tabCounts || {}, groupCounts: res.groupCounts || null, stats: res.stats || null,
          defaultMethod: res.defaultMethod === "split" ? "split" : res.defaultMethod === "full" ? "full" : dataRef.current.defaultMethod || null,
          // The pause switches, as the server has them now; whether this account may flip them (Junid only).
          pause: res.pause && typeof res.pause === "object" ? { generation: res.pause.generation === true, posting: res.pause.posting === true } : dataRef.current.pause || null,
          canPause: res.canPause === true,
          postAll: res.postAll || null, noStockPrice: res.noStockPrice || null, hidden: res.hidden || null, windowDays: res.windowDays || null, receiveWindowDays: res.receiveWindowDays || null,
        };
        for (const [pid, e] of gone.current) next = withoutItem(next, pid, { group: e.group, toTab: e.toTab, fromTab: e.fromTab });
        setData(next);
        return;
      }
    } finally { if (!quiet) fullLoads.current -= 1; }
  }, [api, say]);
  // A list that could not be loaded is asked for again by itself (S89, 17 Dec 2026), not left looking empty.
  useEffect(() => {
    if (!data.loadFailed) return undefined;
    const t = setInterval(() => {
      if (typeof document !== "undefined" && document.visibilityState === "hidden") return;
      load(viewRef.current.tab, viewRef.current.group, { quiet: true });
    }, FAILED_RETRY_MS);
    return () => clearInterval(t);
  }, [data.loadFailed, load]);
  /** Show what the server has now (after an answer that never arrived). */
  const reload = () => load(viewRef.current.tab, viewRef.current.group);
  // The Refresh button: read the list again, then show it as it is (greyed cards go, new ones join).
  const [refreshing, setRefreshing] = useState(false);
  const refreshNow = async () => {
    if (refreshing) return;
    setRefreshing(true);
    try { await reload(); } finally { if (alive.current) { setRefreshing(false); setRefreshN((n) => n + 1); } }
  };

  const [loadingMore, setLoadingMore] = useState(false);
  const loadMore = async () => {
    if (!data.nextCursor || loadingMore) return;
    const key = viewKey(tab, group);
    const seq = loadSeq.current;
    setLoadingMore(true);
    try {
      const res = await api.list(tab, { cursor: data.nextCursor, limit: PAGE, group: groupFor(tab, group) });
      // Dropped if the view changed or the list was reloaded meanwhile (its cursor belongs to the old list).
      if (!alive.current || key !== activeView.current || seq !== loadSeq.current) return;
      setData((d) => {
        const have = new Set((d.items || []).map((i) => i.pid));
        return { ...d, items: [...(d.items || []), ...(res.items || []).filter((i) => !have.has(i.pid) && !gone.current.has(i.pid))], nextCursor: res.nextCursor || null };
      });
    } catch (e) {
      say(null, `Couldn't load more: ${e?.message || e}`);
    } finally { if (alive.current) setLoadingMore(false); }
  };

  useEffect(() => {
    setData((d) => ({ ...d, items: null, total: null, nextCursor: null, groupCounts: null }));
    setListFor(viewKey(tab, group));
    // An Undo belongs to the list it was offered on.
    undoPids.current.clear();
    setUndo(null);
    load(tab, group);
    // The quiet refresh: every minute for a short list; a list longer than one page is re-read whole
    // only every LONG_LIST_EVERY minutes (each re-read costs the server a read per item) — and never
    // while the screen is not being looked at.
    let tick = 0;
    const t = setInterval(() => {
      tick += 1;
      if (typeof document !== "undefined" && document.visibilityState === "hidden") return;
      if ((dataRef.current.items || []).length > PAGE && tick % LONG_LIST_EVERY !== 0) return;
      load(tab, group, { quiet: true });
    }, REFRESH_MS);
    // Back on the screen (Junid, 15 Dec 2026: "not updating by itself"): the list is read at once, however long it
    // is — a phone stops the timer above while the app is in the background.
    let hiddenAt = 0;
    const onVis = () => {
      if (document.visibilityState === "hidden") { hiddenAt = Date.now(); return; }
      if (hiddenAt && Date.now() - hiddenAt >= BACK_REFRESH_MS) load(tab, group, { quiet: true });
      hiddenAt = 0;
    };
    const canSee = typeof document !== "undefined" && typeof document.addEventListener === "function";
    if (canSee) document.addEventListener("visibilitychange", onVis);
    return () => { clearInterval(t); if (canSee) document.removeEventListener("visibilitychange", onVis); };
  }, [tab, group, load]);

  // ── instant taps ───────────────────────────────────────────────────────────
  // One item's writes run one after another (an Undo waits for its Skip). A
  // generation is NOT in this chain: a price saved while a photo is being made
  // is written at once.
  const write = (pid, fn) => {
    const prev = writes.current.get(pid) || Promise.resolve();
    const next = prev.then(fn, fn);
    writes.current.set(pid, next);
    const settled = () => {
      taps.current += 1;
      clock.current += 1;
      if (writes.current.get(pid) !== next) return;
      writes.current.delete(pid);
      const g = gone.current.get(pid);
      if (g) g.settledAt = clock.current;
    };
    next.then(settled, settled);
    return next;
  };
  /** Change one item — on the list, or (if its card has left) on the copy kept for its return. */
  const patch = (pid, fn) => {
    taps.current += 1;
    const g = gone.current.get(pid);
    if (g) g.item = fn(g.item);
    setData((d) => ({ ...d, items: (d.items || []).map((i) => (i.pid === pid ? fn(i) : i)) }));
  };

  /** Change the card now; write behind it; if the write fails, undo ONLY this tap's change and say why. */
  const instant = (item, change, revert, send, failed) => {
    patch(item.pid, change);
    write(item.pid, async () => {
      const out = await attempt(send, (r) => (r && r.ok === false ? r.error || "not saved" : null));
      if (out.ok || !alive.current) return;
      patch(item.pid, revert);
      if (out.refused) { say(item, `${failed} — ${out.refused}.`); return; }
      // No answer: it may have landed. The card is re-read rather than left guessing.
      say(item, `${failed}? No answer — the list is being refreshed to show what was saved.`);
      reload();
    });
  };

  // The function's own default (it comes with the list); Full Gemini until the list has said.
  const defaultMethod = data.defaultMethod || DEFAULT_METHOD;
  const h = { defaultMethod, generationPaused: data.pause?.generation === true };

  // PRICES — the admin price save. "Retail below stock price" asks first, as the admin editor does.
  h.onSavePrices = api.savePrices ? (item, drafts) => {
    patch(item.pid, (i) => afterPrices(i, drafts));
    write(item.pid, async () => {
      let res;
      try {
        res = await api.savePrices(item.pid, item.product || {}, drafts);
        if (!res.ok && res.needsConfirm) {
          if (!ask(res.error)) { patch(item.pid, revertPrices(item, drafts)); return; }
          res = await api.savePrices(item.pid, item.product || {}, drafts, { confirmed: true });
        }
      } catch (e) {
        if (!alive.current) return;
        if (definite(e)) res = { ok: false, error: reason(e) };
        else {
          // No answer: the price may be saved. The card goes back and the list is re-read to show what the server has.
          patch(item.pid, revertPrices(item, drafts));
          say(item, "No answer to the price save — the list is being refreshed to show what was saved.");
          reload();
          return;
        }
      }
      if (!alive.current) return;
      if (!res.ok) { patch(item.pid, revertPrices(item, drafts)); say(item, `Prices not saved — ${reason({ message: res.error })}.`); return; }
      say(item, !res.count ? "No price changed." : res.specialsCheckSkipped ? "Prices saved (the specials check could not run)." : "Prices saved.");
    });
  } : null;

  // USE THIS ONE — that generation becomes the main photo; Approve then approves exactly it.
  h.onPick = api.select ? (item, genId) => instant(item, (i) => afterPick(i, genId), revertPick(item, genId), () => api.select(item.pid, genId), "Main photo not changed") : null;
  // ❤ — never moves or approves the item.
  h.onLove = api.love ? (item, genId, loved) => instant(item, (i) => afterLove(i, genId, loved, Date.now()), revertLove(item, genId), () => api.love(item.pid, genId, loved), loved ? "Not loved" : "Love not removed") : null;
  // THE METHOD for this item's next photo: Full Gemini or Split.
  h.onMethod = api.method ? (item, key) => instant(item, (i) => afterChoice(i, key), revertMethod(item, key), () => { const c = choiceToSet(key, defaultMethod); return api.method(item.pid, c.method, c.provider); }, "Choice not changed") : null;
  // FEEDBACK — one chip, noted against the photo shown; the item stays.
  h.onReject = api.reject ? (item, why) => {
    say(item, `Noted: ${why}.`);
    write(item.pid, async () => {
      const out = await attempt(() => api.reject(item.pid, why));
      if (!out.ok) say(item, `Feedback not saved — ${out.refused || "the server did not answer"}.`);
    });
  } : null;

  // The card leaves the list at once (Approve, Skip). Its copy is kept — later
  // reverts still reach it — and it returns only to the list it left.
  const leave = (item, toTab) => {
    taps.current += 1;
    const index = (dataRef.current.items || []).findIndex((i) => i.pid === item.pid);
    const fromTab = viewRef.current.tab;
    // `list`: the drawn list as it was at the tap — a late answer labels that list only, never the next tab's.
    const entry = { item, index, toTab, fromTab, view: activeView.current, group: fromTab === "new" ? viewRef.current.group : null, list: listRef.current };
    gone.current.set(item.pid, entry);
    setData((d) => withoutItem(d, item.pid, { group: entry.group, toTab, fromTab }));
    return entry;
  };
  const comeBack = (entry) => {
    gone.current.delete(entry.item.pid);
    (entry.list || listRef.current).clearDone(entry.item.pid);
    taps.current += 1;
    if (entry.view !== activeView.current) return;   // another list is shown now: it is on its own list when that is opened
    setData((d) => withItemBack(d, entry, { group: entry.group }));
  };

  // APPROVE — Junid's Approve is final, and it approves exactly the photo on the card.
  h.onApprove = (item) => {
    if (!actionsFor(item).approveEnabled) return;
    const genId = item.generations?.[currentGenId(item)]?.url ? currentGenId(item) : null;
    const entry = leave(item, "approved");
    listRef.current.markDone(item.pid, "Approved ✓");
    say(item, "Approved — it is under Approved. Nothing posts until you press Post all approved.");
    write(item.pid, async () => {
      const out = await attempt(() => api.approve([item.pid], genId ? { genId } : {}),
        (r) => ((r?.approved || []).includes(item.pid) ? null : r?.skipped?.[0]?.why || "not approved"));
      // "it is approved" = an earlier tap already landed: that is the approval, not a failure.
      if (out.ok || /^it is (approved|chaining|done)\b/.test(out.refused || "")) return;
      if (!alive.current) return;
      if (out.refused) { comeBack(entry); say(entry.item, `Not approved — ${out.refused}. It is back on the list.`); return; }
      // No answer: it may well be approved. Never claim it is not — show what the server has.
      say(item, "No answer to the Approve — the list is being refreshed to show where it is.");
      reload();
    });
  };

  // USE CURRENT PHOTO — approve with the app's own photo: no generation, no cost.
  h.onUseCurrent = api.useCurrent ? (item) => {
    if (!actionsFor(item).useCurrentEnabled) return;
    const entry = leave(item, "approved");
    listRef.current.markDone(item.pid, "Approved ✓");
    say(item, "Approved with its current photo — it is under Approved.");
    write(item.pid, async () => {
      const out = await attempt(() => api.useCurrent(item.pid), (r) => ((r?.approved || []).includes(item.pid) ? null : r?.skipped?.[0]?.why || "not approved"));
      if (out.ok || /^it is (approved|chaining|done)\b/.test(out.refused || "")) return;
      if (!alive.current) return;
      if (out.refused) { comeBack(entry); say(entry.item, `Not approved — ${out.refused}. It is back on the list.`); return; }
      say(item, "No answer — the list is being refreshed to show where it is.");
      reload();
    });
  } : null;
  // UN-APPROVE — Approved → back to New.
  h.onUnapprove = api.unapprove ? (item) => {
    const entry = leave(item, "new");
    listRef.current.markDone(item.pid, "Back on New ✓");
    say(item, "Back on New.");
    write(item.pid, async () => {
      const out = await attempt(() => api.unapprove(item.pid), (r) => (r?.ok ? null : r?.why || "not moved"));
      if (!alive.current) return;
      if (out.ok) { if (out.res?.shopifyNote) say(item, `Back on New — ${out.res.shopifyNote}.`); return; }
      if (out.refused) { comeBack(entry); say(entry.item, `Not un-approved — ${out.refused}.`); return; }
      say(item, "No answer — the list is being refreshed to show where it is.");
      reload();
    });
  } : null;

  // POST ALL APPROVED — nothing posts until Junid presses it. "Preview" is a dry run: the plan, nothing sent.
  const [plan, setPlan] = useState(null);
  const [planBusy, setPlanBusy] = useState(false);
  const onPreview = async () => {
    if (!api.postAll || planBusy) return;
    setPlanBusy(true);
    try { setPlan(await api.postAll({ dryRun: true })); } catch (e) { say(null, `No plan — ${reason(e)}`); } finally { setPlanBusy(false); }
  };
  const onPostAll = async () => {
    if (!api.postAll || planBusy || data.postAll?.block) return;
    if (!ask("Post every approved item to all 14 WhatsApp groups now?")) return;
    setPlanBusy(true);
    try {
      const res = await api.postAll({ dryRun: false });
      setPlan(res);
      say(null, `Sent to the Mac mini: ${res.photos} photo(s) in ${res.posts?.length || 0} post(s). They move to Done as each one lands.`);
    } catch (e) { say(null, `Not posted — ${reason(e)}`); } finally { setPlanBusy(false); }
  };

  // SKIP — gone at once, with ONE bar for 8 seconds; Undo brings every skipped item back.
  useEffect(() => {
    if (!undo) return undefined;
    const t = setTimeout(() => { undoPids.current.clear(); setUndo(null); }, UNDO_MS);
    return () => clearTimeout(t);
  }, [undo]);
  const dropUndo = (pid) => setUndo((cur) => {
    undoPids.current.delete(pid);
    const entries = (cur?.entries || []).filter((x) => x.item.pid !== pid);
    return entries.length ? { entries, text: `${entries.length} skipped — not advertised.` } : null;
  });
  h.onSkip = (item) => {
    if (liveRef.current[item.pid] || isGenerating(item)) return;
    const entry = leave(item, null);
    listRef.current.markDone(item.pid, "Skipped ✓");
    entry.skip = "pending";
    undoPids.current.add(item.pid);
    setUndo((cur) => {
      const entries = [...(cur?.entries || []).filter((e) => e.item.pid !== item.pid), entry];
      return { entries, text: `${entries.length} skipped — not advertised.` };
    });
    write(item.pid, async () => {
      const out = await attempt(() => api.skip([item.pid]), (r) => ((r?.skippedPids || []).includes(item.pid) ? null : r?.skipped?.[0]?.why || "not skipped"));
      if (out.ok || /^it is skipped\b/.test(out.refused || "")) { entry.skip = "done"; return; }
      entry.skip = "failed";
      if (!alive.current) return;
      dropUndo(item.pid);
      if (out.refused) { if (gone.current.get(item.pid) === entry) comeBack(entry); say(entry.item, `Not skipped — ${out.refused}. It is back on the list.`); return; }
      say(item, "No answer to the Skip — the list is being refreshed to show where it is.");
      reload();
    });
  };
  const onUndo = () => {
    if (!undo) return;
    const { entries } = undo;
    undoPids.current.clear();
    setUndo(null);
    // Back in their places at once — last skipped first, so each position is the
    // one it was taken from — then restored on the server.
    for (const entry of [...entries].reverse()) restoreSkip(entry);
  };
  // THE SAME UNDO, ON ONE CARD (Junid, 6 Dec 2026): the skipped card's own Undo, while the bar's is open.
  const undoOne = (pid) => {
    const entry = (undo?.entries || []).find((e) => e.item.pid === pid);
    if (!entry) return;
    dropUndo(pid);
    restoreSkip(entry);
  };
  // One skipped card back: in its place at once, then restored on the server (the Skip's own Undo write).
  const restoreSkip = (entry) => {
    if (gone.current.get(entry.item.pid) === entry) comeBack(entry);
    write(entry.item.pid, async () => {
      // The skip never landed: there is nothing to restore, and the card is already back.
      if (entry.skip !== "done") return;
      const out = await attempt(() => api.restore([entry.item.pid]), (r) => ((r?.restored || []).includes(entry.item.pid) ? null : r?.skipped?.[0]?.why || "not restored"));
      // "it is new" = it is already back (restored from elsewhere): that is the Undo, done.
      if (out.ok || !alive.current || /^it is (new|ready|rejected)\b/.test(out.refused || "")) return;
      if (out.refused) {
        // It IS skipped on the server: the card must not pretend otherwise.
        setData((d) => withoutItem(d, entry.item.pid, { group: entry.group, toTab: null }));
        (entry.list || listRef.current).markDone(entry.item.pid, "Skipped ✓");
        say(entry.item, `Skip not undone — ${out.refused}. It stays skipped.`);
        return;
      }
      say(entry.item, "No answer to the Undo — the list is being refreshed to show where it is.");
      reload();
    });
  };

  // GENERATE / REGENERATE — live, on the card. Its own lane: nothing else waits for it.
  // THE PAUSE SWITCHES: flip, then show what the server says (never a guess).
  const [pauseBusy, setPauseBusy] = useState(null);
  const onPause = async (which, paused) => {
    if (!api.pause || pauseBusy) return;
    setPauseBusy(which);
    try {
      const res = await api.pause(which, paused);
      const pause = res?.pause && typeof res.pause === "object" ? { generation: res.pause.generation === true, posting: res.pause.posting === true } : null;
      // A flip counts as a tap: a list read that started before it is overtaken and may not put the old state back.
      taps.current += 1;
      if (pause) { dataRef.current = { ...dataRef.current, pause }; setData((d) => ({ ...d, pause })); }
      say(null, `${PAUSE_SWITCHES.find((s) => s.key === which).label}: ${paused ? "paused" : "on"}`);
    } catch (e) {
      say(null, `Not changed — ${reason(e)}`);
    } finally { setPauseBusy(null); }
  };
  h.boxApi = api.boxFind ? api : null;
  h.onGenerate = async (item) => {
    if (h.generationPaused) { say(item, "Paused — New Arrivals generation is switched off."); return; }
    const pid = item.pid;
    if (liveRef.current[pid] || isGenerating(item)) return;
    // THE STAGES, ASKED AT THE TAP (Junid, 2 Dec 2026): which of Gemini / Ironing / Ghost Mannequin run, in what
    // order — and, in the Gemini row, the house style (Marathon or Concrete, as it was asked before). Cancel = nothing
    // generated. Concrete is offered only for a product that has a Concrete plate (footwear has none: Marathon).
    const picked = await askStages({ defaultLook: startLookFor({ ...item, houseStyle: lastHouseOf(item) }), name: item.name, need: concretePlateNeed(item), concrete: concreteCapable(item) });
    if (!picked || !alive.current || liveRef.current[pid]) return;
    const { look, pipeline } = picked;
    taps.current += 1;
    liveRef.current = { ...liveRef.current, [pid]: liveStart(Date.now(), item.provider === "openai" ? "OpenAI" : "Gemini") };
    setLive(liveRef.current);
    // The item's OWN choice is sent; with none the function uses its default (Full Gemini).
    const method = item.method === "full" || item.method === "split" ? item.method : null;
    // …and its own engine (none = the default, Gemini).
    const provider = item.provider === "openai" || item.provider === "gemini" ? item.provider : null;
    (async () => {
      // The list is re-read AFTER the card has left its "generating" state (never during).
      let reread = false;
      try {
        // The house style chosen at the tap (Marathon | Concrete — src/components/shared/LookAsk.jsx).
        const res = await api.generate(pid, { method, provider, look, pipeline, onEvent: (ev) => { if (alive.current) setLive((l) => (l[pid] ? { ...l, [pid]: foldLive(l[pid], ev) } : l)); } });
        if (!alive.current) return;
        // A server older than the stage pipeline ignores it and runs Gemini alone: never let that pass as the chain.
        const asked = pipeline.stages.filter((s) => s.enabled).map((s) => s.stage);
        const chainIgnored = !Array.isArray(res?.ran) && !(asked.length === 1 && asked[0] === "gemini");
        if (chainIgnored) { say(item, "Only Gemini ran — the photo service has not been updated for stages yet. The stages you chose were NOT applied."); reread = true; }
        else if (res?.addedOnly) {
          // The item had moved on while its photo was made (skipped or approved elsewhere).
          say(item, "The photo was made, but this item had moved on — it is kept in its history.");
          reread = true;
        } else if (res?.item) {
          const zar = Number(res.costZar);
          setData((d) => ({
            ...d, items: (d.items || []).map((i) => (i.pid === pid ? afterGenerated(i, res.item) : i)),
            stats: Number.isFinite(zar) && d.stats && Number.isFinite(Number(d.stats.totalSpentZar)) ? { ...d.stats, totalSpentZar: Number(d.stats.totalSpentZar) + zar } : d.stats,
          }));
          say(item, `${res.item.generations?.[res.genId]?.note ? `${res.item.generations[res.genId].note} ` : ""}Photo ready in ${Math.round(Number(res.seconds) || 0)}s${Number.isFinite(zar) ? ` · ${res.costEstimated ? "~" : ""}R${zar.toFixed(2)}` : ""}.`);
        }
      } catch (e) {
        if (!alive.current) return;
        if (definite(e) || /^No photo/.test(reason(e))) {
          say(item, `${reason(e)}.`);
          // Anything but "busy — tap again" means the item is not as the card shows it.
          reread = !/busy — tap Generate again/.test(reason(e));
        } else {
          // The connection dropped: the photo may still land. Never invite a second paid tap blind.
          say(item, "The connection dropped while the photo was being made — it may still arrive. The list is being refreshed.");
          reread = true;
        }
      } finally {
        taps.current += 1;
        if (alive.current) {
          liveRef.current = (({ [pid]: over, ...rest }) => rest)(liveRef.current);
          setLive((l) => { const { [pid]: over, ...rest } = l; void over; return rest; });
        }
      }
      if (reread && alive.current) reload();
    })();
  };

  // "How Gemini did it" — each generation's record is fetched at most once on this screen.
  const howCache = useRef(new Map());
  const loadHow = useCallback((pid, genId) => {
    const k = `${pid}/${genId}`;
    let p = howCache.current.get(k);
    if (!p) {
      p = api.how(pid, genId).catch((e) => { howCache.current.delete(k); throw e; });
      howCache.current.set(k, p);
    }
    return p;
  }, [api]);
  h.loadHow = api.how ? loadHow : null;

  const items = data.items;
  const stats = data.stats;
  const floating = toasts.length > 0 || !!undo;/*@end useNewArrivalsEngine*/
  return {
    tab, setTab, group, setGroup, data, setData, live, setLive, toasts, setToasts, undo, setUndo, listFor, setListFor, refreshN, setRefreshN, list,
    listRef, askStages, lookSheet, onStepGroup, groupFor, viewKey, loadSeq, taps, writes, gone, undoPids, clock, fullLoads, alive, activeView, viewRef,
    dataRef, liveRef, toastId, say, load, reload, refreshing, setRefreshing, refreshNow, loadingMore, setLoadingMore, loadMore, write, patch, instant,
    defaultMethod, h, leave, comeBack, plan, setPlan, planBusy, setPlanBusy, onPreview, onPostAll, dropUndo, onUndo, undoOne, restoreSkip, pauseBusy,
    setPauseBusy, onPause, howCache, loadHow, items, stats, floating,
  };
}
