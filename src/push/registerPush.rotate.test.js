// A token the server pruned as dead must not be re-registered from the SDK's
// IndexedDB cache; it must be rotated.
import { describe, it, expect, vi, beforeEach } from "vitest";

const m = vi.hoisted(() => ({
  get: vi.fn(), runTransaction: vi.fn(), update: vi.fn(), remove: vi.fn(),
  getToken: vi.fn(), deleteToken: vi.fn(),
}));

vi.mock("firebase/database", () => ({
  get: m.get, ref: (_db, path) => ({ path }), runTransaction: m.runTransaction,
  update: m.update, remove: m.remove,
}));
vi.mock("firebase/messaging", () => ({
  getMessaging: () => ({}), getToken: m.getToken, deleteToken: m.deleteToken,
  isSupported: async () => true,
}));
vi.mock("../firebase", () => ({ database: {} }));
vi.mock("../utils/serverTime", () => ({ serverNowMs: () => 1000 }));
vi.mock("../device/deviceId", () => ({ getDeviceId: () => "dev1" }));
vi.mock("./pushConfig", async (orig) => ({ ...(await orig()), VAPID_PUBLIC_KEY: "vapid" }));

import { ensurePushRegistration } from "./registerPush";

const LAST = "marathon.push.lastToken";
let store;
let written;

beforeEach(() => {
  vi.clearAllMocks();
  store = {};
  written = null;
  vi.stubGlobal("localStorage", {
    getItem: (k) => (k in store ? store[k] : null),
    setItem: (k, v) => { store[k] = String(v); },
    removeItem: (k) => { delete store[k]; },
  });
  vi.stubGlobal("window", { Notification: { permission: "granted" }, PushManager: {} });
  vi.stubGlobal("Notification", { permission: "granted" });
  vi.stubGlobal("navigator", {
    userAgent: "Mozilla/5.0 Chrome",
    maxTouchPoints: 0,
    serviceWorker: { register: vi.fn(async () => ({})) },
  });
  m.update.mockResolvedValue();
  m.deleteToken.mockResolvedValue(true);
  m.runTransaction.mockImplementation(async (_r, fn) => { written = fn(null); });
});

const run = () => ensurePushRegistration({ uid: "u1", wanted: true });

describe("dead-token rotation", () => {
  it("first-ever registration: no rotation, token written, lastToken stored", async () => {
    m.get.mockResolvedValue({ exists: () => false });
    m.getToken.mockResolvedValue("tokA");
    const res = await run();
    expect(res.state).toBe("on");
    expect(m.deleteToken).not.toHaveBeenCalled();
    expect(written.token).toBe("tokA");
    expect(JSON.parse(store[LAST])).toEqual({ uid: "u1", tokenId: "dev1", token: "tokA" });
  });

  it("row exists: no rotation", async () => {
    store[LAST] = JSON.stringify({ uid: "u1", tokenId: "dev1", token: "tokA" });
    m.get.mockResolvedValue({ exists: () => true });
    m.getToken.mockResolvedValue("tokA");
    await run();
    expect(m.deleteToken).not.toHaveBeenCalled();
    expect(m.getToken).toHaveBeenCalledTimes(1);
  });

  it("row missing and lastToken matches: deletes, re-mints, writes the NEW token", async () => {
    store[LAST] = JSON.stringify({ uid: "u1", tokenId: "dev1", token: "tokA" });
    m.get.mockResolvedValue({ exists: () => false });
    m.getToken.mockResolvedValueOnce("tokA").mockResolvedValueOnce("tokB");
    const res = await run();
    expect(m.deleteToken).toHaveBeenCalledTimes(1);
    expect(m.getToken).toHaveBeenCalledTimes(2);
    expect(res.token).toBe("tokB");
    expect(written.token).toBe("tokB");
    expect(JSON.parse(store[LAST]).token).toBe("tokB");
  });

  it("row missing but lastToken is a different token: no rotation", async () => {
    store[LAST] = JSON.stringify({ uid: "u1", tokenId: "dev1", token: "tokOLD" });
    m.get.mockResolvedValue({ exists: () => false });
    m.getToken.mockResolvedValue("tokA");
    await run();
    expect(m.deleteToken).not.toHaveBeenCalled();
    expect(written.token).toBe("tokA");
  });

  it("browser already stuck before this fix (no lastToken, registered marker set, row missing): rotates", async () => {
    store["marathon.push.registered"] = "u1";
    m.get.mockResolvedValue({ exists: () => false });
    m.getToken.mockResolvedValueOnce("deadTok").mockResolvedValueOnce("freshTok");
    const res = await run();
    expect(res.state).toBe("on");
    expect(m.deleteToken).toHaveBeenCalledTimes(1);
    expect(written.token).toBe("freshTok");
  });

  it("re-mint after delete fails: returns ERROR and never re-writes the dead token", async () => {
    store["marathon.push.registered"] = "u1";
    m.get.mockResolvedValue({ exists: () => false });
    m.getToken.mockResolvedValueOnce("deadTok").mockRejectedValueOnce(new Error("subscribe failed"));
    const res = await run();
    expect(res.state).toBe("error");
    expect(m.runTransaction).not.toHaveBeenCalled();
  });

  it("get() throws: no rotation, registration still succeeds", async () => {
    store[LAST] = JSON.stringify({ uid: "u1", tokenId: "dev1", token: "tokA" });
    m.get.mockRejectedValue(new Error("offline"));
    m.getToken.mockResolvedValue("tokA");
    const res = await run();
    expect(res.state).toBe("on");
    expect(m.deleteToken).not.toHaveBeenCalled();
    expect(written.token).toBe("tokA");
  });
});
