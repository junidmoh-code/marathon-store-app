// Run: node --test scripts/whatsapp/metaSendWatchCore.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { countFailures, judge, dueAlerts, analyticsTotals } from "./metaSendWatchCore.mjs";

const NOW = Date.parse("2026-12-18T12:00:00Z");
const MIN = 60e3;
const fail = (agoMs, o = {}) => ({ timestampMs: NOW - agoMs, outcome: "failed", templateName: "order_ready", error: "boom", ...o });
const fails = (n) => countFailures(Array.from({ length: n }, (_, i) => fail(i * 1000)), NOW);
const keys = (r) => r.causes.map((c) => c.key);

test("3 failures no alert, 4 alert", () => {
  assert.deepEqual(keys(judge({ failures: fails(3), nowMs: NOW })), []);
  const r = judge({ failures: fails(4), nowMs: NOW });
  assert.deepEqual(keys(r), ["send-failures"]);
  assert.match(r.causes[0].line, /failed 4 times in the last 10 minutes.*order_ready: boom/);
});

test("sent outcomes are ignored; retry outcomes count; samples capped at 3", () => {
  const entries = [...Array(10).fill(0).map(() => fail(1000, { outcome: "sent" })), fail(1000, { outcome: "retry" }), fail(1000), fail(1000), fail(1000), fail(1000)];
  const f = countFailures(entries, NOW);
  assert.equal(f.count, 5);
  assert.deepEqual(f.byOutcome, { retry: 1, failed: 4 });
  assert.equal(f.samples.length, 3);
});

test("window edge: exactly 10 min counts, 10 min + 1 ms does not", () => {
  assert.equal(countFailures([fail(10 * MIN)], NOW).count, 1);
  assert.equal(countFailures([fail(10 * MIN + 1)], NOW).count, 0);
});

test("token: invalid, expiring in 3 days, never-expiring ok, far future ok", () => {
  const sec = (ms) => Math.floor((NOW + ms) / 1000);
  assert.deepEqual(keys(judge({ tokenInfo: { data: { is_valid: false, expires_at: 0 } }, nowMs: NOW })), ["token"]);
  assert.deepEqual(keys(judge({ tokenInfo: { data: { is_valid: true, expires_at: sec(3 * 86400e3) } }, nowMs: NOW })), ["token"]);
  assert.deepEqual(keys(judge({ tokenInfo: { data: { is_valid: true, expires_at: 0 } }, nowMs: NOW })), []);
  assert.deepEqual(keys(judge({ tokenInfo: { data: { is_valid: true, expires_at: sec(30 * 86400e3) } }, nowMs: NOW })), []);
});

test("health: BLOCKED entity gives cause with descriptions; AVAILABLE does not", () => {
  const blocked = { health_status: { can_send_message: "BLOCKED", entities: [{ entity_type: "PHONE_NUMBER", can_send_message: "BLOCKED", errors: [{ error_description: "Payment method missing" }] }, { entity_type: "APP", can_send_message: "AVAILABLE" }] } };
  const r = judge({ health: blocked, nowMs: NOW });
  assert.deepEqual(keys(r), ["health"]);
  assert.match(r.causes[0].line, /Payment method missing/);
  assert.deepEqual(keys(judge({ health: { health_status: { can_send_message: "AVAILABLE", entities: [{ entity_type: "WABA", can_send_message: "AVAILABLE" }] } }, nowMs: NOW })), []);
  assert.deepEqual(keys(judge({ health: { health_status: { can_send_message: "BLOCKED", entities: [] } }, nowMs: NOW })), ["health"]);
});

const pt = (agoStartMin, sent, delivered) => ({ start: (NOW - agoStartMin * MIN) / 1000, end: (NOW - (agoStartMin - 30) * MIN) / 1000, sent, delivered });

test("delivery: low ratio alerts, newest 30 min excluded, older than 3h excluded", () => {
  const a = { data_points: [pt(120, 20, 5), pt(90, 20, 5), pt(60, 0, 0), pt(30, 100, 100)] };
  assert.deepEqual(analyticsTotals(a, NOW), { sent: 40, delivered: 10 });
  const r = judge({ analytics: a, nowMs: NOW });
  assert.deepEqual(keys(r), ["delivery"]);
  assert.match(r.causes[0].line, /10 delivered of 40 sent/);
  // lagging newest point (0 delivered) must not alert
  assert.deepEqual(keys(judge({ analytics: { data_points: [pt(120, 40, 38), pt(30, 50, 0)] }, nowMs: NOW })), []);
  // point older than 3h ignored
  assert.deepEqual(keys(judge({ analytics: { data_points: [pt(200, 100, 0)] }, nowMs: NOW })), []);
});

test("delivery: sent floor of 30 and ratio boundary", () => {
  assert.deepEqual(keys(judge({ analytics: { data_points: [pt(90, 29, 0)] }, nowMs: NOW })), []);
  assert.deepEqual(keys(judge({ analytics: { data_points: [pt(90, 30, 0)] }, nowMs: NOW })), ["delivery"]);
  assert.deepEqual(keys(judge({ analytics: { data_points: [pt(90, 30, 18)] }, nowMs: NOW })), []); // exactly 0.6 ok
});

test("input errors: 2 consecutive no alert, 3 alert, success resets", () => {
  const err = { error: "gcloud timeout" };
  let r = judge({ failures: err, nowMs: NOW });
  assert.deepEqual(keys(r), []);
  r = judge({ failures: err, nowMs: NOW, consecutiveErrors: r.consecutiveErrors });
  assert.deepEqual(keys(r), []);
  assert.equal(r.consecutiveErrors.failures, 2);
  r = judge({ failures: err, nowMs: NOW, consecutiveErrors: r.consecutiveErrors });
  assert.deepEqual(keys(r), ["watch-error-failures"]);
  r = judge({ failures: fails(0), nowMs: NOW, consecutiveErrors: r.consecutiveErrors });
  assert.equal(r.consecutiveErrors.failures, 0);
  assert.deepEqual(keys(r), []);
});

test("dedupe 60 min per key, other keys independent", () => {
  const c = [{ key: "a", line: "A" }];
  let r = dueAlerts(c, {}, NOW);
  assert.deepEqual(r.due.map((x) => x.key), ["a"]);
  r = dueAlerts(c, r.state, NOW + 59 * MIN);
  assert.deepEqual(r.due, []);
  r = dueAlerts([...c, { key: "b", line: "B" }], r.state, NOW + 59 * MIN);
  assert.deepEqual(r.due.map((x) => x.key), ["b"]);
  r = dueAlerts([...c, { key: "b", line: "B" }], r.state, NOW + 60 * MIN);
  assert.deepEqual(r.due.map((x) => x.key), ["a"]);
});

test("cleared: reported once when a previously alerted cause is gone", () => {
  let r = dueAlerts([{ key: "a", line: "A" }], {}, NOW);
  r = dueAlerts([], r.state, NOW + 5 * MIN);
  assert.deepEqual(r.cleared, ["a"]);
  r = dueAlerts([], r.state, NOW + 10 * MIN);
  assert.deepEqual(r.cleared, []);
  // never-alerted cause does not produce cleared
  assert.deepEqual(dueAlerts([], {}, NOW).cleared, []);
});

test("held keys: an unreadable input keeps its alert state and is never cleared", () => {
  let r = dueAlerts([{ key: "send-failures", line: "F" }], {}, NOW);
  const j = judge({ failures: { error: "gcloud timeout" }, nowMs: NOW });
  assert.deepEqual(j.held, ["send-failures"]);
  const r2 = dueAlerts(j.causes, r.state, NOW + 5 * MIN, j.held);
  assert.deepEqual(r2.cleared, []);
  assert.equal(r2.state.lastAlert["send-failures"], NOW);
  // no re-alert at the next interval boundary either way; and once readable and healthy it clears
  const r3 = dueAlerts([], r2.state, NOW + 10 * MIN, []);
  assert.deepEqual(r3.cleared, ["send-failures"]);
});

test("held maps every input to its cause key", () => {
  const e = { error: "x" };
  const j = judge({ failures: e, tokenInfo: e, health: e, analytics: e, nowMs: NOW });
  assert.deepEqual(j.held.sort(), ["delivery", "health", "send-failures", "token"]);
});

test("token realert is 24 h, others 60 min", () => {
  let r = dueAlerts([{ key: "token", line: "T" }, { key: "health", line: "H" }], {}, NOW);
  r = dueAlerts([{ key: "token", line: "T" }, { key: "health", line: "H" }], r.state, NOW + 61 * MIN);
  assert.deepEqual(r.due.map((c) => c.key), ["health"]);
  r = dueAlerts([{ key: "token", line: "T" }], r.state, NOW + 24 * 60 * MIN);
  assert.deepEqual(r.due.map((c) => c.key), ["token"]);
});

test("Meta code 190 or HTTP 401 gives an immediate token cause, once, with no watch-error", () => {
  for (const bad of [{ error: "x", code: 190 }, { error: "x", status: 401 }]) {
    const r = judge({ failures: fails(0), tokenInfo: bad, health: bad, analytics: bad, nowMs: NOW });
    assert.deepEqual(keys(r), ["token-rejected"]);
    assert.match(r.causes[0].line, /rejected \(code 190\).*system-users.*gcloud secrets versions add/);
    assert.deepEqual(r.held.sort(), ["delivery", "health", "token"]); // no false "back to normal" while the token is dead
    assert.deepEqual(r.consecutiveErrors, { failures: 0, tokenInfo: 0, health: 0, analytics: 0 });
  }
  // a rejection is not hidden by an expiry warning mailed earlier under "token"
  const st = dueAlerts([{ key: "token", line: "expires" }], {}, NOW).state;
  assert.deepEqual(dueAlerts([{ key: "token-rejected", line: "R" }], st, NOW + 30 * MIN).due.map((c) => c.key), ["token-rejected"]);
  // a non-auth error code does not
  assert.deepEqual(keys(judge({ health: { error: "x", code: 100 }, nowMs: NOW })), []);
});
