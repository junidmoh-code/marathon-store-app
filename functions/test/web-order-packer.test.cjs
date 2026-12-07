// ─── The packer gate of the Pack's callables (S42-PACKFIX, 7 Dec 2026) ─────────────────────────────────────────────
// Run: cd functions && node --test test/web-order-packer.test.cjs
// The gate must admit exactly who the /online_orders/$orderId .write rule admits. The bug: the Till 2 packer (no
// permission flag) was refused by onlineReservePackRelease, so no order with reserved units could be packed.

const { test } = require("node:test");
const assert = require("node:assert/strict");
const { mayPackWebOrders, canPackWebOrders, SESSION_FRESH_MS } = require("../lib/web-order-packer.cjs");
const { makeFakeDb } = require("./helpers/fake-rtdb.cjs");

const NOW = Date.parse("2026-12-07T12:30:00Z");
const till2 = (over = {}) => ({ deviceId: "36f8b416", at: NOW - 60e3, storeId: "pe", tillId: "till-2", ...over });
const staff = { email: "yusuf@marathon.internal", email_verified: false };

test("the Till 2 packer with no permission flag may pack (the 7 Dec outage)", () => {
  assert.equal(mayPackWebOrders(staff, { permFlag: null, posActive: true, session: till2() }, NOW), true);
});

test("the permission flag alone is enough; owners need a verified email", () => {
  assert.equal(mayPackWebOrders(staff, { permFlag: true }, NOW), true);
  assert.equal(mayPackWebOrders({ email: "gunidmoh@gmail.com", email_verified: true }, {}, NOW), true);
  assert.equal(mayPackWebOrders({ email: "jafermohammed340@gmail.com", email_verified: true }, {}, NOW), true);
  assert.equal(mayPackWebOrders({ email: "gunidmoh@gmail.com", email_verified: false }, {}, NOW), false);
});

test("anything the rule refuses is refused", () => {
  const no = (facts) => assert.equal(mayPackWebOrders(staff, facts, NOW), false, JSON.stringify(facts));
  no({});
  no({ permFlag: "true" });
  no({ posActive: false, session: till2() });
  no({ posActive: true, session: null });
  no({ posActive: true, session: till2({ tillId: "till-1" }) });
  no({ posActive: true, session: till2({ storeId: "trophy" }) });
  no({ posActive: true, session: till2({ deviceId: 7 }) });
  no({ posActive: true, session: till2({ at: NOW - SESSION_FRESH_MS }) }); // the rule is strictly newer than 30 min
  no({ posActive: true, session: till2({ at: String(NOW) }) });
});

test("canPackWebOrders reads the three exact paths", async () => {
  const db = makeFakeDb({
    users: { yusuf: { posAccess: { isActive: true }, permFlags: { warehouse: true } }, other: { posAccess: { isActive: true } } },
    pos: { device_sessions: { yusuf: till2(), other: till2({ tillId: "till-1" }) } },
  });
  assert.equal(await canPackWebOrders(db, "yusuf", staff, NOW), true);
  assert.equal(await canPackWebOrders(db, "other", staff, NOW), false);
  assert.equal(await canPackWebOrders(db, "nobody", staff, NOW), false);
  assert.equal(await canPackWebOrders(db, "", staff, NOW), false);
});
