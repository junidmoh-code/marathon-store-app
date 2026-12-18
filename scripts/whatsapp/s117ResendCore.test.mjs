import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { decide, renderText, TEMPLATE_BODIES, isRecycled, saDate, buildOutboxDoc, markerId, maskPhone, summarize } from "./s117ResendCore.mjs";

const T = (s) => Date.parse(s);
const END = T("2026-12-18T10:15:00Z"), NOW = T("2026-12-18T11:00:00Z");
const TO = "+27821234567";
const doc = (id, templateName, variables, at, extra = {}) => ({ id, to: TO, templateName, variables, status: "sent", createdAtMs: T(at), ...extra });
const ord = (o = {}) => ({ createdAt: "2026-12-18T08:00:00Z", status: "incoming", ...o });
const run = (windowDocs, orders, postDocs = []) => decide({ windowDocs, postDocs, orders, endMs: END, nowMs: NOW });
const placed = (id = "p1", at = "2026-12-18T09:00:00Z") => doc(id, "order_placed", ["Sam", "A1", "Nike Pegasus", "9"], at);

test("incoming -> order_placed with newest placed doc variables", () => {
  const [r] = run([placed("p1", "2026-12-18T09:00:00Z"), doc("p2", "order_placed", ["Sam", "A1", "Adidas", "10"], "2026-12-18T09:05:00Z")], { A1: ord() });
  assert.equal(r.decision, "send"); assert.equal(r.templateName, "order_placed");
  assert.deepEqual(r.variables, ["Sam", "A1", "Adidas", "10"]); assert.equal(r.sourceDocId, "p2");
});
test("incoming without placed doc -> no_source_message", () => {
  const [r] = run([doc("t1", "order_tomorrow", ["A1"], "2026-12-18T09:00:00Z")], { A1: ord() });
  assert.equal(r.reason, "no_source_message");
});
test("ready: name from order_ready doc, else from placed", () => {
  let [r] = run([doc("r1", "order_ready", ["Zed", "A1"], "2026-12-18T09:30:00Z")], { A1: ord({ status: "ready" }) });
  assert.deepEqual([r.templateName, r.variables], ["order_ready", ["Zed", "A1"]]);
  [r] = run([placed()], { A1: ord({ status: "ready" }) });
  assert.deepEqual(r.variables, ["Sam", "A1"]);
  [r] = run([doc("t1", "order_tomorrow", ["A1"], "2026-12-18T09:00:00Z")], { A1: ord({ status: "ready" }) });
  assert.equal(r.reason, "no_source_message");
});
test("ready held: pending flag or future notifyReadyAt", () => {
  assert.equal(run([placed()], { A1: ord({ status: "ready", readyNotifyPending: true }) })[0].reason, "ready_notice_held");
  assert.equal(run([placed()], { A1: ord({ status: "ready", notifyReadyAt: "2026-12-18T12:00:00Z" }) })[0].reason, "ready_notice_held");
  assert.equal(run([placed()], { A1: ord({ status: "ready", notifyReadyAt: "2026-12-18T09:00:00Z" }) })[0].decision, "send");
});
test("out_of_stock -> rder_out_of_stock [orderId]", () => {
  const [r] = run([placed()], { A1: ord({ status: "out_of_stock" }) });
  assert.deepEqual([r.templateName, r.variables], ["rder_out_of_stock", ["A1"]]);
});
test("coming_tomorrow only with an order_tomorrow doc", () => {
  const o = { A1: ord({ status: "coming_tomorrow" }) };
  assert.equal(run([doc("t1", "order_tomorrow", ["A1"], "2026-12-18T09:00:00Z")], o)[0].templateName, "order_tomorrow");
  assert.equal(run([placed()], o)[0].decision, "skip");
});
test("done statuses", () => {
  for (const s of ["collected", "cancelled", "weird"]) assert.equal(run([placed()], { A1: ord({ status: s }) })[0].reason, `done:${s}`);
});
test("order gone, website order", () => {
  assert.equal(run([placed()], {})[0].reason, "order_gone");
  assert.equal(run([placed()], { A1: ord({ channel: "online" }) })[0].reason, "website_order");
});
test("recycled id detection", () => {
  const o = T("2026-12-18T09:00:00Z");
  assert.equal(isRecycled({ createdAt: "2026-12-17T09:00:00Z" }, o), false);         // placed yesterday, same order
  assert.equal(isRecycled({ createdAt: "2026-12-18T09:10:00Z" }, o), true);          // after message + margin
  assert.equal(isRecycled({ createdAt: "2026-12-18T09:03:00Z" }, o), false);         // within margin
  assert.equal(isRecycled({ createdAt: T("2026-12-18T08:00:00Z") }, o), false);      // numeric
  assert.equal(isRecycled({}, o), true);
  assert.equal(saDate(T("2026-12-17T22:30:00Z")), "2026-12-18");                     // SAST midnight boundary
  assert.equal(run([placed()], { A1: ord({ createdAt: "2026-12-18T11:00:00Z" }) })[0].reason, "order_id_reused");
});
test("one message per order when placed and ready docs both exist", () => {
  const rows = run([placed("p1", "2026-12-18T09:00:00Z"), doc("r1", "order_ready", ["Sam", "A1"], "2026-12-18T09:30:00Z")], { A1: ord({ status: "ready" }) });
  assert.equal(rows.length, 1); assert.equal(rows[0].templateName, "order_ready"); assert.equal(rows[0].sourceDocId, "r1");
  const rows2 = run([placed("p1"), doc("r1", "order_ready", ["Sam", "A1"], "2026-12-18T09:30:00Z")], { A1: ord({ status: "incoming" }) });
  assert.equal(rows2.length, 1); assert.equal(rows2[0].templateName, "order_placed");
});
test("post-recovery sent doc -> told_after_recovery; non-sent or other order does not", () => {
  const after = (extra, to = TO, v = ["Sam", "A1"]) => ({ id: "x1", to, templateName: "order_ready", variables: v, status: "sent", createdAtMs: END + 1000, ...extra });
  assert.equal(run([placed()], { A1: ord() }, [after()])[0].reason, "told_after_recovery");
  assert.equal(run([placed()], { A1: ord() }, [after({ status: "failed" })])[0].decision, "send");
  assert.equal(run([placed()], { A1: ord() }, [after({}, "+27829999999")])[0].decision, "send");
  assert.equal(run([placed()], { A1: ord() }, [after({}, TO, ["Sam", "B2"])])[0].decision, "send");
});
test("store_credit_issued never resent; s117 docs and test docs ignored", () => {
  const c = doc("c1", "store_credit_issued", ["Sam", "10", "PE", "123"], "2026-12-18T09:00:00Z");
  const [r] = run([c], {}); assert.equal(r.reason, "credit_not_resent_by_this_job");
  assert.equal(run([{ ...placed(), s117Test: true }, { ...placed("s117-zz") }], { A1: ord() }).length, 0);
});
test("groups by (to, orderId)", () => {
  const other = { ...placed("p9"), to: "+27820000000" };
  assert.equal(run([placed(), other], { A1: ord() }).length, 2);
});
test("param count enforced and output doc shape", () => {
  assert.equal(renderText("order_placed", ["a"]).ok, false);
  const [r] = run([placed()], { A1: ord() });
  const d = buildOutboxDoc(r);
  assert.deepEqual(Object.keys(d).sort(), ["attempts", "lastError", "messageId", "provider", "renderedText", "s117Resend", "s117SourceDocId", "sentAt", "status", "templateName", "to", "variables"]);
  assert.equal(d.status, "pending"); assert.equal(d.to, TO); assert.equal(markerId("p1"), "s117-p1");
});
test("mask and summarize", () => {
  assert.equal(maskPhone("+27821234567"), "***4567");
  assert.deepEqual(summarize(run([placed()], { A1: ord() })), { byTemplate: { order_placed: 1 }, bySkip: {} });
});
test("TEMPLATE_BODIES identical to functions/index.js", () => {
  const src = fs.readFileSync(new URL("../../functions/index.js", import.meta.url), "utf8");
  const start = src.indexOf("const TEMPLATE_BODIES = {");
  const end = src.indexOf("\n};", start);
  const live = new Function(`return ${src.slice(start + "const TEMPLATE_BODIES = ".length, end + 3)}`)();
  const samples = [["Sam", "A1", "Nike Air \"Max\" 90", "9"], ["Zoë 👟", "#7", "x", "10.5"]];
  for (const name of Object.keys(TEMPLATE_BODIES)) {
    assert.ok(live[name], name);
    assert.equal(TEMPLATE_BODIES[name].params, live[name].params);
    assert.equal(TEMPLATE_BODIES[name].render.toString(), live[name].render.toString(), `${name} source`);
    for (const s of samples) assert.equal(TEMPLATE_BODIES[name].render(s), live[name].render(s));
  }
});
