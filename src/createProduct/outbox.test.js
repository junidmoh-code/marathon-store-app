// The Add Product outbox, driven through the REAL engine (outboxCore), the REAL
// IndexedDB store (on fake-indexeddb) and the REAL follow-ups — only the
// network (send, uploads) and the clock are stand-ins.
import "fake-indexeddb/auto";
import { IDBFactory } from "fake-indexeddb";
import { describe, it, expect, beforeEach, vi } from "vitest";
import { createOutbox, classifySendError, photosPending, QUEUED, CREATED, DONE, REJECTED, BACKOFF_MS, DONE_LINGER_MS } from "./outboxCore";
import { createDraftStore, createMemoryDraftStore } from "./draftStore";
import { runFollowUps, isOwnPhotoUrl } from "./followUps";

const err = (code, message = code, details) => Object.assign(new Error(message), { code: `functions/${code}`, details });
const flush = async () => { for (let i = 0; i < 30; i++) await Promise.resolve(); await new Promise((r) => setImmediate(r)); for (let i = 0; i < 30; i++) await Promise.resolve(); };

function rig({ store = createMemoryDraftStore(), send, followUp = null } = {}) {
  let t = 1000;
  const timers = [];
  let ids = 0;
  const box = createOutbox({
    store, send, followUp, now: () => t, newProductId: () => `p179620560000${++ids}`,
    setTimeoutFn: (fn, ms) => { const h = { fn, at: t + ms }; timers.push(h); return h; },
    clearTimeoutFn: (h) => { const i = timers.indexOf(h); if (i >= 0) timers.splice(i, 1); },
  });
  const advance = async (ms) => {
    t += ms;
    for (;;) {
      const due = timers.filter((h) => h.at <= t).sort((a, b) => a.at - b.at)[0];
      if (!due) break;
      timers.splice(timers.indexOf(due), 1);
      due.fn();
      await flush();
    }
    await flush();
  };
  return { box, store, advance, timers, at: () => t };
}
const draft = (n = 1) => ({
  key: `key_00000000000000${n}`, name: `Shoe ${n}`,
  payload: { key: `key_00000000000000${n}`, productId: `p${n}`, form: { name: `Shoe ${n}` } },
  extras: { form: { name: `Shoe ${n}`, sizeRun: ["5"], photoBlob: null }, recvQtys: { 5: "2" }, recvLoc: "central", intake: null },
});
const RESULT = { ok: true, productId: "p1", sku: "3001", warnings: [] };

describe("accepting a draft", () => {
  it("is in the list the moment Save returns, before any network or disk", async () => {
    const send = vi.fn(() => new Promise(() => {}));
    const { box } = rig({ send });
    await box.start("u1");
    box.accept(draft());
    const [row] = box.getSnapshot();          // synchronously — no await
    expect(row).toMatchObject({ name: "Shoe 1", status: QUEUED });
    await flush();
    expect(send).toHaveBeenCalledTimes(1);
    expect(send.mock.calls[0][0]).toEqual(draft().payload);
  });

  it("writes the draft to the device, fields and all", async () => {
    const { box, store } = rig({ send: () => new Promise(() => {}) });
    await box.start("u1");
    await box.accept(draft()).persisted;
    expect(store.rows.get(draft().key)).toMatchObject({ uid: "u1", status: QUEUED, extras: draft().extras, payload: draft().payload });
  });
});

describe("a failed save keeps the data and retries by itself", () => {
  it("no signal: waits, tries again with the SAME key, and lands — one product", async () => {
    const calls = [];
    let online = false;
    const send = vi.fn(async (p) => { calls.push(p); if (!online) throw err("unavailable", "network down"); return RESULT; });
    const { box, store, advance } = rig({ send });
    await box.start("u1");
    box.accept(draft());
    await flush();
    let [row] = box.getSnapshot();
    expect(row.status).toBe(QUEUED);
    expect(row.error).toMatchObject({ retrying: true });
    expect(row.extras).toEqual(draft().extras);               // every entered field is still here
    expect(store.rows.get(draft().key).extras).toEqual(draft().extras);

    await advance(BACKOFF_MS[0] - 1);
    expect(send).toHaveBeenCalledTimes(1);                    // not before its wait
    await advance(1);
    expect(send).toHaveBeenCalledTimes(2);
    await advance(BACKOFF_MS[1]);
    expect(send).toHaveBeenCalledTimes(3);
    online = true;
    await advance(BACKOFF_MS[2]);
    [row] = box.getSnapshot();
    expect(row.status).toBe(DONE);
    expect(row.result).toEqual(RESULT);
    expect(new Set(calls.map((c) => c.key)).size).toBe(1);    // idempotency key never changes
    expect(new Set(calls.map((c) => c.productId)).size).toBe(1);
  });

  it("the wait grows and is capped; it never gives up", async () => {
    const send = vi.fn(async () => { throw err("deadline-exceeded"); });
    const { box, advance } = rig({ send });
    await box.start("u1");
    box.accept(draft());
    await flush();
    for (let i = 0; i < 12; i++) await advance(BACKOFF_MS[Math.min(i, BACKOFF_MS.length - 1)]);
    expect(send).toHaveBeenCalledTimes(13);
    expect(box.getSnapshot()[0].status).toBe(QUEUED);
  });

  it("an error nobody has seen before is retried, never dropped", () => {
    expect(classifySendError(new Error("weird"))).toBe("retry");
    expect(classifySendError(err("internal"))).toBe("retry");
    expect(classifySendError(err("unauthenticated"))).toBe("retry");
    expect(classifySendError(err("aborted"))).toBe("retry");
    expect(classifySendError(err("permission-denied"))).toBe("reject");
    // a busy platform (HTTP 429) is "resource-exhausted" too: retried. Only the
    // function's own "the counters have run out" needs a person.
    expect(classifySendError(err("resource-exhausted"))).toBe("retry");
    expect(classifySendError(err("resource-exhausted", "x", { kind: "counters-exhausted" }))).toBe("reject");
    expect(classifySendError(err("not-found"))).toBe("feature-missing");
    expect(classifySendError(err("already-exists", "x", { kind: "id-taken" }))).toBe("new-id");
  });

  it("retryNow (the line came back, or a tap) does not wait out the backoff", async () => {
    let ok = false;
    const send = vi.fn(async () => { if (!ok) throw err("unavailable"); return RESULT; });
    const { box } = rig({ send });
    await box.start("u1");
    box.accept(draft());
    await flush();
    ok = true;
    await box.retryNow();
    await flush();
    expect(box.getSnapshot()[0].status).toBe(DONE);
  });
});

describe("a real rejection is loud and loses nothing", () => {
  it("stops retrying, shows the server's words, and hands every field back for one-tap fix", async () => {
    const send = vi.fn(async () => { throw err("permission-denied", "You don't have permission to add products. Ask an admin."); });
    const { box, store, advance } = rig({ send });
    await box.start("u1");
    box.accept(draft());
    await flush();
    const [row] = box.getSnapshot();
    expect(row.status).toBe(REJECTED);
    expect(row.error.message).toBe("You don't have permission to add products. Ask an admin.");
    await advance(10 * 60 * 1000);
    expect(send).toHaveBeenCalledTimes(1);                    // not hammered
    expect(store.rows.get(draft().key).status).toBe(REJECTED); // still on the device
    const back = box.takeBack(draft().key);
    expect(back.extras).toEqual(draft().extras);
    expect(box.getSnapshot()).toEqual([]);
    await flush();
    expect(store.rows.size).toBe(0);
  });

  it("a missing function turns the feature off and keeps the draft", async () => {
    const off = vi.fn();
    const box = createOutbox({ store: createMemoryDraftStore(), send: async () => { throw err("not-found"); }, newProductId: () => "p9", onFeatureMissing: off });
    await box.start("u1");
    box.accept(draft());
    await flush();
    expect(off).toHaveBeenCalledTimes(1);
    expect(box.getSnapshot()[0]).toMatchObject({ status: REJECTED, error: { featureMissing: true } });
    expect(box.takeBack(draft().key).extras).toEqual(draft().extras);
  });

  it("an id clash picks a new id under the same key and carries on", async () => {
    const seen = [];
    const send = vi.fn(async (p) => { seen.push(p.productId); if (seen.length === 1) throw err("already-exists", "taken", { kind: "id-taken" }); return { ...RESULT, productId: p.productId }; });
    const { box } = rig({ send });
    await box.start("u1");
    box.accept(draft());
    await flush();
    expect(seen).toEqual(["p1", "p1796205600001"]);
    expect(box.getSnapshot()[0]).toMatchObject({ status: DONE, result: { productId: "p1796205600001" } });
  });
});

describe("the draft survives the app being closed", () => {
  beforeEach(() => { globalThis.indexedDB = new IDBFactory(); });

  it("a reload mid-save resumes from the device and sends the same key — with its photo", async () => {
    const photo = new Blob([new Uint8Array(5000)], { type: "image/jpeg" });
    const d = draft();
    d.extras.form.photoBlob = photo;
    const first = rig({ store: createDraftStore(), send: () => new Promise(() => {}) });   // never answers: the app is closed mid-flight
    await first.box.start("u1");
    await first.box.accept(d).persisted;

    const sent = [];
    const uploaded = [];
    const patched = [];
    const second = rig({
      store: createDraftStore(),                                // a fresh page: nothing in memory
      send: async (p) => { sent.push(p); return RESULT; },
      followUp: (dr) => runFollowUps(dr, {
        uploadPhoto: async (path, blob) => { uploaded.push([path, blob.size]); return `https://x/${path}`; },
        writeThumb: async () => ({ ok: true }), uploadMaster: async () => null, extractColours: async () => null,
        readPhotoUrl: async () => null, patchProduct: async (pid, patch) => { patched.push([pid, patch]); },
        answerSibling: async () => {}, recordLabelCodes: async () => {}, nowMs: () => 777,
      }),
    });
    await second.box.start("u1");
    for (let i = 0; i < 20 && second.box.getSnapshot()[0]?.status !== DONE; i++) await flush();   // real IndexedDB writes between the steps
    expect(sent).toEqual([d.payload]);
    expect(uploaded).toEqual([["products/p1/photo.jpg", 5000]]);
    expect(patched).toEqual([["p1", { photoUrl: "https://x/products/p1/photo.jpg", photoUpdatedAt: 777 }]]);
    expect(second.box.getSnapshot()[0].status).toBe(DONE);
    // Delivered: the photo is no longer held on the phone.
    const kept = await createDraftStore().list("u1");
    expect(kept).toHaveLength(1);
    expect(kept[0].extras).toBeNull();
  });

  it("another user's drafts are never loaded or sent", async () => {
    const a = rig({ store: createDraftStore(), send: () => new Promise(() => {}) });
    await a.box.start("u1");
    await a.box.accept(draft()).persisted;
    const send = vi.fn(async () => RESULT);
    const b = rig({ store: createDraftStore(), send });
    await b.box.start("u2");
    await flush();
    expect(send).not.toHaveBeenCalled();
    expect(b.box.getSnapshot()).toEqual([]);
  });
});

describe("sign-out", () => {
  it("stops at once: nothing more is sent, and a late answer is ignored; the draft waits on the device", async () => {
    let answer;
    const send = vi.fn(() => new Promise((res) => { answer = res; }));
    const { box, store, advance } = rig({ send });
    await box.start("u1");
    await box.accept(draft()).persisted;
    await flush();
    box.stop();
    expect(box.getSnapshot()).toEqual([]);
    answer(RESULT);
    await flush();
    await advance(60 * 60 * 1000);
    expect(send).toHaveBeenCalledTimes(1);
    expect(store.rows.get(draft().key).status).toBe(QUEUED);
    // Same user back: it resumes, and the server's idempotency makes the resend safe.
    await box.start("u1");
    await flush();
    expect(send).toHaveBeenCalledTimes(2);
    expect(send.mock.calls[1][0].key).toBe(draft().key);
  });
});

describe("after the product exists", () => {
  // The product record behind the fakes: a patch lands on it and a read sees it, like the database.
  const deps = (over = {}) => {
    const rec = {};
    return {
      rec,
      uploadPhoto: vi.fn(async (path) => `https://x/${path}`), writeThumb: vi.fn(async () => ({ ok: true })),
      uploadMaster: vi.fn(async () => ({ record: (u) => ({ for: u }) })), extractColours: vi.fn(async () => [{ r: 1, g: 2, b: 3, w: 0.5 }, { r: "x" }]),
      readPhotoUrl: vi.fn(async () => rec.photoUrl || null), patchProduct: vi.fn(async (pid, patch) => { Object.assign(rec, patch); }),
      answerSibling: vi.fn(async () => {}), recordLabelCodes: vi.fn(async () => {}), nowMs: () => 42, ...over,
    };
  };
  const created = (extras, result = RESULT) => ({ key: "k", result, extras });

  it("the product is DONE-able with no photo at all: nothing is uploaded or patched", async () => {
    const d = deps();
    await runFollowUps(created({ form: { photoBlob: null } }), d);
    expect(d.uploadPhoto).not.toHaveBeenCalled();
    expect(d.patchProduct).not.toHaveBeenCalled();
  });

  it("the photo goes on with everything the old save stored beside it", async () => {
    const d = deps();
    const blob = new Blob(["x"]); const src = new Blob(["y"]); const file = new Blob(["z"]);
    await runFollowUps(created({ form: { photoBlob: blob, photoSourceBlob: src, photoMasterFile: file } }), d);
    expect(d.writeThumb).toHaveBeenCalledWith("p1", blob);
    // The small photo goes on FIRST, on its own, so the product shows it at once…
    expect(d.patchProduct).toHaveBeenNthCalledWith(1, "p1", { photoUrl: "https://x/products/p1/photo.jpg", photoUpdatedAt: 42 });
    // …and the source shot, the master and the colours follow it.
    expect(d.patchProduct).toHaveBeenNthCalledWith(2, "p1", {
      photoSourceUrl: "https://x/products/p1/source_photo.jpg",
      photoMaster: { for: "https://x/products/p1/photo.jpg" },
      dominantColours: [{ r: 1, g: 2, b: 3, w: 0.5 }],
    });
    expect(d.rec).toMatchObject({ photoUrl: "https://x/products/p1/photo.jpg", photoSourceUrl: "https://x/products/p1/source_photo.jpg" });
  });

  it("the master upload never starts before the app photo is on the product", async () => {
    const order = [];
    const d = deps();
    d.uploadPhoto.mockImplementation(async (path) => { order.push(`up:${path.split("/").pop()}`); return `https://x/${path}`; });
    d.uploadMaster.mockImplementation(async () => { order.push("master"); return { record: (u) => ({ for: u }) }; });
    const patch = d.patchProduct.getMockImplementation();
    d.patchProduct.mockImplementation(async (pid, p) => { order.push(`patch:${Object.keys(p)[0]}`); return patch(pid, p); });
    await runFollowUps(created({ form: { photoBlob: new Blob(["x"]), photoSourceBlob: new Blob(["y"]), photoMasterFile: new Blob(["z"]) } }), d);
    expect(order).toEqual(["up:photo.jpg", "patch:photoUrl", "up:source_photo.jpg", "master", "patch:photoSourceUrl"]);
  });

  it("a finished upload is checkpointed to the device before the next one starts", async () => {
    const d = deps();
    const dr = created({ form: { photoBlob: new Blob(["x"]), photoSourceBlob: new Blob(["y"]) } });
    const seen = [];
    await runFollowUps(dr, d, { checkpoint: async () => { seen.push({ ...dr.follow }); } });
    expect(seen[0]).toMatchObject({ photoUrl: "https://x/products/p1/photo.jpg" });
    expect(seen.some((f) => f.photoSourceUrl === "https://x/products/p1/source_photo.jpg")).toBe(true);
  });

  it("a reload after the photo landed does not send it again (the checkpoint is the memory)", async () => {
    const d = deps();
    d.rec.photoUrl = "https://x/products/p1/photo.jpg";          // our own photo, placed before the reload
    const dr = created({ form: { photoBlob: new Blob(["x"]), photoSourceBlob: new Blob(["y"]) } });
    dr.follow = { photoUrl: "https://x/products/p1/photo.jpg" };   // what the checkpoint kept
    await runFollowUps(dr, d);
    expect(d.uploadPhoto.mock.calls.map((c) => c[0])).toEqual(["products/p1/source_photo.jpg"]);
    expect(dr.follow.placed).toBe(true);
  });

  it("never puts the form's photo over one the product already has", async () => {
    const d = deps({ readPhotoUrl: vi.fn(async () => "https://x/existing.jpg") });
    const out = await runFollowUps(created({ form: { photoBlob: new Blob(["x"]) } }), d);
    expect(d.patchProduct).not.toHaveBeenCalled();
    expect(d.uploadPhoto).not.toHaveBeenCalled();        // nor is its stored file written over
    expect(out.notes[0]).toMatch(/already had a photo/);
  });

  it("a failed upload is retried by the outbox, and a finished step is not repeated", async () => {
    let fail = true;
    const d = deps({ patchProduct: vi.fn(async () => { if (fail) { fail = false; throw new Error("offline"); } }) });
    const { box, advance } = rig({ send: async () => RESULT, followUp: (dr) => runFollowUps(dr, d) });
    await box.start("u1");
    const dr = draft(); dr.extras.form.photoBlob = new Blob(["x"]);
    box.accept(dr);
    await flush();
    expect(box.getSnapshot()[0]).toMatchObject({ status: CREATED, followError: "offline" });   // the product exists; only the photo is owed
    await advance(BACKOFF_MS[0]);
    expect(box.getSnapshot()[0].status).toBe(DONE);
    expect(d.uploadPhoto).toHaveBeenCalledTimes(1);           // the upload that landed was not sent again
    expect(d.patchProduct).toHaveBeenCalledTimes(2);           // the refused patch, then the one that landed
  });

  it("registers the colourway and the label's other codes exactly as the old save did", async () => {
    const d = deps();
    const result = { ...RESULT, styleCodeNormalised: "CW2288111", warnings: [{ kind: "style_code_taken", code: "CW2288111", productId: "other" }] };
    await runFollowUps(created({ form: {}, intake: { sibling: { primaryId: "prim" }, labelOtherCodes: ["A1"] } }, result), d);
    expect(d.answerSibling).toHaveBeenCalledWith({ action: "differentColourway", code: "CW2288111", productId: "p1", otherId: "prim" });
    expect(d.recordLabelCodes).toHaveBeenCalledWith({ productId: "p1", chosenCode: "CW2288111", otherCodes: ["A1"] });
  });

  it("a finished row leaves the list by itself, and off the device", async () => {
    const { box, store, advance } = rig({ send: async () => RESULT });
    await box.start("u1");
    box.accept(draft());
    await flush();
    expect(box.getSnapshot()[0].status).toBe(DONE);
    await advance(DONE_LINGER_MS);
    expect(box.getSnapshot()).toEqual([]);
    expect(store.rows.size).toBe(0);
  });
});

// ── S25-FASTSAVE (Junid, 5 Dec 2026): Save is instant, photos queue behind it ──
describe("instant save: the photo queue", () => {
  const withPhoto = (n) => { const d = draft(n); d.extras.form.photoBlob = new Blob(["x"]); return d; };

  it("two saves fast in a row: both products are created at once, photos go one at a time, oldest first", async () => {
    const releases = [];
    const followUp = vi.fn((d) => new Promise((resolve) => releases.push({ key: d.key, resolve })));
    let n = 0;
    const { box } = rig({ send: async (p) => ({ ...RESULT, productId: p.productId, sku: String(3000 + ++n) }), followUp });
    await box.start("u1");
    box.accept(withPhoto(1));
    box.accept(withPhoto(2));
    await flush();
    // Both products exist on the server already: neither waited for a photo.
    expect(box.getSnapshot().map((d) => d.status)).toEqual([CREATED, CREATED]);
    // Only ONE photo is on the wire.
    expect(followUp).toHaveBeenCalledTimes(1);
    expect(releases[0].key).toBe(withPhoto(1).key);
    expect(photosPending(box.getSnapshot())).toBe(2);
    releases[0].resolve({ notes: [] });
    await flush();
    expect(followUp).toHaveBeenCalledTimes(2);
    expect(releases[1].key).toBe(withPhoto(2).key);
    expect(photosPending(box.getSnapshot())).toBe(1);
    releases[1].resolve({ notes: [] });
    await flush();
    expect(box.getSnapshot().map((d) => d.status)).toEqual([DONE, DONE]);
    expect(photosPending(box.getSnapshot())).toBe(0);
  });

  it("a draft waiting for the photo slot sets no timer (no spinning)", async () => {
    const followUp = vi.fn(() => new Promise(() => {}));
    const { box, timers } = rig({ send: async (p) => ({ ...RESULT, productId: p.productId }), followUp });
    await box.start("u1");
    box.accept(withPhoto(1));
    box.accept(withPhoto(2));
    await flush();
    expect(followUp).toHaveBeenCalledTimes(1);
    expect(timers.filter((h) => h.at <= 1000)).toEqual([]);
  });

  it("save while offline, then online: it waits, then lands once with the same key", async () => {
    let online = false;
    const send = vi.fn(async (p) => { if (!online) throw err("unavailable", "Failed to fetch"); return { ...RESULT, productId: p.productId }; });
    const { box, advance } = rig({ send, followUp: async () => ({ notes: [] }) });
    await box.start("u1");
    box.accept(draft(1));
    await flush();
    expect(box.getSnapshot()[0]).toMatchObject({ status: QUEUED });
    online = true;
    await advance(BACKOFF_MS[0]);
    expect(box.getSnapshot()[0].status).toBe(DONE);
    expect(new Set(send.mock.calls.map((c) => c[0].key))).toEqual(new Set([draft(1).key]));
  });

  it("holds a reload only while something is on the wire or not on the disk", async () => {
    let finish;
    const followUp = () => new Promise((r) => { finish = r; });
    const { box } = rig({ send: async (p) => ({ ...RESULT, productId: p.productId }), followUp });
    await box.start("u1");
    expect(box.holdsReload()).toBe(false);
    box.accept(withPhoto(1));
    await flush();
    expect(box.holdsReload()).toBe(true);     // the photo is uploading
    finish({ notes: [] });
    await flush();
    expect(box.holdsReload()).toBe(false);
  });

  it("a draft the device could not store holds the reload (it would be lost)", async () => {
    const store = { put: async () => { throw new Error("quota"); }, remove: async () => {}, list: async () => [] };
    const { box } = rig({ store, send: () => new Promise(() => {}) });
    await box.start("u1");
    box.accept(draft(1));
    await flush();
    expect(box.getSnapshot()[0].unsaved).toBe(true);
    expect(box.holdsReload()).toBe(true);
  });

  it("refresh mid-upload: the photo resumes from the device and the product is not created twice", async () => {
    const store = createMemoryDraftStore();
    const send = vi.fn(async (p) => ({ ...RESULT, productId: p.productId }));
    const first = rig({ store, send, followUp: () => new Promise(() => {}) });   // the upload never finishes: the page goes
    await first.box.start("u1");
    await first.box.accept(withPhoto(1)).persisted;
    await flush();
    expect(store.rows.get(withPhoto(1).key).status).toBe(CREATED);
    first.box.stop();
    // The page comes back.
    const followUp = vi.fn(async () => ({ notes: [] }));
    const second = rig({ store, send, followUp });
    await second.box.start("u1");
    await flush();
    expect(followUp).toHaveBeenCalledTimes(1);
    expect(send).toHaveBeenCalledTimes(1);     // the product was made once
    expect(second.box.getSnapshot()[0].status).toBe(DONE);
  });
});

describe("review fixes (#1106)", () => {
  const REAL = "https://firebasestorage.googleapis.com/v0/b/marathon-club.firebasestorage.app/o/products%2Fp1%2Fphoto.jpg?alt=media&token=abc";
  it("recognises this product's own photo file, whatever its token", () => {
    expect(isOwnPhotoUrl(REAL, "p1")).toBe(true);
    expect(isOwnPhotoUrl(REAL, "p2")).toBe(false);
    expect(isOwnPhotoUrl("https://firebasestorage.googleapis.com/v0/b/x/o/products%2Fp1%2Fstudio.jpg?alt=media", "p1")).toBe(false);
    expect(isOwnPhotoUrl(null, "p1")).toBe(false);
  });

  it("a placed photo whose checkpoint never reached the disk is carried on from, not given up", async () => {
    const rec = { photoUrl: REAL };
    const d = {
      uploadPhoto: vi.fn(async (path) => `https://x/${path}`), writeThumb: vi.fn(async () => ({ ok: true })),
      uploadMaster: vi.fn(async () => ({ record: (u) => ({ for: u }) })), extractColours: vi.fn(async () => null),
      readPhotoUrl: vi.fn(async () => rec.photoUrl), patchProduct: vi.fn(async (pid, p) => { Object.assign(rec, p); }),
      answerSibling: vi.fn(), recordLabelCodes: vi.fn(), nowMs: () => 42,
    };
    const dr = { key: "k", result: RESULT, extras: { form: { photoBlob: new Blob(["x"]), photoSourceBlob: new Blob(["y"]), photoMasterFile: new Blob(["z"]) } } };
    const out = await runFollowUps(dr, d);
    expect(out.notes).toEqual([]);
    expect(d.uploadPhoto.mock.calls.map((c) => c[0])).toEqual(["products/p1/source_photo.jpg"]);   // the app photo is not sent again
    expect(d.writeThumb).toHaveBeenCalled();
    expect(rec.photoMaster).toEqual({ for: REAL });
  });

  it("a re-shoot during the upload gets no thumbnail or master from the old photo", async () => {
    const rec = {};
    const d = {
      uploadPhoto: vi.fn(async (path) => `https://x/${path}`), writeThumb: vi.fn(async () => ({ ok: true })),
      uploadMaster: vi.fn(async () => ({ record: (u) => ({ for: u }) })), extractColours: vi.fn(async () => null),
      readPhotoUrl: vi.fn(async () => rec.photoUrl || null),
      patchProduct: vi.fn(async (pid, p) => { Object.assign(rec, p); if (p.photoUrl) rec.photoUrl = "https://x/reshoot.jpg"; }),   // someone re-shoots right after
      answerSibling: vi.fn(), recordLabelCodes: vi.fn(), nowMs: () => 42,
    };
    const dr = { key: "k", result: RESULT, extras: { form: { photoBlob: new Blob(["x"]), photoMasterFile: new Blob(["z"]) } } };
    await runFollowUps(dr, d);
    expect(d.writeThumb).not.toHaveBeenCalled();
    expect(d.patchProduct).toHaveBeenCalledTimes(1);
    expect(rec.photoMaster).toBeUndefined();
  });

  it("a master that does not upload is said, and the product still finishes", async () => {
    const d = {
      uploadPhoto: vi.fn(async (path) => `https://x/${path}`), writeThumb: vi.fn(async () => ({ ok: true })),
      uploadMaster: vi.fn(async () => null), extractColours: vi.fn(async () => null),
      readPhotoUrl: vi.fn(async () => null), patchProduct: vi.fn(async () => {}), answerSibling: vi.fn(), recordLabelCodes: vi.fn(), nowMs: () => 42,
    };
    d.readPhotoUrl.mockImplementation(async () => (d.patchProduct.mock.calls.length ? "https://x/products/p1/photo.jpg" : null));
    const out = await runFollowUps({ key: "k", result: RESULT, extras: { form: { photoBlob: new Blob(["x"]), photoMasterFile: new Blob(["z"]) } } }, d);
    expect(out.notes.join(" ")).toMatch(/Photo Replacement/);
  });

  it("a try from before a sign-out cannot clear the new try's mark (no double upload)", async () => {
    const store = createMemoryDraftStore();
    const runs = [];
    const followUp = vi.fn(() => new Promise((resolve) => runs.push(resolve)));
    const { box } = rig({ store, send: async (p) => ({ ...RESULT, productId: p.productId }), followUp });
    await box.start("u1");
    const dr = draft(1); dr.extras.form.photoBlob = new Blob(["x"]);
    await box.accept(dr).persisted;
    await flush();
    expect(followUp).toHaveBeenCalledTimes(1);
    box.stop();
    await box.start("u1");
    await flush();
    expect(followUp).toHaveBeenCalledTimes(2);       // the new session's try
    runs[0]({ notes: [] });                            // the OLD try finishes late
    await flush();
    expect(box.holdsReload()).toBe(true);             // the new try still holds the line
    expect(followUp).toHaveBeenCalledTimes(2);        // and nothing started a third
    runs[1]({ notes: [] });
    await flush();
    expect(box.getSnapshot()[0].status).toBe(DONE);
  });

  it("a stuck upload is given up after the watchdog and tried again", async () => {
    let n = 0;
    const followUp = vi.fn(() => (++n === 1 ? new Promise(() => {}) : Promise.resolve({ notes: [] })));
    const { box, advance } = rig({ send: async (p) => ({ ...RESULT, productId: p.productId }), followUp });
    await box.start("u1");
    const dr = draft(1); dr.extras.form.photoBlob = new Blob(["x"]);
    box.accept(dr);
    await flush();
    await advance(20 * 60 * 1000);
    expect(box.getSnapshot()[0].followError).toMatch(/stalled/);
    await advance(BACKOFF_MS[0]);
    expect(box.getSnapshot()[0].status).toBe(DONE);
  });

  it("not on the disk yet: holds the reload and does not say Saved on this phone", async () => {
    let release;
    const store = { put: () => new Promise((r) => { release = r; }), remove: async () => {}, list: async () => [] };
    const { box } = rig({ store, send: () => new Promise(() => {}) });
    await box.start("u1");
    box.accept(draft(1));
    expect(box.getSnapshot()[0].onDisk).toBe(false);
    expect(box.holdsReload()).toBe(true);
    release();
    await flush();
    expect(box.getSnapshot()[0].onDisk).toBe(true);
  });
});
