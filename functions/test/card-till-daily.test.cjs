"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const { assessTills, dailyReport, sameDayAlert, whenText } = require("../lib/card-till-daily.cjs");

// 5 Dec 2026 18:00 SAST
const NOW = Date.parse("2026-12-05T18:00:00+02:00");
const T = (hm) => Date.parse(`2026-12-05T${hm}:00+02:00`);
const terminals = {
  "67364485": { storeId: "pine", tillId: "till-1", label: "Pine Till 1" },
  "0000HP1X": { storeId: "pe", tillId: "till-2", label: "Marathon Till 2", bank: "standard-bank", source: "photo" },
  "00000F2Y": { storeId: "concrete", tillId: "till-1", label: "Concrete Till 1", bank: "standard-bank", source: "portal" },
  "0000Z4M6": { storeId: "trophy", tillId: "till-2", label: "Trophy Till 2", bank: "standard-bank", source: "photo" },
  "OLD1": { storeId: "pe", tillId: "till-9", label: "Gone", retiredAt: 1 },
};
const ev = (storeId, tillId, amount, hm = "12:00", method = "card") => ({ storeId, tillId, amount, at: T(hm), method });
const events = [
  ev("pine", "till-1", 50000), ev("pine", "till-1", 20000),
  ev("pe", "till-2", 100000), ev("pe", "till-2", -10000),
  ev("concrete", "till-1", 30000),
  ev("pe", "till-2", 99999, "12:00", "cash"),
  ev("concrete", "till-3", 35000),
  { storeId: "pine", tillId: "till-1", amount: 77700, at: T("12:00") - 86400000, method: "card" }, // yesterday
];
const perTid = {
  "67364485": {
    records: {
      "160": { batchNo: 160, submittedAt: T("17:20"), capturedVia: "pdf", slip: { closedAt: T("17:19"), txnCount: 2, totalCents: 70000 } },
      "160-r2": { batchNo: 160, submittedAt: T("17:40"), capturedVia: "pdf", slip: { closedAt: T("17:19"), txnCount: 2, totalCents: 70000 } },
      "159": { batchNo: 159, submittedAt: T("17:20") - 86400000, slip: { closedAt: T("17:19") - 86400000, txnCount: 9, totalCents: 1 } },
    },
  },
  "0000HP1X": { records: {}, latest: { "591": { submittedAt: Date.parse("2026-12-04T17:36:00+02:00"), slip: { closedAt: 1 } } } },
  "00000F2Y": { records: {}, staffSlips: { a: { at: T("17:00") } } },
  "0000Z4M6": { latest: { "509": { submittedAt: Date.parse("2026-10-26T17:01:00+02:00"), slip: { closedAt: 1 } } } },
};

test("each active till: reported, missing, slip arrived unread, or no card sales", () => {
  const a = assessTills({ nowMs: NOW, terminals, events, perTid });
  const by = Object.fromEntries(a.tills.map((t) => [t.tid, t]));
  assert.equal(a.dayYmd, "2026-12-05");
  assert.equal(by.OLD1, undefined, "a retired machine is not reported on");
  // Two revisions of one batch count once; yesterday's batch is not today's.
  assert.deepEqual([by["67364485"].status, by["67364485"].reportCount, by["67364485"].reportCents, by["67364485"].posCount, by["67364485"].posCents],
    ["reported", 2, 70000, 2, 70000]);
  assert.equal(by["67364485"].source, "email");
  assert.deepEqual([by["0000HP1X"].status, by["0000HP1X"].posCount, by["0000HP1X"].posCents], ["missing", 1, 90000]);
  assert.equal(by["00000F2Y"].status, "arrived-unread");
  assert.equal(by["0000Z4M6"].status, "no-sales");
  assert.deepEqual(a.unmapped, [{ key: "concrete/till-3", count: 1, cents: 35000 }]);
});

test("a record displaced by a later report is not today's report", () => {
  const a = assessTills({ nowMs: NOW, terminals: { X: terminals["67364485"] }, events, perTid: { X: { records: { "1": { batchNo: 1, displacedBy: "2", submittedAt: T("17:00"), slip: { closedAt: T("16:00"), txnCount: 1, totalCents: 5 } } } } } });
  assert.equal(a.tills[0].status, "missing");
});

test("the 18:00 report names every till, and the subject counts the missing", () => {
  const a = assessTills({ nowMs: NOW, terminals, events, perTid });
  const r = dailyReport(a, NOW, { line: "login needed since 4 Dec 18:01" });
  assert.equal(r.subject, "[S26-SIMPLYBLU] Tills 2026-12-05: 1 reported, 2 NOT reported");
  assert.match(r.text, /Pine Till 1: REPORTED\. 2 payments, R700\.00/);
  assert.match(r.text, /Marathon Till 2: NOT REPORTED\. POS 1 card payment, R900\.00\. last report 4 Dec 17:36/);
  assert.match(r.text, /Trophy Till 2: no card sales today.*last report 26 Oct 17:01/);
  assert.match(r.text, /concrete\/till-3: 1 card payment, R350\.00/);
  assert.match(r.text, /SimplyBLU: login needed/);
});

test("the same-day alert names a till once a day", () => {
  const a = assessTills({ nowMs: NOW, terminals, events, perTid });
  const first = sameDayAlert(a, NOW, []);
  assert.deepEqual(first.tids.sort(), ["00000F2Y", "0000HP1X"]);
  assert.match(first.subject, /^\[S26-SIMPLYBLU\] Till not reported today: /);
  assert.equal(sameDayAlert(a, NOW, first.tids), null);
  assert.deepEqual(sameDayAlert(a, NOW, ["0000HP1X"]).tids, ["00000F2Y"]);
});

test("times read in SAST", () => {
  assert.equal(whenText(T("17:24"), NOW), "17:24");
  assert.equal(whenText(Date.parse("2026-12-04T17:36:00+02:00"), NOW), "4 Dec 17:36");
  assert.equal(whenText(null, NOW), "never");
});

// 15 Dec 2026, 14:42 SAST: Trophy Till 1 and Marathon PE Till 3 swapped speedpoints.
const D15 = (hm) => Date.parse(`2026-12-15T${hm}:00+02:00`);
const SWAP = D15("14:42");
const swapped = {
  A: { storeId: "pe", tillId: "till-3", label: "Marathon Till 3", placements: {
    a: { storeId: "trophy", tillId: "till-1", effectiveFrom: 1, label: "Trophy Till 1" },
    b: { storeId: "pe", tillId: "till-3", effectiveFrom: SWAP, label: "Marathon Till 3" } } },
  B: { storeId: "pe", tillId: "till-3", label: "Trophy Till 1", placements: {
    a: { storeId: "pe", tillId: "till-3", effectiveFrom: 1, label: "Marathon Till 3" },
    b: { storeId: "trophy", tillId: "till-1", effectiveFrom: SWAP, label: "Trophy Till 1" } } },
  P: { storeId: "pine", tillId: "till-1", label: "Pine Till 1" },
};
const sale = (storeId, tillId, amount, hm) => ({ storeId, tillId, amount, at: D15(hm), method: "card" });
const swapEvents = [
  sale("trophy", "till-1", 50000, "10:00"), sale("trophy", "till-1", 7000, "15:00"),
  sale("pe", "till-3", 20000, "11:00"), sale("pe", "till-3", 3000, "16:00"),
  sale("pine", "till-1", 1000, "12:00"),
];
const slip = (txnCount, totalCents) => ({ records: { 1: { batchNo: 1, submittedAt: D15("17:45"), slip: { closedAt: D15("17:43"), txnCount, totalCents } } } });

test("the day two machines swap tills, their slips are judged together, with no false difference on either till", () => {
  const now = D15("18:00");
  const per = { A: slip(2, 53000), B: slip(2, 27000), P: slip(1, 900) };
  const a = assessTills({ nowMs: now, terminals: swapped, events: swapEvents, perTid: per });
  assert.equal(a.moved.length, 1);
  assert.deepEqual([a.moved[0].labels, a.moved[0].reportCents, a.moved[0].posCents], [["Marathon Till 3", "Trophy Till 1"], 80000, 80000]);
  const text = dailyReport(a, now).text;
  const line = (l) => text.split("\n").find((x) => x.startsWith(`- ${l}`));
  assert.doesNotMatch(line("Trophy Till 1:"), /differs/);
  assert.doesNotMatch(line("Marathon Till 3:"), /differs/);
  assert.match(line("Marathon Till 3 + Trophy Till 1 together (card machine moved at 14:42)"), /no difference/);
  assert.match(line("Pine Till 1:"), /differs by/, "a till whose machine did not move is judged as before");
  // A real difference still shows, on the two together.
  const b = assessTills({ nowMs: now, terminals: swapped, events: swapEvents, perTid: { ...per, B: slip(2, 26000) } });
  assert.match(dailyReport(b, now).text, /together .*differs by R\s?10[.,]00/);
});

test("one swapped machine's slip missing: it is named, and the pair is not judged yet", () => {
  const now = D15("18:45");
  const a = assessTills({ nowMs: now, terminals: swapped, events: swapEvents, perTid: { A: slip(2, 53000), P: slip(1, 1000) } });
  assert.match(dailyReport(a, now).text, /together .*not judged until every slip is in/);
  assert.deepEqual(sameDayAlert(a, now).tids, ["B"]);
  // Card money taken only BEFORE the move still makes the machine owe a slip.
  const only = assessTills({ nowMs: now, terminals: swapped, events: [swapEvents[0]], perTid: {} });
  assert.equal(only.tills.find((t) => t.tid === "A").status, "missing");
  assert.equal(only.tills.find((t) => t.tid === "B").status, "no-sales");
  // The next day the swap is history: each till is judged on its own again.
  const next = assessTills({ nowMs: now + 86400000, terminals: swapped, events: [], perTid: {} });
  assert.deepEqual(next.moved, []);
});

test("a machine carried one way: both tills its slip covers are named", () => {
  const a = assessTills({ nowMs: D15("18:00"), terminals: { A: swapped.A }, events: swapEvents, perTid: {} });
  assert.deepEqual(a.moved[0].labels, ["Marathon Till 3", "Trophy Till 1"]);
});
