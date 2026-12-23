// The change feed's second way in (feedRest.js): the same answers as the
// socket, in the same shapes, and nothing secret in what it says when it fails.
import { describe, test, expect, vi, afterEach } from "vitest";
import { createRestReader, toSdkShape, FEED_REST_TIMEOUT_MS } from "../feedRest";

const db = { app: { options: { databaseURL: "https://x.example/" } } };
const answer = (body, { ok = true, status = 200 } = {}) => ({ ok, status, text: async () => JSON.stringify(body) });
const reader = (fetchFn, more = {}) => createRestReader({ db, fetchFn, getIdToken: async () => "SECRET", ...more });
afterEach(() => vi.useRealTimers());

describe("the key page", () => {
  test("asks from the cursor for one extra, drops the cursor's own row, and answers in key order", async () => {
    const urls = [];
    const r = reader(async (u) => { urls.push(new URL(u)); return answer({ "-c": { k: 3 }, "-a": { k: 1 }, "-b": { k: 2 }, "-d": { k: 4 } }); });
    const page = await r.readKeyPage("mirror_changes", { after: "-a", limit: 2 });
    expect([...page.keys()]).toEqual(["-b", "-c"]);
    expect(urls[0].pathname).toBe("/mirror_changes.json");
    expect(urls[0].searchParams.get("orderBy")).toBe('"$key"');
    expect(urls[0].searchParams.get("startAt")).toBe('"-a"');
    expect(urls[0].searchParams.get("limitToFirst")).toBe("3");
  });
  test("no cursor: no bound and no extra; nothing there: null", async () => {
    const urls = [];
    const r = reader(async (u) => { urls.push(new URL(u)); return answer(null); });
    expect(await r.readKeyPage("mirror_changes", { limit: 2 })).toBe(null);
    expect(urls[0].searchParams.has("startAt")).toBe(false);
    expect(urls[0].searchParams.get("limitToFirst")).toBe("2");
    const own = reader(async () => answer({ "-a": { k: 1 } }));
    expect(await own.readKeyPage("mirror_changes", { after: "-a", limit: 2 })).toBe(null);
  });
  test("the newest key", async () => {
    expect(await reader(async () => answer({ "-z": 1 })).lastKey("mirror_changes")).toBe("-z");
    expect(await reader(async () => answer(null)).lastKey("mirror_changes")).toBe(null);
  });
});

describe("a value has the shape the SDK gives it", () => {
  test("arrays and holes follow the SDK's rule, not the REST API's", () => {
    // Keys 2,3,4: 4 < 2×3, so the SDK makes an array with empty slots (REST sends nulls in them).
    const holed = toSdkShape([null, null, "a", "b", "c"]);
    expect(Array.isArray(holed)).toBe(true);
    expect(0 in holed).toBe(false);
    expect(holed[2]).toBe("a");
    // Keys 1,3 of five: too sparse for the SDK, an object.
    expect(toSdkShape([null, "a", null, null, "b"])).toEqual({ 1: "a", 4: "b" });
    expect(toSdkShape({ 0: "a", 1: "b" })).toEqual(["a", "b"]);
    expect(toSdkShape({ "05": "a" })).toEqual({ "05": "a" });
    expect(toSdkShape({ 36: { qty: 1 }, "5_5": { qty: 0 } })).toEqual({ 36: { qty: 1 }, "5_5": { qty: 0 } });
    for (const v of [0, "", false, "x", null]) expect(toSdkShape(v)).toBe(v);
  });
  test("a row that is gone is null", async () => {
    expect(await reader(async () => answer(null)).readPath("products/p1")).toBe(null);
  });
});

describe("failing", () => {
  test("too slow is an ordinary timeout that names what was read, and the request is stopped", async () => {
    vi.useFakeTimers();
    let signal;
    const r = reader((_u, o) => { signal = o.signal; return new Promise(() => {}); });
    const seen = r.readKeyPage("mirror_changes", { after: "-a" }).catch((e) => e);
    await vi.advanceTimersByTimeAsync(FEED_REST_TIMEOUT_MS + 1);
    const err = await seen;
    expect(err.name).toBe("OfflineTimeoutError");
    expect(err.message).toMatch(/key page/);
    expect(signal.aborted).toBe(true);
  });
  test("a refusal says so, and is NOT worded as a permission_denied that would drop a leg", async () => {
    const err = await reader(async () => answer({ error: "Auth token is expired" }, { ok: false, status: 401 })).readPath("orders/1").catch((e) => e);
    expect(err).toMatchObject({ name: "FeedRestError", refused: true });
    expect(`${err.code ?? ""} ${err.message}`).not.toMatch(/permission[_ ]denied/i);
  });
  test("the sign-in token is never in an error", async () => {
    const err = await reader(async (u) => { throw new TypeError(`Failed to fetch ${u}`); }).readPath("products/p1").catch((e) => e);
    expect(err).toMatchObject({ name: "FeedRestError", refused: false });
    expect(String(err.stack)).not.toContain("SECRET");
  });
  test("nobody signed in, or no way to ask: no request at all", async () => {
    const f = vi.fn();
    expect((await reader(f, { getIdToken: async () => null }).readPath("a").catch((e) => e)).name).toBe("FeedRestError");
    expect(f).not.toHaveBeenCalled();
    expect(createRestReader({ db, fetchFn: f })).toBe(null);
  });
  test("what it read is counted", async () => {
    const onBytes = vi.fn();
    await reader(async () => answer({ a: 1 }), { onBytes }).readPath("products/p1");
    expect(onBytes).toHaveBeenCalledWith('{"a":1}'.length);
  });
});
