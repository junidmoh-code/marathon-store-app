// ─── DISPLAY CHECKS — THE FEED THROUGH THE SERVER (29 Dec 2026) ──────────────
// The database rules let an account listen to a store's checks only when that
// store is its own destShop (or it is an owner). Everybody else — no destShop,
// or looking at another store — gets the same data from the getDisplayChecksFeed
// callable (functions/displayChecks/readFeed.js): on open, on a store switch,
// after a confirm, when the page comes back to the front, and every minute
// while it is in front. Only the changes since the last answer are sent.
//
// This file is the plain part (no React): the copies held per store, and the
// merge. A copy belongs to ONE signed-in account and is dropped for the next.
import { httpsCallable } from "firebase/functions";
import { functions } from "../../firebase";
import { noteDisplayCheckSwitches } from "../../config/displayChecks";

export const REMOTE_REFRESH_MS = 60 * 1000;
const callFeed = httpsCallable(functions, "getDisplayChecksFeed", { timeout: 25000 });

const held = { uid: null, stores: {} };   // stores: { id: { rev, items, completed, saDate } }

/** Merge one answer into the copy held. A partial answer only fits the version it was made from. PURE. */
export function mergeFeed(prev, data) {
  const items = data.full ? { ...(data.items || {}) } : { ...((prev && prev.items) || {}), ...(data.items || {}) };
  if (!data.full) for (const k of data.removed || []) delete items[k];
  return { rev: data.rev || null, items, completed: data.completed || {}, saDate: data.saDate || null };
}

/** The two raw lists the feed model wants. A check already completed today is not also outstanding. PURE. */
export function feedLists(copy) {
  const list = (o) => Object.entries(o || {}).filter(([, v]) => v && typeof v === "object").map(([key, v]) => ({ key, ...v }));
  const completedItems = list(copy.completed);
  const done = new Set(completedItems.map((r) => r.checkId).filter(Boolean));
  return { activeItems: list(copy.items).filter((r) => !done.has(r.checkId)), completedItems, saDate: copy.saDate };
}

const canUnpack = () => typeof DecompressionStream === "function" && typeof Response === "function" && typeof Blob === "function";
export async function unpackItems(b64) {
  const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
  return JSON.parse(await new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream("gzip"))).text());
}

export function heldFeed(uid, store) {
  return held.uid === uid ? held.stores[store] || null : null;
}

let asked = 0;   // requests in the order they were made: an older answer never replaces a newer one
export async function fetchRemoteFeed(uid, store) {
  const seq = ++asked;
  if (held.uid !== uid) { held.uid = uid; held.stores = {}; }
  const prev = held.stores[store] || null;
  const ask = { store, rev: (prev && prev.rev) || null };
  let { data } = await callFeed({ ...ask, gz: canUnpack() });
  if (data && typeof data.itemsGz === "string") {
    // An old phone that cannot unpack after all asks once more for the plain list.
    try { data = { ...data, items: await unpackItems(data.itemsGz) }; }
    catch { ({ data } = await callFeed({ ...ask, gz: false })); }
  }
  if (!data || data.store !== store) throw Object.assign(new Error("bad answer"), { code: "read-error" });
  if (held.uid !== uid) return null;                       // another account signed in meanwhile
  const now = held.stores[store];
  if (now && now.seq > seq) return now;
  const next = { ...mergeFeed(prev, data), seq };
  held.stores[store] = next;
  noteDisplayCheckSwitches(data.switches);
  return next;
}

/** Every store's on/off switch, for an account the rules let read only its own. */
export async function fetchRemoteSwitches() {
  const { data } = await callFeed({});
  noteDisplayCheckSwitches(data && data.switches);
}

export function __resetRemoteFeedForTests() { held.uid = null; held.stores = {}; }
