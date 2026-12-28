// The phone app must not wait for Google's pop-up helper at the start; the website keeps getAuth() as it was.
import { afterEach, describe, expect, it, vi } from "vitest";
const getAuth = vi.fn(() => ({ from: "getAuth" })), initializeAuth = vi.fn(() => ({ from: "initializeAuth" }));
vi.mock("firebase/auth", () => ({ getAuth, initializeAuth, indexedDBLocalPersistence: "idb", browserLocalPersistence: "local", browserSessionPersistence: "session", GoogleAuthProvider: class {} }));
vi.mock("firebase/app", () => ({ initializeApp: () => ({}) }));
vi.mock("firebase/database", () => ({ getDatabase: () => ({}) }));
vi.mock("firebase/functions", () => ({ getFunctions: () => ({}) }));
vi.mock("firebase/storage", () => ({ getStorage: () => ({}) }));
const load = async (userAgent) => { vi.resetModules(); getAuth.mockClear(); initializeAuth.mockClear(); vi.stubGlobal("navigator", { userAgent }); return import("./firebase.js"); };
afterEach(() => vi.unstubAllGlobals());
describe("sign-in at the start", () => {
  it("phone app: no pop-up helper, the same places to keep a sign-in", async () => {
    const m = await load("Mozilla/5.0 (iPhone) MarathonSkyApp/1.0.0");
    expect(m.auth.from).toBe("initializeAuth"); expect(getAuth).not.toHaveBeenCalled();
    const o = initializeAuth.mock.calls[0][1];
    expect(o.popupRedirectResolver).toBeUndefined(); expect(o.persistence).toEqual(["idb", "local", "session"]);
  });
  it("website: getAuth() as before", async () => {
    const m = await load("Mozilla/5.0 (iPhone) Safari/604.1");
    expect(m.auth.from).toBe("getAuth"); expect(initializeAuth).not.toHaveBeenCalled();
  });
});
