// ─── CONCRETE TV — the reel ───────────────────────────────────────────────────
// Pure logic of one pillar's window: which order numbers are in it, in which
// slot, and what happens next. No timers and no DOM; ConcreteBoard draws the
// state and calls advance() again after the `ms` it was given.
//
// Slots count downwards: 0 is the lit slot (in OUT OF STOCK: the top block),
// -1 is above it, 1 and 2 below. `max` is the lowest slot anyone can see; one
// more number waits out of sight at max + 1 so it can rise into view.
//
// The order of the reel (Junid, 27 Dec 2026): a new order takes the light
// first, then the next newest, and so on round all of them. What makes that hold:
//   • an order's identity is its number + created stamp, never its position —
//     the board is rebuilt every 30 s and every position moves when one arrives;
//   • the same number is never in the window twice. When there are too few to
//     fill it, one that has left the top is gone before it comes back in below,
//     and a slot stays empty rather than repeat a number;
//   • "round all of them" also on a busy day: a round that a new order started
//     and another new order interrupts is taken up again where it stopped.
//     Otherwise the oldest orders would never be lit while orders keep coming;
//   • an order that leaves fades out where it is, then the next moves in.
//
// state: cur = who is lit; queue = new ones not lit yet, newest first; resume =
// where the interrupted round goes on; busy = a new order began this round and
// the oldest has not been lit since; next = who follows one that left.

export const FADE_MS = 600;
export const TURN_MS = 2200;
export const RISE_MS = 3000; // a new order comes up from the floor: further than one turn, so it takes longer
export const REST_MS = 4000;
const READY_MS = 200; // one moment below the floor, so that the browser has drawn it there
export const GLANCE_MS = 1600; // the least a number stays that landed while a new order was already waiting

export const LIT_LONG  = { min: -1, max: 2, turnFrom: 2 };  // INCOMING: one above, two below
export const LIT_SHORT = { min: -1, max: 1, turnFrom: 2 };  // READY: one above, one below
export const PLAIN     = { min: 0,  max: 2, turnFrom: 4 };  // OUT OF STOCK: three blocks, turning only when there are more

// buildBoard's key ends in the row's position ("C041:stamp::3"); drop it.
export function rowIdentity(row) {
  return String(row?.key ?? row?.number ?? "").replace(/:\d+$/, "");
}

// The column as the reel needs it: newest first, each order and each number once.
export function reelRows(column) {
  const seen = new Set();
  const out = [];
  for (const row of column?.rows || []) {
    const number = String(row.number || "");
    if (!number || seen.has(number)) continue;
    seen.add(number);
    out.push({ id: rowIdentity(row), number });
  }
  return out;
}

export const emptyReel = () => ({ cur: null, items: [], ids: null, next: null, queue: [], resume: null, busy: false, phase: "idle", landed: 0, n: 0 });

const after = (ids, id) => ids[(ids.indexOf(id) + 1) % ids.length];
const until = (list, ...stops) => { const at = list.findIndex((id) => stops.includes(id)); return at < 0 ? list : list.slice(0, at); };
// The next one down the old list that is still there, for an order that left.
const heir = (id, old, ids) => { const at = old.indexOf(id); return old.slice(at + 1).concat(old.slice(0, Math.max(at, 0))).find((x) => ids.includes(x)) ?? null; };

// Everyone else, in the order their turn comes once `lit` is in the light.
function upcoming(s, ids, lit) {
  const out = s.queue.filter((id) => id !== lit);
  const from = ids.indexOf(s.resume ?? after(ids, out.at(-1) ?? lit));
  for (let k = 0; k < ids.length; k++) {
    const id = ids[(from + k) % ids.length];
    if (id !== lit && !out.includes(id)) out.push(id);
  }
  return out;
}

// `id` gets its turn: what is still to come after that.
const light = (s, ids, id) => ({
  ...s, next: null, queue: s.queue.filter((x) => x !== id), resume: s.resume === id ? null : s.resume, busy: s.busy && id !== ids.at(-1),
});

function place(state, slots, more) {
  let n = state.n;
  const items = [...state.items, ...slots.map(([id, slot]) => ({ id, slot, k: ++n, on: true, ...more }))];
  return { ...state, items, n };
}

// Bring slots 1…max+1 to `wanted`. Wrong ones fade first; then the right ones
// are put in. Returns null when they already are right.
function seat(state, wanted, max) {
  const wrong = state.items.filter((it) => (it.slot >= 1 && wanted[it.slot - 1] !== it.id) || (it.slot < 0 && wanted.includes(it.id)));
  if (wrong.length) {
    return { ...state, items: state.items.map((it) => (wrong.includes(it) ? { ...it, on: false } : it)) };
  }
  const missing = wanted.map((id, i) => [id, i + 1]).filter(([id, slot]) => slot <= max + 1 && !state.items.some((it) => it.slot === slot && it.id === id));
  return missing.length ? place(state, missing) : null;
}

/**
 * The next frame. → { state, ms }: draw `state`, call again after `ms`
 * (null: nothing to do until the orders change).
 * `at`: the time, in ms on any clock that runs on; a number's rest is counted from when
 * it landed, whatever fades or fills in around it meanwhile.
 * `timer`: true when the last frame's time is up, false when only the orders changed.
 */
export function advance(prev, ids, seats, { timer = true, at = 0 } = {}) {
  const { min, max, turnFrom } = seats;

  // First sight of the column: no show, it is simply there.
  if (prev.ids === null || (prev.cur === null && prev.items.length === 0 && prev.ids.length === 0)) {
    if (!ids.length) return { state: { ...emptyReel(), ids, n: prev.n }, ms: null };
    const cur = ids[0];
    const above = min < 0 && ids.length >= 3 ? ids.at(-1) : null;
    const state = place({ ...emptyReel(), n: prev.n, cur, ids, phase: "rest", landed: at },
      [...(above ? [[above, -1]] : []), [cur, 0], ...until(upcoming(emptyReel(), ids, cur), above).slice(0, max + 1).map((id, i) => [id, i + 1])]);
    return { state, ms: ids.length >= turnFrom ? REST_MS : null };
  }

  const fresh = ids.filter((id) => !prev.ids.includes(id));
  let s = {
    ...prev, ids, items: timer ? prev.items.filter((it) => it.on && !it.gone && it.slot >= min) : prev.items,
    queue: prev.queue.filter((id) => ids.includes(id)),
    resume: prev.resume && !ids.includes(prev.resume) ? heir(prev.resume, prev.ids, ids) : prev.resume,
    next: ids.includes(prev.next) ? prev.next : null,
  };
  if (fresh.length) {
    // Where the round stands goes into `resume` when it has to be taken up again: it was
    // itself begun by a new order, or it is only at its first number (which was just lit).
    if (s.resume === null && !s.queue.length && s.cur) {
      const old = prev.ids.filter((id) => ids.includes(id));
      const then = heir(s.cur, prev.ids, ids);
      if (then && then !== s.cur && (s.busy || s.cur === old[0])) s.resume = then;
    }
    s.queue = ids.filter((id) => fresh.includes(id) || s.queue.includes(id));
    s.busy = true;
  }

  // Orders that have left: out quietly, wherever they are.
  if (s.cur && !ids.includes(s.cur)) s = { ...s, cur: null, next: s.queue[0] ?? s.resume ?? heir(s.cur, prev.ids, ids) };
  if (s.items.some((it) => it.on && !ids.includes(it.id))) {
    s.items = s.items.map((it) => (ids.includes(it.id) ? it : { ...it, on: false }));
    return { state: { ...s, phase: "clear" }, ms: FADE_MS };
  }
  if (!ids.length) return { state: { ...s, cur: null, next: null, queue: [], resume: null, busy: false, phase: "idle" }, ms: s.items.length ? FADE_MS : null };

  // OUT OF STOCK with room for all: no turning, just the list in its blocks.
  const still = ids.length < turnFrom && min === 0;
  if (still) s = { ...s, queue: [], resume: null, busy: false };
  if (still && (s.cur !== ids[0] || !s.items.some((it) => it.slot === 0 && it.on && it.id === ids[0]))) {
    const want = ids.slice(0, max + 1);
    const wrong = s.items.filter((it) => want[it.slot] !== it.id);
    if (wrong.length) return { state: { ...s, phase: "clear", items: s.items.map((it) => (wrong.includes(it) ? { ...it, on: false } : it)) }, ms: FADE_MS };
    s = place(s, want.map((id, slot) => [id, slot]).filter(([id]) => !s.items.some((it) => it.id === id)));
    return { state: { ...s, cur: ids[0], next: null, phase: "rest" }, ms: null };
  }

  // Someone landed in the light while a new order was already waiting: let it be read first.
  if (timer && prev.phase === "turn" && s.queue.length && s.cur) return { state: { ...s, phase: "rest" }, ms: GLANCE_MS };

  // Time for the next one: a new order, who follows one that left, else the next round.
  const aboveId = s.items.find((it) => it.slot < 0 && it.on)?.id ?? null;
  const turnNow = timer && prev.phase === "rest" && ids.length >= turnFrom;
  const isNew = s.queue.length > 0;
  const due = s.queue[0] ?? s.next ?? (s.cur === null ? ids[0] : turnNow ? upcoming(s, ids, s.cur)[0] : null);
  if (due && due !== s.cur) {
    const then = light(s, ids, due);
    if (isNew && s.cur) {
      // A new order comes up from below the floor with those that follow it. Who was lit goes
      // ahead of it, one slot, so that the light is never empty, and is gone at the top
      // (`gone`). The ones waiting below make way first.
      const from = max + 1; // the first slot out of sight
      const wanted = until(upcoming(then, ids, due), s.cur).slice(0, max);
      const up = [due, ...wanted];
      if (prev.phase !== "ready") {
        const inWay = s.items.filter((it) => it.slot > 0 || (it.slot < 0 && up.includes(it.id)));
        if (inWay.some((it) => it.on)) return { state: { ...s, next: null, phase: "seat", items: s.items.map((it) => (inWay.includes(it) ? { ...it, on: false } : it)) }, ms: FADE_MS };
        return { state: { ...place(s, up.map((id, i) => [id, from + i]), { below: true }), phase: "ready" }, ms: READY_MS };
      }
      if (up.every((id, i) => s.items.some((it) => it.id === id && it.slot === from + i))) return {
        state: { ...then, cur: due, phase: "turn", rise: true, landed: at + RISE_MS, items: s.items.map((it) => (it.slot >= from ? { ...it, slot: it.slot - from } : { ...it, slot: it.slot - 1, gone: true })) },
        ms: RISE_MS,
      };
      return { state: { ...s, phase: "seat", items: s.items.map((it) => (it.slot > 0 ? { ...it, on: false } : it)) }, ms: FADE_MS }; // the list changed in that moment: again
    }
    const wanted = [due, ...until(upcoming(then, ids, due), s.cur, aboveId)].slice(0, max + 1);
    const seated = seat(s, wanted, max);
    if (seated) return { state: { ...seated, next: due, phase: "seat" }, ms: FADE_MS };
    return {
      state: { ...then, cur: due, phase: "turn", rise: false, landed: at + TURN_MS, items: s.items.map((it) => ({ ...it, slot: it.slot - 1 })) },
      ms: TURN_MS,
    };
  }
  s.next = null;

  // At rest: fill the slots below for the turn to come. Someone still above is
  // only taken away when it is the very next one due. After a new order nobody is
  // above: the one whose turn comes last goes there, as if the reel had always turned.
  const coming = upcoming(s, ids, s.cur);
  if (aboveId === null && min < 0 && coming.length > 1 && !s.items.some((it) => it.id === coming.at(-1))) {
    s = place(s, [[coming.at(-1), -1]]);
    return { state: { ...s, phase: "settle" }, ms: FADE_MS };
  }
  const wanted = (coming[0] === aboveId ? coming : until(coming, aboveId)).slice(0, max + 1);
  const seated = seat(s, wanted, max);
  if (seated) return { state: { ...seated, phase: "settle" }, ms: FADE_MS };
  return { state: { ...s, phase: "rest" }, ms: ids.length >= turnFrom ? Math.min(REST_MS, Math.max(0, s.landed + REST_MS - at)) : null };
}
