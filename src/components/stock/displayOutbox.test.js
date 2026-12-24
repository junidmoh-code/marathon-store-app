import { describe, it, expect, beforeEach, vi } from "vitest";

// A device: a localStorage and a window that fires "online". Set up BEFORE the
// module loads, because it listens for "online" at load.
const mem = new Map();
globalThis.localStorage = { getItem: (k) => (mem.has(k) ? mem.get(k) : null), setItem: (k, v) => mem.set(k, String(v)), removeItem: (k) => mem.delete(k) };
globalThis.window = globalThis.window || new EventTarget();
const {
  enqueueDisplayWrite, setOutboxSender, subscribeOutbox, onOutboxReject, onOutboxSent,
  kickOutbox, outboxCount, outboxEntries, isRetryable, OUTBOX_KEY, _resetOutboxForTests, setOutboxUidSource,
} = await import("./displayOutbox");

const flush = () => new Promise((r) => setTimeout(r, 0));
let online = true;
Object.defineProperty(globalThis.navigator, "onLine", { configurable: true, get: () => online });

beforeEach(() => { _resetOutboxForTests(); online = true; setOutboxUidSource(() => "u-a"); });

describe("display check outbox", () => {
  it("offline: the write waits on the device, then sends when signal returns", async () => {
    online = false;
    const sender = vi.fn(async () => (online ? { ok: true } : { ok: false, message: "Client is offline." }));
    const counts = []; subscribeOutbox((n) => counts.push(n));
    const sent = vi.fn(); onOutboxSent(sent);
    setOutboxSender(sender);
    enqueueDisplayWrite({ kind: "register", store: "marathon-pe", productId: "p1", size: "9" });
    await flush();
    expect(outboxCount()).toBe(1);                                  // kept, not dropped
    expect(JSON.parse(localStorage.getItem(OUTBOX_KEY))).toHaveLength(1);   // survives a reload
    online = true;
    window.dispatchEvent(new Event("online"));
    await flush(); await flush();
    expect(outboxCount()).toBe(0);
    expect(sent).toHaveBeenCalledTimes(1);
    expect(sender.mock.calls.at(-1)[0]).toMatchObject({ productId: "p1", size: "9" });
    expect(counts.at(-1)).toBe(0);
  });

  it("a refusal is dropped and reported, so the screen can undo it", async () => {
    const rejected = vi.fn(); onOutboxReject(rejected);
    setOutboxSender(async () => ({ ok: false, message: "That display record no longer exists" }));
    enqueueDisplayWrite({ kind: "close", store: "trophy", row: { rowId: "r1" } });
    await flush(); await flush();
    expect(outboxCount()).toBe(0);
    expect(rejected).toHaveBeenCalledWith(expect.objectContaining({ kind: "close" }), "That display record no longer exists");
  });

  it("sends in order, and a saved-with-warning counts as saved", async () => {
    const order = [];
    setOutboxSender(async (e) => { order.push(e.productId); return e.productId === "a" ? { ok: false, warning: "re-check failed" } : { ok: true }; });
    enqueueDisplayWrite({ kind: "register", productId: "a" });
    enqueueDisplayWrite({ kind: "register", productId: "b" });
    await flush(); await flush(); await flush();
    expect(order).toEqual(["a", "b"]);
    expect(outboxEntries()).toEqual([]);
  });

  it("nothing sends without a sender (screen closed); it goes when the screen opens", async () => {
    enqueueDisplayWrite({ kind: "register", productId: "x" });
    await kickOutbox();
    expect(outboxCount()).toBe(1);
    const s = vi.fn(async () => ({ ok: true }));
    setOutboxSender(s);
    await flush(); await flush();
    expect(s).toHaveBeenCalledTimes(1);
  });

  it("network-shaped failures are retryable; refusals are not", () => {
    expect(isRetryable({ message: "the display records could not be read (x)" }, true)).toBe(true);
    expect(isRetryable({ message: "timed out" }, true)).toBe(true);
    expect(isRetryable({ message: "Refused" }, false)).toBe(true);
    expect(isRetryable({ message: "Refused" }, true)).toBe(false);
  });

  it("an entry queued by one account is never sent by another", async () => {
    enqueueDisplayWrite({ kind: "register", productId: "pa" });
    setOutboxUidSource(() => "u-b");
    const s = vi.fn(async () => ({ ok: true }));
    setOutboxSender(s);
    await flush(); await flush();
    expect(s).not.toHaveBeenCalled();
    expect(outboxCount()).toBe(1);
    setOutboxUidSource(() => "u-a");
    await kickOutbox(); await flush();
    expect(s).toHaveBeenCalledTimes(1);
  });

  it("another tab's entry is not overwritten by this tab's save", () => {
    localStorage.setItem(OUTBOX_KEY, JSON.stringify([{ id: "other-tab", kind: "register", uid: "u-z" }]));
    enqueueDisplayWrite({ kind: "register", productId: "mine" });
    expect(JSON.parse(localStorage.getItem(OUTBOX_KEY)).map((e) => e.id)).toContain("other-tab");
  });
});

describe("outbox merge (CodeRabbit #1140)", () => {
  beforeEach(() => { _resetOutboxForTests(); setOutboxUidSource(() => "u-a"); });
  it("another tab's entry and ours both survive; only ours is sent here", async () => {
    enqueueDisplayWrite({ kind: "register", productId: "mine" });
    // the other tab reads fresh and appends its own entry
    const fresh = JSON.parse(localStorage.getItem(OUTBOX_KEY));
    localStorage.setItem(OUTBOX_KEY, JSON.stringify([...fresh, { id: "theirs", kind: "register", uid: "u-z" }]));
    window.dispatchEvent(Object.assign(new Event("storage"), { key: OUTBOX_KEY }));
    expect(JSON.parse(localStorage.getItem(OUTBOX_KEY))).toHaveLength(2);
    const s = vi.fn(async () => ({ ok: true }));
    setOutboxSender(s);
    await flush(); await flush();
    expect(s).toHaveBeenCalledTimes(1);                         // only ours; theirs is u-z's
    expect(JSON.parse(localStorage.getItem(OUTBOX_KEY)).map((e) => e.id)).toEqual(["theirs"]);
  });
});

describe("two tabs (review of #1141)", () => {
  beforeEach(() => { _resetOutboxForTests(); setOutboxUidSource(() => "u-a"); });
  it("an entry another tab already sent is NOT resurrected or resent here", async () => {
    enqueueDisplayWrite({ kind: "close", productId: "x" });       // stored, this tab holds it too
    const s = vi.fn(async () => ({ ok: true }));
    // the other tab sends it and removes it from storage
    localStorage.setItem(OUTBOX_KEY, JSON.stringify([]));
    window.dispatchEvent(Object.assign(new Event("storage"), { key: OUTBOX_KEY }));
    expect(JSON.parse(localStorage.getItem(OUTBOX_KEY))).toEqual([]);   // no ping-pong write-back
    setOutboxSender(s);
    await flush(); await flush();
    expect(s).not.toHaveBeenCalled();
    expect(outboxCount()).toBe(0);
  });
});
