// The guards around today's AI Studio save handlers on P23 (notes/P23-studio-use-guards.txt, S145L's review).
// The lifted makers are replaced by recorders: these tests check what the screen hands them and when it does not
// call them at all. Nothing here reaches a server; studio.use is switched on only inside this file's fake.
import { beforeEach, describe, expect, it, vi } from "vitest";

const S = vi.hoisted(() => ({ on: true, made: [], answer: true, gate: null }));
vi.mock("../../components/shopify/MediaStrip.engine.jsx", () => ({
  makeAiReplace: (deps) => { S.made.push(["replace", deps]); return (...a) => { S.made.push(["replace-call", a]); return S.gate || S.answer; }; },
  makeAiAdd: (deps) => { S.made.push(["add", deps]); return (...a) => { S.made.push(["add-call", a]); return S.gate || S.answer; }; },
}));
vi.mock("./P23-publish.jsx", () => ({ mayWrite: (k) => S.on && k === "studio.use" }));

import { GONE, FIRST_VIDEO, otherStore, replaceWarning, studioSaves } from "./P23-publish-studio-use.js";

const A = { id: "a", type: "photo", url: "https://x/a.jpg" }, B = { id: "b", type: "photo", url: "https://x/b.jpg" }, V = { id: "v", type: "video", url: "https://x/v.mp4" };
const makeM = (over = {}) => ({
  canGenerate: true, items: [A, B], selected: B, busy: false, uploading: false,
  write: vi.fn(), commit: vi.fn(), nodeRef: { current: {} }, setBusy: vi.fn(), setSel: vi.fn(), setErr: vi.fn(), ...over,
});
const saves = (M, over = {}) => studioSaves({ M, product: { id: "p1" }, storeNow: () => "marathon", storeLoaded: "marathon", aim: () => null, holdRef: { current: false }, ...over });
const calls = (kind) => S.made.filter((x) => x[0] === kind).map((x) => x[1]);

beforeEach(() => { Object.assign(S, { on: true, made: [], answer: true, gate: null }); });

describe("AI Studio save on P23: the guards", () => {
  it("1: both handlers are made from the ONE strip engine call of this drawing", () => {
    const M = makeM();
    saves(M);
    const [rep] = calls("replace"), [add] = calls("add");
    expect(rep.write).toBe(M.write);
    expect(rep.items).toBe(M.items);
    expect(add.commit).toBe(M.commit);
    expect(add.nodeRef).toBe(M.nodeRef);
    expect(add.setBusy).toBe(M.setBusy);
    expect(add.setErr).toBe(M.setErr);
    expect(add.setSel).toBe(M.setSel);
    expect(add.selected).toBe(B);
  });

  it("2, 3: url and sha256 go on untouched; replace takes the card's sourceUrl, not the selection", async () => {
    const M = makeM({ selected: B });
    const h = saves(M);
    expect(await h.onReplace("https://up/new.jpg", A.url, { sha256: "abc" })).toBe(true);
    expect(calls("replace-call")[0]).toEqual(["https://up/new.jpg", A.url, { sha256: "abc" }]);
    expect(await h.onAdd("https://up/new2.jpg", { sha256: "def" })).toBe(true);
    expect(calls("add-call")[0]).toEqual(["https://up/new2.jpg", { sha256: "def" }]);
  });

  it("4: no selection, a video selected, or no canGenerate → no handlers, so nothing can be added", () => {
    expect(saves(makeM({ selected: null }))).toEqual({});
    expect(saves(makeM({ items: [A, V], selected: V }))).toEqual({});
    expect(saves(makeM({ canGenerate: false }))).toEqual({});
    expect(calls("add")).toEqual([]);
  });

  it("5: a second tap while the first is on its way is refused at once; busy or uploading refuses too", async () => {
    let done;
    S.gate = new Promise((r) => { done = r; });
    const h = saves(makeM());
    const first = h.onAdd("https://up/1.jpg", {});
    expect(await h.onAdd("https://up/2.jpg", {})).toBe(false);
    expect(await h.onReplace("https://up/3.jpg", A.url, {})).toBe(false);
    done(true);
    expect(await first).toBe(true);
    expect(calls("add-call").length).toBe(1);
    expect(await saves(makeM({ busy: true })).onAdd("u", {})).toBe(false);
    expect(await saves(makeM({ uploading: true })).onAdd("u", {})).toBe(false);
    expect(calls("add-call").length).toBe(1);
  });

  it("6: only the answer true means saved; a throw becomes the strip's error", async () => {
    for (const a of [false, undefined, "yes", 1, null]) { S.answer = a; expect(await saves(makeM()).onAdd("u", {})).toBe(false); }
    S.answer = true;
    expect(await saves(makeM()).onAdd("u", {})).toBe(true);
    const M = makeM();
    S.gate = Promise.reject(new Error("upload broke"));
    expect(await saves(M).onAdd("u", {})).toBe(false);
    expect(M.setErr).toHaveBeenCalledWith("upload broke");
  });

  it("7: the store is read at save time; another store than the one opened from saves nothing", async () => {
    let now = "marathon";
    const M = makeM();
    const h = saves(M, { storeNow: () => now, storeLoaded: "marathon" });
    now = "concrete";
    expect(await h.onAdd("u", {})).toBe(false);
    expect(M.setErr).toHaveBeenCalledWith(otherStore("marathon"));
    expect(calls("add-call")).toEqual([]);
    const M2 = makeM();
    expect(await saves(M2, { aim: () => "Busy with the other shop." }).onAdd("u", {})).toBe(false);
    expect(M2.setErr).toHaveBeenCalledWith("Busy with the other shop.");
  });

  it("8: the words before Replace", () => {
    expect(replaceWarning({ isPrimary: true, store: "marathon", live: false })).toBe("Replacing the first photo changes the main photo, and the product's photo in the app too.");
    expect(replaceWarning({ isPrimary: true, store: "concrete", live: false })).toBe("Replacing the first photo changes the main photo.");
    expect(replaceWarning({ isPrimary: false, store: "marathon", live: true })).toBe("This product is live: the new photo goes to Shopify at the next sync.");
    expect(replaceWarning({ isPrimary: true, store: "marathon", live: true })).toMatch(/main photo.*app too\. This product is live/);
    expect(replaceWarning({ isPrimary: false, store: "marathon", live: false })).toBe(null);
  });

  it("9: the photo it came from is gone → a message, nothing written; a list that would start with a video too", async () => {
    const M = makeM({ items: [B] });
    expect(await saves(M).onReplace("u", A.url, {})).toBe(false);
    expect(M.setErr).toHaveBeenCalledWith(GONE);
    const M2 = makeM({ items: [V, A, B], selected: B });
    expect(await saves(M2).onReplace("u", B.url, {})).toBe(false);
    expect(M2.setErr).toHaveBeenCalledWith(FIRST_VIDEO);
    expect(calls("replace-call")).toEqual([]);
  });

  it("studio.use off (as it ships): every save answers false and nothing is called", async () => {
    S.on = false;
    const h = saves(makeM());
    expect(await h.onAdd("u", {})).toBe(false);
    expect(await h.onReplace("u", A.url, {})).toBe(false);
    expect(calls("add-call")).toEqual([]);
    expect(calls("replace-call")).toEqual([]);
  });
});
