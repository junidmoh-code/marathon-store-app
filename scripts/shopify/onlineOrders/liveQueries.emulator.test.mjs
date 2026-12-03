// ── liveQueries.mjs against the REAL Admin SDK (opt-in) ──────────────────────
// The unit tests run on a fake. This file proves, on the real firebase-admin and the Realtime Database emulator,
// the four SDK behaviours the held lists rest on. It is skipped unless the emulator is running:
//
//   firebase emulators:exec --only database --project demo-order-lists \
//     "npx vitest run scripts/shopify/onlineOrders/liveQueries.emulator.test.mjs"
//
// (the emulator needs a Java runtime on the PATH). A throwaway demo project, made-up orders, nothing live.
// What the SDK put on the wire is read from its own debug log (enableLogging).
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { createRequire } from "node:module";
import { openLiveQueries } from "./liveQueries.mjs";

const HOST = process.env.FIREBASE_DATABASE_EMULATOR_HOST;
const NS = `demo-order-lists-${Date.now().toString(36)}`;
const PATH = "online_orders";

describe.skipIf(!HOST)("the held lists on the real Admin SDK (database emulator)", () => {
  let admin, apps, listenDb, plainDb, otherDb;
  const wire = [];
  const sent = (re) => wire.filter((l) => !/from server|response|handleServerMessage/.test(l) && re.test(l));
  const got = (re) => wire.filter((l) => /handleServerMessage|from server/.test(l) && re.test(l));

  beforeAll(async () => {
    admin = createRequire(new URL("../../../functions/package.json", import.meta.url))("firebase-admin");
    // The three indexes the poll queries on — and deliberately NOT `pickedBy`, the un-indexed child of (d).
    const rules = { rules: { ".read": false, ".write": false, [PATH]: { ".indexOn": ["status", "fulfilState", "attentionOpen"] } } };
    const res = await fetch(`http://${HOST}/.settings/rules.json?ns=${NS}`, { method: "PUT", headers: { Authorization: "Bearer owner" }, body: JSON.stringify(rules) });
    expect(res.status).toBe(200);
    const open = (name) => admin.initializeApp({ databaseURL: `http://${HOST}?ns=${NS}`, projectId: "demo-order-lists" }, `${name}-${NS}`);
    apps = [open("lists"), open("ordinary"), open("other-writer")];
    [listenDb, plainDb, otherDb] = apps.map((a) => a.database());
    admin.database.enableLogging((m) => wire.push(m));
    await otherDb.ref(PATH).set({
      2001: { status: "picking", qty: 1, pickedBy: "nobody" },
      2002: { status: "picking", qty: 1 },
      2003: { status: "ready", qty: 1, pickedBy: "somebody" },
      2004: { status: "packed", qty: 1 },
    });
  });
  afterAll(async () => { admin?.database.enableLogging(false); await Promise.all((apps || []).map((a) => a.delete())); });

  it("(a) get() on a child of a listened filtered query is answered locally — and on the ordinary handle it is a server read", async () => {
    const live = openLiveQueries(listenDb, PATH, { plainDb, enabled: true });
    expect(Object.keys(await live.read("status", "picking")).sort()).toEqual(["2001", "2002"]);
    wire.length = 0;
    expect((await listenDb.ref(`${PATH}/2001`).get()).val().qty).toBe(1);
    expect(sent(/"a":"(g|q)".*online_orders\/2001/)).toEqual([]);            // nothing asked of the server
    wire.length = 0;
    expect((await plainDb.ref(`${PATH}/2001`).get()).val().qty).toBe(1);
    expect(sent(/"a":"g".*online_orders\/2001/)).toHaveLength(1);            // the tick's own reads: one server get
    live.close();
  });

  it("(b) a transaction on such a child starts from the copy; its write carries the copy's hash for the server to check", async () => {
    const live = openLiveQueries(listenDb, PATH, { plainDb, enabled: true });
    await live.read("status", "picking");
    wire.length = 0;
    const seen = [];
    const res = await live.transaction("2002", (cur) => { seen.push(cur?.qty ?? null); return { ...cur, stamped: true }; });
    expect(seen).toEqual([1]);                                                // first run on the copy, not on null
    expect(res).toMatchObject({ committed: true, local: false });
    const put = sent(/"a":"p".*online_orders\/2002/);
    expect(put).toHaveLength(1);
    expect(put[0]).toMatch(/"h":"[^"]+"/);                                    // hash of the value it started from
    // The transaction's own listen carries the same hash, so the server sends no copy of the order before the write.
    expect(sent(/"a":"q".*online_orders\/2002/)[0]).toMatch(/"h":"[^"]+"/);
    expect((await otherDb.ref(`${PATH}/2002/stamped`).get()).val()).toBe(true);

    // A decline on the copy ends there: nothing is written, and the result says it was local.
    wire.length = 0;
    const declined = await live.transaction("2001", () => undefined);
    expect(declined).toMatchObject({ committed: false, local: true });
    expect(declined.snapshot.val().qty).toBe(1);
    expect(sent(/"a":"p".*online_orders\/2001/)).toEqual([]);
    live.close();
  });

  it("(c) on a hash mismatch the server refuses the write and the SDK runs the update again on the server's value", async () => {
    const live = openLiveQueries(listenDb, PATH, { plainDb, enabled: true });
    await live.read("status", "picking");
    let stale = 0;
    // Another writer changes the order at the same moment. Which message reaches the server first is a race, so
    // it is tried until the write built on the old copy is the one refused; no attempt may ever lose the other
    // writer's change.
    for (let n = 2; n < 40 && !stale; n++) {
      wire.length = 0;
      const seen = [];
      const other = otherDb.ref(`${PATH}/2001/qty`).set(n);
      const mine = live.transaction("2001", (cur) => { seen.push(cur?.qty ?? null); return { ...cur, stampedAt: n }; });
      await other;
      const res = await mine;
      expect(res.committed).toBe(true);
      expect(res.snapshot.val()).toMatchObject({ qty: n, stampedAt: n });     // built on the other writer's value
      if (got(/datastale/).length) {
        stale++;
        expect(seen).toEqual([n - 1, n]);                                     // the copy first, then the server's value
        expect(sent(/"a":"p".*online_orders\/2001"/).length).toBe(2);         // refused once, sent again
      }
    }
    expect(stale).toBe(1);
    live.close();
  });

  it("(d) an un-indexed listener downloads the WHOLE node; the probe refuses it before any listener is attached", async () => {
    const logs = [];
    const live = openLiveQueries(listenDb, PATH, { plainDb, enabled: true, log: (l) => logs.push(l) });
    wire.length = 0;
    await expect(live.read("pickedBy", "nobody")).rejects.toThrow(/index not defined/i);
    expect(sent(/"a":"q".*"i":"pickedBy"/)).toEqual([]);                      // no listener went out
    expect(live.stats().lists).toBe(0);
    live.close();
    // What the probe prevents: the same query, listened to directly.
    wire.length = 0;
    const q = listenDb.ref(PATH).orderByChild("pickedBy").equalTo("nobody");
    const snap = await new Promise((resolve) => q.on("value", resolve));
    q.off();
    expect(Object.keys(snap.val())).toEqual(["2001"]);                        // the SDK filtered it here…
    const whole = got(/handleServerMessage d .*"2004"/);                      // …after the server sent every order
    expect(whole.length).toBeGreaterThan(0);
    expect(whole[0]).toMatch(/"2002"/);
    expect(whole[0]).toMatch(/"2003"/);
  });
});
