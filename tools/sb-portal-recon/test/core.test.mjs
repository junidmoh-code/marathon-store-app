// The fixtures have the portal's REAL shapes (Metabase dashboard 47 and its
// "Card POS Transactions" card, read 2 Nov 2026); every value is invented.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  readDashboard, tidsFromValues, cardRows, embedTokenFromSrc, embedClaims, parseStoreItems, classifyPage, switcherName, STORE_COUNT_RE,
  shouldAlert, loginAlert, daysToPull, dateFilter, sastYmd, portalLib, morningDays, listMissingFromReport, addListRows,
} from "../core.mjs";

const fx = (n) => JSON.parse(readFileSync(new URL(`./fixtures/${n}`, import.meta.url), "utf8"));
const SAST = (s) => Date.parse(`${s}+02:00`);

test("the dashboard is read by NAME: the transactions card and the two filters", () => {
  assert.deepEqual(readDashboard(fx("dashboard-47.json")), { dateSlug: "date_filter", tidParamId: "719fa873", dashcardId: 343, cardId: 362 });
  assert.equal(readDashboard({ parameters: [], dashcards: [] }), null);
});

test("the Terminal ID list and the card's rows", () => {
  assert.deepEqual(tidsFromValues({ values: [["0000OF1Y"], ["0000OF2Y"], ["Unknown"]] }), ["0000OF1Y", "0000OF2Y", "Unknown"]);
  const r = cardRows(fx("card-362.json"));
  assert.equal(r.rows.length, 3);
  assert.equal(r.cols[7], "TerminalId");
  assert.match(cardRows({ error: "boom" }).error, /refused/);
});

test("the rows the callable will get: successful only, the O-spelled TIDs map to the registry", () => {
  const r = cardRows(fx("card-362.json"));
  const p = portalLib.parsePortalRows(r);
  assert.equal(p.ok, true);
  assert.deepEqual(p.txns.map((t) => [t.tid, t.amountCents]), [["0000OF2Y", 93000], ["0000OF1Y", 75000]]);
  const reg = { "00000F2Y": { bank: "standard-bank", storeId: "concrete", tillId: "till-1" }, "00000F1Y": { bank: "standard-bank", storeId: "concrete", tillId: "till-2" } };
  assert.deepEqual(portalLib.mapPortalTids(["0000OF1Y", "0000OF2Y", "Unknown"], reg).mapped, { "0000OF1Y": "00000F1Y", "0000OF2Y": "00000F2Y" });
});

test("the embed link: only Metabase's, and what it says about the store", () => {
  const tok = ["eyJhbGciOiJIUzI1NiJ9", Buffer.from(JSON.stringify({ resource: { dashboard: 47 }, params: { businessid: "b-1" }, exp: 1793643666 })).toString("base64url"), "sig"].join(".");
  assert.equal(embedTokenFromSrc(`https://metabasesbsaprod.littlefish.mobi/embed/dashboard/${tok}?date_filter=x#bordered=false`), tok);
  assert.equal(embedTokenFromSrc(`https://evil.example/embed/dashboard/${tok}`), null);
  assert.deepEqual(embedClaims(tok), { businessId: "b-1", dashboard: 47, expMs: 1793643666000 });
});

test("the store switcher's items → stores by merchant number", () => {
  assert.deepEqual(parseStoreItems(["CONCRETE\n0005377331\nRole: Administrator", "THE MARATHON\n\n0004977890\nRole: Administrator", "Link Store"]),
    [{ name: "CONCRETE", merchantNo: "0005377331" }, { name: "THE MARATHON", merchantNo: "0004977890" }]);
});

test("which page: the report, the sign-in form, or a PIN prompt", () => {
  assert.equal(classifyPage({ hasEmbed: true }), "report");
  assert.equal(classifyPage({ hasEmail: true, hasPassword: true }), "login");
  assert.equal(classifyPage({ otpText: true, hasCodeInput: true }), "otp");
  assert.equal(classifyPage({}), "unknown");
});

test("the login alert goes once a day while the outage lasts", () => {
  assert.equal(shouldAlert({}), true);
  assert.equal(shouldAlert({ loginAlertAt: 10 }, 20), false);
  assert.equal(shouldAlert({ loginAlertAt: 10, lastOkAt: 5 }, 20), false);
  assert.equal(shouldAlert({ loginAlertAt: 10, lastOkAt: 20 }, 30), true);
  // 15 Dec 2026: still out the next day, so it is said again.
  assert.equal(shouldAlert({ loginAlertAt: 10, lastOkAt: 5 }, 10 + 20 * 3600000), true);
  const m = loginAlert({ kind: "otp" });
  assert.equal(m.to, "gunidmoh@gmail.com");
  assert.equal(m.subject, "SimplyBLU needs a fresh login on the Mac mini");
  // The lasting fix is the saved Keychain login (15 Dec 2026); the hand sign-in is named as a one-day one.
  for (const kind of ["otp", "login"]) {
    const t = loginAlert({ kind }).text;
    assert.match(t, /sign-in\.sh/);
    assert.match(t, /save-login\.sh/);
  }
});

test("days: the SAST calendar day, today and two before, never before the 30 Oct 2026 floor", () => {
  assert.equal(sastYmd(SAST("2026-11-03T23:30:00")), "2026-11-03");
  assert.deepEqual(daysToPull(SAST("2026-10-30T18:00:00")), ["2026-10-30"]);
  assert.deepEqual(daysToPull(SAST("2026-11-06T18:00:00")), ["2026-11-04", "2026-11-05", "2026-11-06"]);
  assert.equal(dateFilter("2026-11-03"), "2026-11-03~2026-11-03");
});

test("only the columns the record reads leave the machine — a card-number column never does", async () => {
  const { projectColumns } = await import("../core.mjs");
  const cols = ["DateCreated: Minute", "ID", "Masked PAN", "TransactionType", "TransactionStatus", "TerminalId", "Transaction Amount", "User"];
  const out = projectColumns({ cols, rows: [["2026-11-03T10:00:00+02:00", "x", "4111********1111", "Purchase", "Success", "0000HP1X", 930, "Guest User"]] });
  assert.deepEqual(out.cols, ["DateCreated: Minute", "ID", "TransactionType", "TransactionStatus", "TerminalId", "Transaction Amount"]);
  assert.equal(JSON.stringify(out.rows).includes("4111"), false);
});

test("the failure email goes once per outage", async () => {
  const { shouldAlertFailure, failureAlert } = await import("../core.mjs");
  assert.equal(shouldAlertFailure({}), true);
  assert.equal(shouldAlertFailure({ failAlertAt: 5 }), false);
  assert.equal(shouldAlertFailure({ failAlertAt: 5, lastOkAt: 9 }), true);
  assert.equal(failureAlert("x").to, "gunidmoh@gmail.com");
});

test("the morning run re-reads the last ten days, not today", () => {
  const d = morningDays(Date.parse("2026-11-20T05:00:00Z"));
  assert.equal(d.length, 10);
  assert.equal(d[0], "2026-11-10");
  assert.equal(d.at(-1), "2026-11-19");
});

test("a purchase on the portal's own list goes into its day as a report row; another type does not", () => {
  const byDay = { "2026-11-07": { cols: ["DateCreated: Minute", "ID", "TransactionNumber", "TransactionType", "TransactionStatus", "TerminalId", "Transaction Amount"], rows: [] } };
  assert.equal(addListRows(byDay, [{ day: "2026-11-07", number: 91, amount: 340, terminalId: "0000OF2Y", id: "x", at: "2026-11-07T10:00:00.000Z", type: 3 }, { day: "2026-11-07", number: 92, amount: 1, type: 1 }]), 1);
  const p = portalLib.parsePortalRows(byDay["2026-11-07"]);
  assert.equal(p.ok, true);
  assert.equal(p.txns[0].amountCents, 34000);
});

test("the portal's own list: a successful payment the report lacks is named; everything else is not", () => {
  const cols = ["DateCreated: Minute", "TransactionNumber", "Transaction Amount"];
  const byDay = { "2026-11-07": { cols, rows: [["x", 90, 100]] } };
  const now = Date.parse("2026-11-07T16:00:00Z");
  const rec = (over) => ({ transactionNumber: 91, transactionStatus: 2, terminalId: "0000OF2Y", amount: 50, dateCreated: "2026-11-07T10:00:00.000Z", ...over });
  const got = listMissingFromReport([rec(), rec({ transactionNumber: 90 })], byDay, now);
  assert.equal(got.length, 1);
  assert.deepEqual([got[0].day, got[0].number, got[0].amount, got[0].terminalId], ["2026-11-07", 91, 50, "0000OF2Y"]);
  assert.deepEqual(listMissingFromReport([rec({ transactionStatus: 3 })], byDay, now), [], "not a success");
  assert.deepEqual(listMissingFromReport([rec({ terminalId: null })], byDay, now), [], "not a card-machine payment");
  assert.deepEqual(listMissingFromReport([rec({ dateCreated: "2026-11-06T10:00:00.000Z" })], byDay, now), [], "a day not pulled");
  assert.deepEqual(listMissingFromReport([rec({ dateCreated: "2026-11-07T15:55:00.000Z" })], byDay, now), [], "too new to judge");
  assert.deepEqual(listMissingFromReport(null, byDay, now), []);
  assert.deepEqual(listMissingFromReport([rec()], { "2026-11-07": { cols: ["x"], rows: [[1]] } }, now), [], "no number column: not comparable");
});

test("the 9 Nov 2026 sidebar switcher: the store's name, not the avatar letter or the count", () => {
  assert.equal(switcherName("C\nCONCRETE\n2 stores"), "CONCRETE");
  assert.equal(switcherName("T\nTHE MARATHON\n2 stores"), "THE MARATHON");
  assert.equal(switcherName("CONCRETE"), "CONCRETE");
  assert.equal(switcherName("CONCRETE\n0005377331\nRole: Administrator"), "CONCRETE");
  assert.equal(switcherName(""), null);
  assert.ok(STORE_COUNT_RE.test("CONCRETE 2 stores") && STORE_COUNT_RE.test("1 store") && !STORE_COUNT_RE.test("CONCRETE"));
});

test("a menu listing stores by name only: names kept, actions skipped, merchant unknown", () => {
  assert.deepEqual(parseStoreItems(["C\nCONCRETE", "T\nTHE MARATHON", "Link Store", "Sign out", "Account", "LINK STORE", "NEW LOOK"]).slice(0, 2),
    [{ name: "CONCRETE", merchantNo: null }, { name: "THE MARATHON", merchantNo: null }]);
  // Merchant numbers, when shown, still win (the old menu).
  assert.deepEqual(parseStoreItems(["CONCRETE\n0005377331", "Link Store"]), [{ name: "CONCRETE", merchantNo: "0005377331" }]);
});

test("name-only menus: mixed-case entries are never stores; a capitals store starting NEW is", () => {
  assert.deepEqual(parseStoreItems(["Account", "Billing", "LINK STORE", "NEW LOOK"]), [{ name: "NEW LOOK", merchantNo: null }]);
});
