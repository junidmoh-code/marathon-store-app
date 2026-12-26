// The page's side of the Face ID / fingerprint lock. The rules themselves are tested by mobile-sky/scripts/test-unlock.sh.
import { afterEach, describe, expect, it, vi } from "vitest";
import React from "react";
import { act, create } from "react-test-renderer";

globalThis.window ||= globalThis;
const fresh = async () => {
  vi.resetModules();
  const m = await import("./phoneUnlock.js");
  const { default: Row } = await import("./PhoneUnlockRow.jsx");
  return { ...m, Row };
};
const shell = () => { const sent = []; window.skyLock = { postMessage: (s) => sent.push(JSON.parse(s)) }; return sent; };
afterEach(() => { delete window.skyLock; delete window.webkit; delete window.skyLockTell; });

describe("in a browser", () => {
  it("shows nothing, sends nothing and leaves nothing on the page", async () => {
    const { tellPhoneWhoIsIn, askPhoneUnlock, Row } = await fresh();
    tellPhoneWhoIsIn("A", () => { throw new Error("never"); });
    askPhoneUnlock(true);
    expect(window.skyLockTell).toBeUndefined();
    let r; act(() => { r = create(<Row />); });
    expect(r.toJSON()).toBeNull();
  });
});

describe("in the phone app", () => {
  it("says who is in, by either phone's bridge", async () => {
    const { tellPhoneWhoIsIn } = await fresh();
    const android = shell();
    tellPhoneWhoIsIn("A", () => {}); tellPhoneWhoIsIn(null, () => {});
    expect(android).toEqual([{ user: "A" }, { user: null }]);
    delete window.skyLock;
    const ios = []; window.webkit = { messageHandlers: { skyLock: { postMessage: (s) => ios.push(s) } } };
    tellPhoneWhoIsIn("B", () => {});
    expect(ios).toEqual(['{"user":"B"}']);
  });

  it("shows the switch only when the phone names what it has; a tap only asks", async () => {
    const { tellPhoneWhoIsIn, Row } = await fresh();
    const sent = shell();
    tellPhoneWhoIsIn("A", () => {});
    let r; act(() => { r = create(<Row />); });
    act(() => window.skyLockTell({ name: "", on: false, signOut: false }));
    expect(r.toJSON()).toBeNull();
    act(() => window.skyLockTell({ name: "Touch ID", on: true, signOut: false }));
    const sw = r.root.findByProps({ role: "switch" });
    expect([sw.props["aria-label"], sw.props["aria-checked"]]).toEqual(["Unlock with Touch ID", true]);
    act(() => sw.props.onClick());
    expect(sent.at(-1)).toEqual({ on: false });
    expect(r.root.findByProps({ role: "switch" }).props["aria-checked"]).toBe(true);
  });

  it("signs out when the phone says the unlock was refused, with the newest sign-out", async () => {
    const { tellPhoneWhoIsIn } = await fresh();
    shell();
    const old = vi.fn(), now = vi.fn();
    tellPhoneWhoIsIn("A", old); tellPhoneWhoIsIn("A", now);
    window.skyLockTell({ name: "Face ID", on: true, signOut: true });
    expect([old.mock.calls.length, now.mock.calls.length]).toEqual([0, 1]);
  });
});
