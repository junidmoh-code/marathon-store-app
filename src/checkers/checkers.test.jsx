// The stores' checkers' sign-in: ordinary staff sign-in makes the same calls as before; the checkers' name and PIN ask it nothing. The values here are made up.
import { chmodSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"; import { spawnSync } from "node:child_process"; import { tmpdir } from "node:os"; import { act, create } from "react-test-renderer";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { doorHash } from "./open.js";
const signIn = vi.fn(async () => ({})), offline = vi.fn();
vi.mock("firebase/database", () => ({ goOffline: (...a) => offline(...a) }));
vi.mock("firebase/auth", () => ({ signInWithEmailAndPassword: (...a) => signIn(...a) }));
vi.mock("../components/PrivacyLink.jsx", () => ({ PrivacyLink: () => null }));
vi.mock("../firebase", () => ({ auth: { name: "the live auth" }, database: { name: "the live database" } }));
const NAME = "trial_door", PIN = "4826", DOOR = `s1.${doorHash(NAME, PIN, "s1")}`;
const SHELL = "Mozilla/5.0 MarathonSkyApp/1.0", kept = new Map(), replace = vi.fn(); let tree;
const agent = (userAgent) => vi.stubGlobal("navigator", { userAgent });
async function open(on) { vi.resetModules(); vi.stubGlobal("__SKY_CHECKERS__", on ? DOOR : ""); const { default: Login } = await import("../components/Login.jsx"); act(() => { tree = create(<Login />, { createNodeMock: () => ({ focus() {} }) }); }); }
async function sign(name, pin) {
  act(() => { const [u, p] = tree.root.findAllByType("input"); u.props.onChange({ target: { value: name } }); p.props.onChange({ target: { value: pin } }); });
  await act(async () => { tree.root.findByType("form").props.onSubmit({ preventDefault() {} }); await new Promise((r) => setTimeout(r, 250)); });
}
const words = () => JSON.stringify(tree.toJSON());
beforeEach(() => { signIn.mockClear(); offline.mockReset(); replace.mockClear(); kept.clear(); agent(SHELL); vi.stubGlobal("window", { matchMedia: () => ({ matches: false }), sessionStorage: { setItem: (k, v) => kept.set(k, v) }, location: { replace } }); });
afterEach(() => vi.unstubAllGlobals());

describe("the checkers' sign-in", () => {
  for (const on of [false, true]) it(`ordinary staff: one call, the same as always (checkers ${on ? "on" : "off"})`, async () => {
    await open(on); await sign(" Thandi ", "1234");
    expect(signIn.mock.calls).toEqual([[{ name: "the live auth" }, "thandi@marathon.internal", "pin-1234"]]);
    expect(kept.size + replace.mock.calls.length + offline.mock.calls.length).toBe(0);   // and its live connection is left alone
  });
  it("the checkers' name with a wrong PIN, or their PIN with another name, is an ordinary sign-in and opens nothing", async () => {
    await open(true); await sign(NAME, "1234"); await sign("thandi", PIN);
    expect(signIn.mock.calls.map((c) => c.slice(1))).toEqual([[`${NAME}@marathon.internal`, "pin-1234"], ["thandi@marathon.internal", `pin-${PIN}`]]); expect(kept.size + replace.mock.calls.length + offline.mock.calls.length).toBe(0);
  });
  it("in a build without it, or in a browser, the name is an ordinary name", async () => {
    await open(false); await sign(NAME, PIN); expect(signIn).toHaveBeenCalledTimes(1); expect(kept.size + replace.mock.calls.length).toBe(0);
    agent("Mozilla/5.0 Safari");
    await open(true); await sign(NAME, PIN); expect(signIn).toHaveBeenCalledTimes(2); expect(kept.size + replace.mock.calls.length).toBe(0);
  });
  it("the right PIN marks the visit and replaces the page, and the server is asked nothing", async () => {
    await open(true); await sign("Trial_Door ", PIN);
    expect(replace.mock.calls).toEqual([["/checkers/index.html"]]); expect(kept.get("marathon.checkers")).toBe("1"); expect(signIn).not.toHaveBeenCalled();
  });
  it("the right PIN cuts the live connection first, then changes the page; if the cut fails the page still changes", async () => {
    await open(true); await sign(NAME, PIN);
    expect(offline.mock.calls).toEqual([[{ name: "the live database" }]]); expect(offline.mock.invocationCallOrder[0]).toBeLessThan(replace.mock.invocationCallOrder[0]);
    replace.mockClear(); offline.mockImplementation(() => { throw new Error("no"); });
    await open(true); await sign(NAME, PIN); expect(replace.mock.calls).toEqual([["/checkers/index.html"]]); expect(signIn).not.toHaveBeenCalled();
  });
  it("only the phone apps' build script switches it on, with a hash from the private file", () => {
    expect(readFileSync("vite.config.js", "utf8")).toContain('__SKY_CHECKERS__: JSON.stringify(process.env.SKY_CHECKERS || "")');
    expect(readFileSync("mobile-sky/scripts/build-web.sh", "utf8")).toContain('SKY_CHECKERS="$DOOR" npx vite build');
    expect(readFileSync("package.json", "utf8")).not.toContain("SKY_CHECKERS");
  });
  it("the build is given a hash, never the values; no file = nothing, said by exit 3; a file others can read is refused", () => {
    const dir = mkdtempSync(`${tmpdir()}/door-`), file = `${dir}/c.json`, run = () => spawnSync("node", ["mobile-sky/checkers/door.mjs"], { env: { ...process.env, CHECKERS_FILE: file }, encoding: "utf8" });
    expect(run()).toMatchObject({ status: 3, stdout: "" });
    writeFileSync(file, JSON.stringify({ username: NAME, pin: PIN }), { mode: 0o600 }); const { status, stdout } = run(), [salt, hash] = stdout.trim().split(".");
    expect(status).toBe(0); expect(hash).toBe(doorHash(NAME, PIN, salt)); expect(stdout).not.toContain(NAME);
    chmodSync(file, 0o644); expect(run().status).toBe(1); rmSync(dir, { recursive: true });
  });
});

describe("the page's wall", () => {
  const wall = readFileSync("mobile-sky/checkers/wall.js", "utf8");
  const run = ({ mark, ua = SHELL }) => {
    const kept = new Map(mark ? [["marathon.checkers", "1"]] : []), replace = vi.fn(), asked = vi.fn(async () => "own file"), opened = vi.fn();
    const store = { getItem: (k) => kept.get(k) ?? null, removeItem: (k) => kept.delete(k) }, listen = {};
    const loc = { href: "https://app.local/checkers/index.html", protocol: "https:", host: "app.local", replace };
    const win = { addEventListener() {}, sessionStorage: store, localStorage: { getItem: () => "a real person's" }, indexedDB: {}, caches: {}, fetch: asked, open: opened };
    let threw = null; try { new Function("window", "navigator", "location", "document", wall)(win, { userAgent: ua }, loc, { addEventListener: (k, f) => { listen[k] = f; }, getElementById: () => null }); } catch (e) { threw = e; }
    return { win, replace, asked, opened, listen, threw, kept };
  };
  it("without the sign-in's mark, or outside the phone app, it goes to the normal sign-in and stops", () => {
    for (const o of [{ mark: false }, { mark: true, ua: "Safari" }]) { const r = run(o); expect(r.threw).toBeTruthy(); expect(r.win.__stopped).toBe(true); expect(r.replace).toHaveBeenCalledWith("/"); }
  });
  it("sees none of the phone's storage, asks nothing outside, and leaves no mark", async () => {
    const r = run({ mark: true }); expect(r.threw).toBe(null); expect(r.win.localStorage.getItem("x")).toBe(null); expect(r.win.indexedDB).toBe(undefined); expect(r.win.caches).toBe(undefined);
    await expect(r.win.fetch("https://example.com/x")).rejects.toThrow("made-up shop"); expect(r.asked).not.toHaveBeenCalled(); await expect(r.win.fetch("/version.json")).resolves.toBe("own file");
    expect(r.win.open("https://example.com")).toBe(null); expect(r.opened).not.toHaveBeenCalled();
    const stop = vi.fn(); r.listen.click({ target: { closest: () => ({ href: "tel:0" }) }, preventDefault: stop }); expect(stop).toHaveBeenCalled();
    r.win.__leaveCheckers(); expect(r.kept.size).toBe(0); expect(r.replace).toHaveBeenCalledWith("/");
  });
  it("the phone's Face ID lock is told that nobody is signed in, and never to turn on", async () => {
    const sent = [], said = []; vi.stubGlobal("window", { skyLock: { postMessage: (m) => sent.push(JSON.parse(m)) }, __checkersNote: (w) => said.push(w) });
    const m = await import("../../mobile-sky/checkers/phoneUnlock.js"); m.tellPhoneWhoIsIn("qa-super", () => {}); m.askPhoneUnlock(true);
    expect(sent).toEqual([{ user: null }]); expect(said[0]).toContain("staff account");
  });
});
