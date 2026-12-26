// Sign-up with a WhatsApp code: every limit, the switch, and what a waiting person can and cannot get. Made-up numbers.
import test from "node:test";
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { makeSignUp, cellNumber, cleanName, LIMITS } from "../signup/core.mjs";
import { sendWhatsAppCode } from "../signup/whatsapp.mjs";
import { memDb } from "../../scripts/diag/signup/memdb.mjs";

const A = "082 000 0001", B = "082 000 0002", MIN = 60_000, DAY = 86_400_000;
const users = () => ({ staff1: { username: "madeup", role: "admin", permissions: ["everything"], phone: "27820000001" } });
function world({ on = true, root = { users: users() } } = {}) {
  const w = { t: Date.UTC(2026, 11, 26, 8), sent: [], fail: false, late: false, n: 0, codes: 0, db: memDb(root, { nullFirst: true }) };
  const handle = makeSignUp({
    on, db: w.db, now: () => w.t, makeToken: () => `token-${String(++w.n).padStart(30, "0")}`, makeCode: () => String(100000 + ++w.codes),
    mac: (s) => createHmac("sha256", "made-up-key").update(s).digest("hex"),
    sendCode: async (number, code) => { if (w.fail) throw new Error("no"); w.sent.push({ number, code }); return "m1"; },
    failedLater: async (id) => id === "m1" && w.late,
  });
  w.call = (data, caller = "1.1.1.1") => handle({ data, caller });
  w.create = (number = A, caller, name = "Made Up") => w.call({ action: "create", number, name }, caller);
  w.check = (r, code = w.sent.at(-1).code, number = A) => w.call({ action: "check", number, requestId: r.requestId, code });
  w.join = async (number = A) => w.check(await w.create(number), undefined, number);
  w.signup = () => w.db.root.signup;
  return w;
}

test("create: a code goes out, the right code gives a place on the waiting list and a ticket, nothing else", async () => {
  const w = world(), r = await w.create();
  assert.deepEqual(Object.keys(r).sort(), ["ok", "requestId", "waitSeconds"]);
  assert.equal(w.sent[0].number, "27820000001");
  const v = await w.check(r);
  assert.deepEqual({ ...v, ticket: typeof v.ticket }, { ok: true, state: "waiting", ticket: "string" });
  assert.deepEqual(Object.values(w.signup().waiting), [{ number: "27820000001", name: "Made Up", state: "waiting", at: w.t }]);
  assert.deepEqual(await w.call({ action: "status", ticket: v.ticket }), { ok: true, state: "waiting" });
});

test("switch off: nothing is sent, read or written, whatever is asked", async () => {
  for (const on of [false, undefined, "true", 1]) {
    const w = world({ on: on === undefined ? null : on });
    for (const action of ["create", "login", "check", "status", "leave", "x"]) assert.deepEqual(await w.call({ action, number: A, name: "Made Up" }), { ok: false, reason: "off" });
    assert.equal(w.sent.length, 0); assert.deepEqual(w.db.touched, []);
  }
});
test("both halves of the switch are off, and functions/index.js does not name sign-up", async () => {
  assert.equal(createRequire(import.meta.url)("../signup/switch.cjs").SIGNUP_ON, false);
  assert.match(readFileSync(new URL("../../src/signup/switch.js", import.meta.url), "utf8"), /export const SIGNUP_ON = false;/);
  assert.doesNotMatch(readFileSync(new URL("../index.js", import.meta.url), "utf8"), /signup\//i);
});

test("the code and the ticket are never stored in the clear, and never in an answer", async () => {
  const w = world(), r = await w.create(), code = w.sent[0].code;
  assert.ok(!JSON.stringify(r).includes(code));
  assert.ok(!JSON.stringify(w.signup()).includes(code)); assert.ok(!JSON.stringify(w.signup()).includes(r.requestId));
  const v = await w.check(r); assert.ok(!JSON.stringify(w.signup()).includes(v.ticket));
  assert.ok(!Object.keys(w.signup().codes)[0].includes("27820000001"));
});

test("one minute between codes to a number, also for another caller", async () => {
  const w = world(); await w.create();
  w.t += 59_000; assert.deepEqual(await w.create(A, "2.2.2.2"), { ok: false, reason: "wait", waitSeconds: 1 });
  assert.equal(w.sent.length, 1);
  w.t += 1_000; assert.equal((await w.create()).ok, true);
});
test("a new code stops the one before it", async () => {
  const w = world(), one = await w.create(), old = w.sent[0].code; w.t += MIN; const two = await w.create();
  assert.equal((await w.check(one, old)).reason, "no_code");
  assert.equal((await w.check(two, old)).reason, "wrong");
  assert.equal((await w.check(two)).ok, true);
});
test("five codes a day to a number, and a new day starts again", async () => {
  const w = world();
  for (let i = 0; i < 5; i++) { assert.equal((await w.create(A, `c${i}`)).ok, true); w.t += MIN; }
  assert.equal((await w.create(A, "z")).reason, "daily_limit"); assert.equal(w.sent.length, 5);
  w.t += DAY; assert.equal((await w.create()).ok, true);
});
test("a failed send is told, may be asked again at once, uses none of the five, but stops at ten tries", async () => {
  const w = world(); w.fail = true;
  for (let i = 0; i < 10; i++) assert.deepEqual(await w.create(A, `c${i}`), { ok: false, reason: "send_failed" });
  assert.equal((await w.create(A, "z")).reason, "daily_limit");
  const x = world(); x.fail = true; await x.create(); x.fail = false; assert.equal((await x.create()).ok, true);
  const y = world(); y.late = true; assert.equal((await y.create()).reason, "send_failed"); y.late = false; assert.equal((await y.create()).ok, true);
});
test("twenty asks a day for one caller, over any numbers, also for numbers without an account", async () => {
  const w = world();
  for (let i = 0; i < LIMITS.perCallerDay; i++) assert.equal((await w.call({ action: "login", number: `08300000${10 + i}` })).reason, "no_account");
  assert.equal((await w.create(B)).reason, "caller_limit"); assert.equal(w.sent.length, 0);
  assert.equal((await w.create(B, "9.9.9.9")).ok, true);
});
test("forty codes an hour for everybody together; the one refused does not use up the number's own", async () => {
  const w = world();
  for (let i = 0; i < 40; i++) assert.equal((await w.create(`08300000${10 + i}`, `c${i}`)).ok, true);
  assert.equal((await w.create(B, "z")).reason, "busy"); assert.equal(w.sent.length, 40);
  w.t += 60 * MIN; assert.equal((await w.create(B, "z")).ok, true);
});
test("a code works for ten minutes, once", async () => {
  const w = world(), r = await w.create(); w.t += LIMITS.codeMs; assert.equal((await w.check(r)).reason, "expired"); assert.equal((await w.check(r)).reason, "no_code");
  const x = world(), s = await x.create(); assert.equal((await x.check(s)).ok, true); assert.equal((await x.check(s)).reason, "no_code");
});
test("five wrong codes lock the number for a day, counted across new codes; the right code does not help then", async () => {
  const w = world(); let r = await w.create();
  for (const left of [4, 3, 2]) assert.deepEqual(await w.check(r, "000000"), { ok: false, reason: "wrong", left });
  w.t += MIN; r = await w.create();
  assert.equal((await w.check(r, "000000")).left, 1);
  assert.equal((await w.check(r, "000000")).reason, "locked");
  assert.equal((await w.check(r)).reason, "locked"); assert.equal((await w.create()).reason, "locked");
  assert.equal(w.signup().waiting, undefined);
  w.t += LIMITS.lockMs; r = await w.create(); assert.equal((await w.check(r, "000000")).left, 4); assert.equal((await w.check(r)).ok, true);
});
test("a code belongs to one number and one request", async () => {
  const w = world(), r = await w.create(A); await w.create(B, "2.2.2.2");
  assert.equal((await w.check(r, w.sent[0].code, B)).reason, "no_code");
  assert.equal((await w.check({ requestId: "guess" }, w.sent[0].code)).reason, "no_code");
});

test("log in: an unknown number is told there is no account and gets no code; a waiting one gets back to waiting", async () => {
  const w = world(); assert.deepEqual(await w.call({ action: "login", number: A }), { ok: false, reason: "no_account" }); assert.equal(w.sent.length, 0);
  await w.join(); w.t += MIN;
  const r = await w.call({ action: "login", number: A }); assert.equal((await w.check(r)).state, "waiting");
});
test("create answers the same for a new number and for one already on the list, and the line there is not changed", async () => {
  const w = world(); await w.join(); const before = structuredClone(w.signup().waiting); w.t += MIN;
  const known = await w.create(A, "x", "Other Name"), fresh = await w.create(B, "x");
  assert.deepEqual({ ...known, requestId: 0 }, { ...fresh, requestId: 0 });
  await w.check(known, w.sent.at(-2).code); assert.deepEqual(w.signup().waiting, before);
});
test("a staff member's number gives nothing of that person: /users is not touched, log in finds no account, sign-up only waits", async () => {
  const w = world(); assert.equal((await w.call({ action: "login", number: "27820000001" })).reason, "no_account");
  const v = await w.join();
  assert.deepEqual(Object.keys(v).sort(), ["ok", "state", "ticket"]); assert.equal(v.state, "waiting");
  assert.deepEqual(w.db.root.users, users()); assert.ok(w.db.touched.every((p) => p.startsWith("signup/")));
});
test("a waiting person cannot change the waiting state: nothing they send is stored as one", async () => {
  const w = world(), r = await w.call({ action: "create", number: A, name: "Made Up", state: "approved", role: "admin", at: 1 });
  const v = await w.call({ action: "check", number: A, requestId: r.requestId, code: w.sent[0].code, state: "approved", permissions: ["x"] });
  assert.deepEqual(Object.values(w.signup().waiting)[0], { number: "27820000001", name: "Made Up", state: "waiting", at: w.t });
  for (const action of ["approve", "set", "waiting", "__proto__", null]) assert.equal((await w.call({ action, ticket: v.ticket, state: "approved" })).reason, "bad_request");
  assert.deepEqual(await w.call({ action: "status", ticket: v.ticket, state: "approved" }), { ok: true, state: "waiting" });
});
test("a ticket ends: made up, left, thirty days old, or its line taken off the list", async () => {
  const w = world(), v = await w.join(), none = { ok: true, state: "none" }, ask = (ticket) => w.call({ action: "status", ticket });
  assert.deepEqual(await ask("x".repeat(40)), none); assert.deepEqual(await ask({}), none); assert.deepEqual(await ask("../waiting"), none);
  const t = w.t; w.t += LIMITS.ticketMs; assert.deepEqual(await ask(v.ticket), none); w.t = t;
  await w.call({ action: "leave", ticket: v.ticket }); assert.deepEqual(await ask(v.ticket), none);
  const x = world(), u = await x.join(); delete x.signup().waiting; assert.deepEqual(await x.call({ action: "status", ticket: u.ticket }), none);
});

test("numbers and names", () => {
  for (const s of ["0820000001", "+27 82 000 0001", "0027820000001", "(082) 000-0001"]) assert.equal(cellNumber(s), "27820000001");
  for (const s of ["", "0110000001", "082000000", "+1 202 555 0100", "0820000001/x", "a0820000001", null, 820000001, {}, "0".repeat(99)]) assert.equal(cellNumber(s), null);
  assert.equal(cleanName("  Made \n Up<b> "), "Made Up b"); for (const s of ["", " ", "1", null, {}]) assert.equal(cleanName(s), null);
});
test("the WhatsApp message: one template with the code; a refusal is an error that names no number, code or key", async () => {
  let seen; const go = (status, body) => sendWhatsAppCode({ number: "27820000001", code: "123456", token: "made-up-key", phoneId: "1", template: "t", fetchImpl: async (u, o) => { seen = JSON.parse(o.body); return { ok: status < 300, status, json: async () => body }; } });
  assert.equal(await go(200, { messages: [{ id: "m1" }] }), "m1"); assert.equal(seen.to, "27820000001"); assert.equal(seen.template.components[0].parameters[0].text, "123456");
  for (const [s, b] of [[400, { error: { message: "27820000001 123456 made-up-key" } }], [200, {}]]) await assert.rejects(go(s, b), (e) => !/27820000001|123456|made-up-key/.test(e.message));
  await assert.rejects(sendWhatsAppCode({ number: "1", code: "1", token: "", phoneId: "1", template: "t" }));
});
