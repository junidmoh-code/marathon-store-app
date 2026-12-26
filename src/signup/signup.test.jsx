// The sign-up screens, the switch being off, and the look-only page. No firebase: every module that names it is a stand-in.
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { create, act } from "react-test-renderer";
import { readFileSync } from "node:fs";

const h = vi.hoisted(() => ({ calls: [], answer: () => ({}), user: null, reads: [] }));
vi.mock("../firebase", () => ({ auth: {}, database: {}, functions: {}, storage: {} }));
vi.mock("firebase/auth", () => ({ onAuthStateChanged: (_a, cb) => { cb(h.user); return () => {}; }, onIdTokenChanged: () => () => {}, signInAnonymously: vi.fn(), signInWithCustomToken: vi.fn(), signInWithEmailAndPassword: vi.fn(), signOut: vi.fn() }));
vi.mock("firebase/database", () => ({ ref: (_d, p) => p, onValue: (p) => { h.reads.push(p); return () => {}; }, set: vi.fn(), get: vi.fn() }));
vi.mock("firebase/functions", () => ({ httpsCallable: (_f, name) => async (data) => { h.calls.push({ name, data }); return { data: h.answer(data) }; } }));

import { SIGNUP_ON } from "./switch.js";
import SignUp, { SAY, sayWhy } from "./SignUp.jsx";
import SignUpDoor from "./SignUpDoor.jsx";
import SignUpLook from "./SignUpLook.jsx";
import Login from "../components/Login.jsx";

let tree;
const show = async (el) => { await act(async () => { tree = create(el, { createNodeMock: () => ({ focus() {} }) }); }); return tree; };
const text = (n = tree.toJSON()) => (n == null ? "" : typeof n === "string" ? n : Array.isArray(n) ? n.map((x) => text(x)).join(" ") : text(n.children || []));
const button = (t) => tree.root.findAllByType("button").find((b) => text(b.props.children) === t || [b.props.children].flat().join("") === t);
const tap = async (t) => { const b = button(t); expect(b, `button ${t}`).toBeTruthy(); await act(async () => { if (b.props.onClick) await b.props.onClick(); else await tree.root.findByType("form").props.onSubmit({ preventDefault() {} }); }); };
const type = async (name, value) => { await act(async () => { await tree.root.findByProps({ name }).props.onChange({ target: { value } }); }); };
const memory = (t = null) => ({ get: () => t, set: (x) => { t = x; }, clear: () => { t = null; } });
beforeEach(() => { h.calls = []; h.reads = []; h.user = null; h.answer = () => ({}); });
afterEach(() => { act(() => tree?.unmount()); tree = null; vi.useRealTimers(); vi.unstubAllGlobals(); });

describe("the switch is off", () => {
  it("is off", () => expect(SIGNUP_ON).toBe(false));
  it("AuthGate shows today's sign-in screen, and nothing is called or read", async () => {
    vi.stubGlobal("window", { location: { hash: "", search: "", pathname: "/" }, addEventListener() {}, removeEventListener() {}, matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }) });
    const { default: AuthGate } = await import("../components/AuthGate.jsx");
    await show(<AuthGate renderTv={() => null}><p>the app</p></AuthGate>);
    expect(tree.root.findAllByType(Login)).toHaveLength(1);
    expect(tree.root.findAllByProps({ "data-testid": "signup" })).toHaveLength(0);
    expect(text()).not.toMatch(/the app|Create an account|WhatsApp/);
    expect(h.calls).toEqual([]); expect(h.reads.filter((p) => /signup/.test(String(p)))).toEqual([]);
  });
});

describe("the screens", () => {
  it("create: name and number go to the server, then the code, then only the waiting screen", async () => {
    const t = memory(); h.answer = (d) => (d.action === "create" ? { ok: true, requestId: "r1", waitSeconds: 60 } : d.action === "check" ? { ok: true, state: "waiting", ticket: "t1" } : { ok: true, state: "waiting" });
    const call = async (d) => { h.calls.push(d); return h.answer(d); };
    await show(<SignUp call={call} tickets={t} />);
    await tap("Create an account"); await type("name", "Made Up"); await type("tel", "082 000 0001"); await tap("Send the code");
    expect(h.calls).toEqual([{ action: "create", name: "Made Up", number: "082 000 0001" }]);
    const box = tree.root.findByProps({ name: "one-time-code" }).props;
    expect([box.autoComplete, box.inputMode, box.maxLength]).toEqual(["one-time-code", "numeric", 6]);
    expect(button("New code in 60 s").props.disabled).toBe(true);
    await type("one-time-code", "123 456");
    expect(h.calls[1]).toEqual({ action: "check", number: "082 000 0001", requestId: "r1", code: "123456" });
    expect(tree.root.findByProps({ "data-testid": "signup" }).props["data-at"]).toBe("waiting"); expect(t.get()).toBe("t1");
    expect(tree.root.findAllByType("button")).toHaveLength(1); expect(tree.root.findAllByType("input")).toHaveLength(0);
  });
  it("a new code can be asked when the minute is over, and not before", async () => {
    vi.useFakeTimers(); const call = async (d) => { h.calls.push(d); return { ok: true, requestId: "r", waitSeconds: 60 }; };
    await show(<SignUp call={call} tickets={memory()} />); await tap("Log in"); await type("tel", "0820000001"); await tap("Send the code");
    for (let i = 0; i < 59; i++) await act(async () => { vi.advanceTimersByTime(1000); });
    expect(button("New code in 1 s").props.disabled).toBe(true);
    await act(async () => { vi.advanceTimersByTime(1000); });
    await tap("Send a new code"); expect(h.calls.map((c) => c.action)).toEqual(["login", "login"]); expect(text()).toContain("A new code is on its way.");
  });
  it("every refusal is told in words, and the person stays where they are", async () => {
    let r; await show(<SignUp call={async () => r} tickets={memory()} />); await tap("Log in");
    for (const reason of ["bad_number", "no_account", "daily_limit", "caller_limit", "locked", "busy", "send_failed", "off"]) { r = { ok: false, reason }; await tap("Send the code"); expect(text()).toContain(SAY[reason]); expect(tree.root.findAllByProps({ name: "one-time-code" })).toHaveLength(0); }
    expect(sayWhy({ reason: "wrong", left: 1 })).toMatch(/1 try left/); expect(sayWhy({ reason: "wait", waitSeconds: 9 })).toMatch(/9 seconds/); expect(sayWhy({})).toMatch(/did not work/);
  });
  it("a phone that waits opens on the waiting screen; a ticket the server does not know goes back to the start", async () => {
    await show(<SignUp call={async () => ({ ok: true, state: "waiting" })} tickets={memory("t")} />);
    expect(text()).toContain("Waiting for approval"); expect(text()).not.toContain("Create an account"); act(() => tree.unmount());
    const t = memory("old"); await show(<SignUp call={async () => ({ ok: true, state: "none" })} tickets={t} />);
    expect(text()).toContain("Get started"); expect(t.get()).toBe(null);
  });
  it("no answer of the server opens anything but the waiting screen", async () => {
    for (const state of ["approved", "admin", undefined]) { await show(<SignUp call={async () => ({ ok: true, state })} tickets={memory("t")} />); expect(tree.root.findByProps({ "data-testid": "signup" }).props["data-at"]).toBe("waiting"); act(() => tree.unmount()); }
  });
  it("switched on, today's sign-in is one tap away and unchanged, and the one call is signUp", async () => {
    h.answer = () => ({ ok: false, reason: "off" });
    await show(<SignUpDoor />); await tap("Staff sign-in with a PIN"); expect(tree.root.findAllByType(Login)).toHaveLength(1);
    await tap("Back"); await tap("Log in"); await tap("Send the code"); expect(h.calls.map((c) => c.name)).toEqual(["signUp"]);
  });
});

describe("the look-only page", () => {
  it("shows every screen, says sign-up is off, and sends and keeps nothing", async () => {
    const put = vi.fn(), had = globalThis.localStorage; vi.stubGlobal("localStorage", { getItem: () => null, setItem: put, removeItem: put }); vi.stubGlobal("fetch", put);
    await show(<SignUpLook />); expect(text()).toContain("Sign-up is not switched on yet");
    await tap("Create an account"); await type("name", "Made Up"); await type("tel", "0820000001"); await tap("Send the code"); await type("one-time-code", "123456"); expect(text()).toContain("Waiting for approval");
    await tap("Log out"); await tap("The code"); await tap("Waiting"); await tap("Show night");
    expect(put).not.toHaveBeenCalled(); expect(h.calls).toEqual([]); expect(h.reads).toEqual([]);
    vi.unstubAllGlobals(); expect(globalThis.localStorage).toBe(had);
  });
  it("nothing it is made of names firebase", () => {
    for (const f of ["src/signup/SignUpLook.jsx", "src/signup/SignUp.jsx", "src/theme/skin.js", "scripts/signup-look/main.jsx"]) expect(readFileSync(f, "utf8")).not.toMatch(/from "[^"]*firebase/);
  });
});
