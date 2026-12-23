// ─── THE CHANGE FEED'S SECOND WAY IN (S147, 23 Dec 2026) ─────────────────────
//
// WHY PHONES STALLED. Every read this app makes shares ONE websocket, and a
// websocket answers in order. A phone that is behind reads its working screens
// LIVE (servingDecision.js LIVE_WHILE_BEHIND: products, stock, orders, …,
// 8–12 MB on opening), so the feed's page — 40 KB, which the server answers in
// about 250 ms — waits behind all of it. On a slow shop line it does not reach
// the front in 8 s; the page "timed out", and the app then closed and reopened
// the socket, which threw away the half-finished live reads and started them
// again in front of the next page. On 23 Dec every phone stalled this way had
// read ~0 MB and had legs reading live. A smaller page (100 records, live since
// 17 Dec) changed nothing, because the page's size was never what was slow.
//
// Reproduced with the real SDK over one throttled line, 10 MB of live reads
// open, first feed page after opening:
//     line        as it was        socket left alone    this file
//     0.5 Mbps    never (200 s)    198 s                9 s
//     1 Mbps      never (200 s)    129 s                9 s
//     2 Mbps      61 s             61 s                 8 s
//
// So when the socket does not answer, the same page and its rows are asked for
// over plain HTTPS: a separate request that queues behind nothing. Same
// database, same rules, same signed-in user, same bytes (sync.js feedPage
// decides when). A phone whose socket answers never comes here.
//
// It answers in exactly the shapes the socket adapter does, because the rows
// it reads are stored beside rows the socket read.

import { withTimeout, READ_TIMEOUT_MS } from "./bounded";
import { compareKeys } from "./rtdbOrder";

// Longer than the socket's 8 s, and for a reason that does not apply there: a
// socket read given up on is still delivered, but this one is ABORTED, so
// giving up early throws away what had arrived.
export const FEED_REST_TIMEOUT_MS = 20 * 1000;

/** Anything but a timeout. `refused`: the server said 401/403 — which over
 *  HTTPS is also what an expired token gets, so it decides nothing by itself. */
export class FeedRestError extends Error {
  constructor(label, why, { refused = false } = {}) {
    super(`offline mirror: ${label} could not be read over https (${why})`);
    this.name = "FeedRestError";
    this.refused = refused;
  }
}

// ── THE SDK'S SHAPE FOR A VALUE ─────────────────────────────────────────────
// The SDK and the REST API disagree about when children keyed 0, 1, 2… become
// an array, and about what a hole in one is. This applies the SDK's own rule
// (ChildrenNode.val: every key a plain integer, and the largest below twice the
// count) so a row reads back the same whichever way it came.
const PLAIN_INT = /^(0|[1-9]\d*)$/;
export function toSdkShape(value) {
  if (value === null || typeof value !== "object") return value;
  const keys = Object.keys(value).filter((k) => value[k] !== null && value[k] !== undefined);
  let max = 0;
  let allInt = true;
  for (const k of keys) {
    if (allInt && PLAIN_INT.test(k)) max = Math.max(max, Number(k)); else allInt = false;
  }
  const out = allInt && max < 2 * keys.length ? [] : {};
  for (const k of keys) out[k] = toSdkShape(value[k]);
  return out;
}

const quoted = (v) => encodeURIComponent(JSON.stringify(String(v)));

export function createRestReader({ db, getIdToken, fetchFn, onBytes = null } = {}) {
  if (!getIdToken || !fetchFn) return null;
  const base = String(db?.app?.options?.databaseURL ?? "").replace(/\/+$/, "");
  if (!base) return null;

  async function read(path, params, label) {
    let token = null;
    try {
      token = await withTimeout(Promise.resolve().then(getIdToken), {
        ms: READ_TIMEOUT_MS, label: `${label} token`, sleepAware: true,
      });
    } catch { throw new FeedRestError(label, "no token"); }
    if (!token) throw new FeedRestError(label, "nobody is signed in");
    const where = String(path).split("/").filter(Boolean).map(encodeURIComponent).join("/");
    const aborter = typeof AbortController === "function" ? new AbortController() : null;
    let text;
    try {
      // One budget over the whole answer, body included.
      text = await withTimeout((async () => {
        const res = await fetchFn(`${base}/${where}.json?${params}auth=${encodeURIComponent(token)}`,
          { cache: "no-store", ...(aborter ? { signal: aborter.signal } : {}) });
        if (!res.ok) throw new FeedRestError(label, res.status, { refused: res.status === 401 || res.status === 403 });
        return res.text();
      })(), { ms: FEED_REST_TIMEOUT_MS, label, sleepAware: true });
    } catch (err) {
      try { aborter?.abort(); } catch { /* nothing left to stop */ }
      if (err?.name === "OfflineTimeoutError" || err instanceof FeedRestError) throw err;
      // Never the original message: a browser may put the address, and so the token, in it.
      throw new FeedRestError(label, err?.name ?? "failed");
    }
    if (onBytes) { try { onBytes(text.length); } catch { /* never breaks a read */ } }
    try { return JSON.parse(text); } catch { throw new FeedRestError(label, "not an answer"); }
  }

  return {
    async readPath(path) {
      const v = toSdkShape(await read(path, "", `/${path}`));
      return v === undefined ? null : v;
    },

    // The same contract as the socket's readKeyPage: a Map in key order,
    // exclusive of `after`, at most `limit` rows, null when there are none.
    async readKeyPage(path, { after = null, limit = 500 } = {}) {
      const from = after !== null && after !== undefined;
      const body = await read(path,
        `orderBy=${quoted("$key")}&${from ? `startAt=${quoted(after)}&` : ""}limitToFirst=${from ? limit + 1 : limit}&`,
        `/${path} (key page)`);
      if (!body || typeof body !== "object") return null;
      const page = new Map();
      // JSON promises no order; the walk needs RTDB's.
      for (const k of Object.keys(body).sort(compareKeys)) {
        if (body[k] === null || (from && k === String(after))) continue;
        if (page.size >= limit) break;
        page.set(k, toSdkShape(body[k]));
      }
      return page.size ? page : null;
    },

    async lastKey(path) {
      const body = await read(path, `orderBy=${quoted("$key")}&limitToLast=1&`, `/${path} (last key)`);
      if (!body || typeof body !== "object") return null;
      const keys = Object.keys(body).filter((k) => body[k] !== null).sort(compareKeys);
      return keys.length ? keys[keys.length - 1] : null;
    },
  };
}
