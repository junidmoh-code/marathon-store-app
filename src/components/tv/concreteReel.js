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
// first, then the next newest, and so on round. The rules that make that hold:
//   • an order's identity is its number + created stamp, never its position —
//     the board is rebuilt every 30 s and every position moves when one arrives;
//   • the same order is never in the window twice. When there are too few
//     numbers to fill it, one that has left the top is gone before it comes back
//     in below, and a slot stays empty rather than repeat a number;
//   • an order that leaves fades out where it is, then the next moves in.

export const FADE_MS = 600;
export const TURN_MS = 2200;
export const REST_MS = 4000;

export const LIT_LONG  = { min: -1, max: 2, turnFrom: 2 };  // INCOMING: one above, two below
export const LIT_SHORT = { min: -1, max: 1, turnFrom: 2 };  // READY: one above, one below
export const PLAIN     = { min: 0,  max: 2, turnFrom: 4 };  // OUT OF STOCK: three blocks, turning only when there are more

// buildBoard's key ends in the row's position ("C041:stamp::3"); drop it.
export function rowIdentity(row) {
  return String(row?.key ?? row?.number ?? "").replace(/:\d+$/, "");
}

// The column as the reel needs it: newest first, each order once.
export function reelRows(column) {
  const seen = new Set();
  const out = [];
  for (const row of column?.rows || []) {
    const id = rowIdentity(row);
    if (!row.number || seen.has(id)) continue;
    seen.add(id);
    out.push({ id, number: String(row.number) });
  }
  return out;
}

export const emptyReel = () => ({ cur: null, items: [], ids: null, next: null, phase: "idle", n: 0 });

const after = (ids, id, k = 1) => ids[(ids.indexOf(id) + k) % ids.length];

// Who belongs below the lit slot: the next ones round, never one that is already
// lit or above, and never past the end of the list.
function below(ids, lit, aboveId, max) {
  const out = [];
  for (let k = 1; k <= max + 1 && k < ids.length; k++) {
    const id = after(ids, lit, k);
    if (id === aboveId) break;
    out.push(id);
  }
  return out;
}

function place(state, slots) {
  let n = state.n;
  const items = [...state.items, ...slots.map(([id, slot]) => ({ id, slot, k: ++n, on: true }))];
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
 * `timer`: true when the last frame's time is up, false when only the orders changed.
 */
export function advance(prev, ids, seats, { timer = true } = {}) {
  const { min, max, turnFrom } = seats;

  // First sight of the column: no show, it is simply there.
  if (prev.ids === null || (prev.cur === null && prev.items.length === 0 && prev.ids.length === 0)) {
    if (!ids.length) return { state: { ...emptyReel(), ids, n: prev.n }, ms: null };
    const cur = ids[0];
    const above = min < 0 && ids.length >= 3 ? after(ids, cur, ids.length - 1) : null;
    const state = place({ ...emptyReel(), n: prev.n, cur, ids, phase: "rest" },
      [...(above ? [[above, -1]] : []), [cur, 0], ...below(ids, cur, above, max).map((id, i) => [id, i + 1])]);
    return { state, ms: ids.length >= turnFrom ? REST_MS : null };
  }

  const fresh = ids.filter((id) => !prev.ids.includes(id));
  let s = { ...prev, ids, items: timer ? prev.items.filter((it) => it.on && it.slot >= min) : prev.items };
  // A new order goes into the light next; several together: the newest, the rest follow it round.
  if (fresh.length) s.next = fresh[0];
  if (s.next && !ids.includes(s.next)) s.next = null;

  // Orders that have left: out quietly, wherever they are.
  if (s.cur && !ids.includes(s.cur)) {
    const old = prev.ids; const at = old.indexOf(s.cur);
    const heir = old.slice(at + 1).concat(old.slice(0, Math.max(at, 0))).find((id) => ids.includes(id)) || ids[0] || null;
    s = { ...s, cur: null, next: s.next || heir };
  }
  if (s.items.some((it) => it.on && !ids.includes(it.id))) {
    s.items = s.items.map((it) => (ids.includes(it.id) ? it : { ...it, on: false }));
    return { state: { ...s, phase: "clear" }, ms: FADE_MS };
  }
  if (!ids.length) return { state: { ...s, cur: null, next: null, phase: "idle" }, ms: s.items.length ? FADE_MS : null };

  if (s.cur === null && !s.next) s.next = ids[0]; // nobody in the light and orders waiting: the newest

  // OUT OF STOCK with room for all: no turning, just the list in its blocks.
  const still = ids.length < turnFrom && min === 0;
  if (still && (s.next || s.cur !== ids[0] || !s.items.some((it) => it.slot === 0 && it.on && it.id === ids[0]))) {
    const want = [ids[0], ...below(ids, ids[0], null, max)];
    const wrong = s.items.filter((it) => want[it.slot] !== it.id);
    if (wrong.length) return { state: { ...s, phase: "clear", items: s.items.map((it) => (wrong.includes(it) ? { ...it, on: false } : it)) }, ms: FADE_MS };
    s = place(s, want.map((id, slot) => [id, slot]).filter(([id]) => !s.items.some((it) => it.id === id)));
    return { state: { ...s, cur: ids[0], next: null, phase: "rest" }, ms: null };
  }

  // Time for the next one: what was asked for, else the next round.
  const due = s.next || (timer && prev.phase === "rest" && ids.length >= turnFrom ? after(ids, s.cur) : null);
  if (due && due !== s.cur) {
    const aboveId = s.items.find((it) => it.slot < 0 && it.on)?.id ?? null;
    const wanted = [due, ...below(ids, due, null, max).filter((id) => id !== s.cur && id !== aboveId)].slice(0, max + 1);
    const seated = seat(s, wanted, max);
    if (seated) return { state: { ...seated, next: due, phase: "seat" }, ms: FADE_MS };
    return {
      state: { ...s, cur: due, next: null, phase: "turn", items: s.items.map((it) => ({ ...it, slot: it.slot - 1 })) },
      ms: TURN_MS,
    };
  }
  s.next = null;

  // At rest: fill the slots below for the turn to come. Someone still above is
  // only taken away when it is the very next one due.
  const aboveId = s.items.find((it) => it.slot < 0 && it.on)?.id ?? null;
  const wanted = below(ids, s.cur, aboveId === after(ids, s.cur) ? null : aboveId, max);
  const seated = seat(s, wanted, max);
  if (seated) return { state: { ...seated, phase: "settle" }, ms: FADE_MS };
  // The rest is counted from when it came to rest; what was spent filling below is part of it.
  return { state: { ...s, phase: "rest" }, ms: ids.length >= turnFrom ? (prev.phase === "settle" ? REST_MS - 2 * FADE_MS : REST_MS) : null };
}
