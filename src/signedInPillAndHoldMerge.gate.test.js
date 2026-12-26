// ─── OWNER DIRECTIVES 2026-08-08 (second pass), PINNED AGAINST THE SOURCE ────
// Run: npx vitest run src/signedInPillAndHoldMerge.gate.test.js
//
// House pattern (UserManagement.gate.test.jsx): App.jsx is a 17k-line monolith
// whose components are not exported, so the artefact under test is the source
// itself. The first pass of these directives kept On Hold alive as exception
// rows inside the queue — the owner ruled that shape WRONG on 2026-08-08:
// On Hold is ABOLISHED from the refill surface, not relocated. Each block pins
// one directive of the corrected spec:
//
//   1. THE PILL IS GONE — unchanged from the first pass.
//   2. ON HOLD IS ABOLISHED — no exception rows, no held cards, no hold badge,
//      no customer name or order number anywhere on the refill surface; the
//      hold's request is an ordinary row.
//   3. BOTH CUSTOMER MESSAGES ARE SERVER-SIDE — REVISED AGAIN 2026-08-19 (2nd).
//      The owner has now restored order_tomorrow as well, so a held customer is
//      told TWICE: "scheduled for tomorrow" at this transition, "ready to
//      collect" at fulfil. What this block pins is unchanged in spirit and is
//      the whole point of it — NEITHER send may come from a client, and the
//      refill surface still messages nobody. The count assertion below is what
//      keeps the restored message from sneaking back in as a fire-and-forget.
//   4. THE GATE IS PRESENTATION-ONLY — stock writes never consult the release
//      windows, and the engine sources know nothing of them.
//   5. ONE LIST, ONE DESIGN — the per-origin row components are gone; every
//      request renders through RefillQueue.
import { appSource } from "./testing/appSource.cjs";
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
const SRC = appSource();
const Q = readFileSync(join(HERE, "components/stock/RefillQueue.jsx"), "utf8");

describe("1 · the Signed-in pill is gone from every screen", () => {
  it("no component renders the 'Signed in:' wrapper", () => {
    expect(SRC).not.toMatch(/Signed in:\s*</);
  });

  it("the UserIndicator component and its shell wiring are deleted", () => {
    expect(SRC).not.toContain("function UserIndicator");
    expect(SRC).not.toContain("showIndicator");
    expect(SRC).not.toContain("indicatorLabel");
  });

  // Sky home (2026-11-02): one home for every width — no desktop/mobile
  // split. The name is declared once and shown in the account sheet behind
  // the user button, beside the one sign-out.
  it("the home declares the bare name ONCE and hands it to the account sheet", () => {
    const roleSelector = SRC.slice(SRC.indexOf("function RoleSelector"), SRC.indexOf("function HomeSignOutRow"));
    expect(roleSelector).toContain('const name = homePerm?.displayName || homePerm?.username || homeUser?.email?.split("@")[0] || "there"');
    expect(roleSelector.match(/const name = homePerm/g)).toHaveLength(1);
    expect(roleSelector).not.toContain("if (isDesktop)");
    expect(roleSelector).toContain("account={{\n        name,");
  });

  it("the account sheet renders the name", () => {
    const home = readFileSync(join(HERE, "components/sky/SkyHome.jsx"), "utf8");
    expect(home).toContain('<span className="id-set__big">{account.name}</span>');
  });

  it("the ONE sign-out is still the red row on home — nowhere else", () => {
    expect(SRC.match(/<HomeSignOutRow name=\{name\} onSignOut=\{homeSignOut\} \/>/g)).toHaveLength(1);
    expect(SRC).toContain("function HomeSignOutRow");
  });
});

describe("2 · On Hold is ABOLISHED from the refill surface — not relocated", () => {
  it("the exception rows, held cards and their response node are gone from App.jsx", () => {
    for (const dead of ["OnHoldExceptionRows", "heldCardVisible", "holdInfoByRequestId", "holdRows",
                        "source_onhold_responses", "onHoldEventsFromLog", "heldItemsFor", "onHoldMerged"]) {
      expect(SRC, `${dead} must not survive anywhere in App.jsx`).not.toContain(dead);
    }
  });

  it("the queue renders NOTHING that marks a hold — no badge, no order id, no customer name", () => {
    for (const dead of ["CUSTOMER HOLD", "Customer waiting", "customerName", "orderNumber", "orderId", "holdInfo"]) {
      expect(Q, `${dead} must not appear in RefillQueue.jsx`).not.toContain(dead);
    }
  });

  it("the Held/On-hold counters are gone from the SOURCE chrome and the home badge", () => {
    // Scoped to SourceView: the WAREHOUSE orders surface keeps its On Hold
    // status tab and counter — that is the customer-facing coming_tomorrow
    // path, deliberately outside the refill surface.
    const sourceView = SRC.slice(SRC.indexOf("function SourceView"), SRC.indexOf("// ─── RETURNS VIEW"));
    expect(sourceView.length).toBeGreaterThan(1000);
    expect(sourceView).not.toContain(">On hold</div>");
    expect(sourceView).not.toContain(">Held</span>");
    expect(SRC).not.toContain("onHoldCount");
    // the home Source badge counts sales only
    expect(SRC).toContain("const sourceBadge = (restockToday || []).length;");
  });
});

describe("3 · both customer messages fire server-side; the raise/withdraw links live on", () => {
  it("NO CLIENT sends the hold-placed message — restored 2026-08-19, but as a server trigger", () => {
    // order_tomorrow is back (owner restoration): staff mark an order coming
    // tomorrow, the customer is told immediately, exactly as before e115cde.
    // What must never come back is the DELIVERY shape — the deleted line was
    // `sendWhatsAppTemplate(order.customerPhone, "order_tomorrow", [order.id])`
    // in updateStatus, a fire-and-forget with no double-tap guard. The send now
    // hangs off /orders/{id}/status, behind a create-once claim.
    expect(SRC).not.toMatch(/sendWhatsAppTemplate\([^)]*order_tomorrow/);
    expect(SRC).not.toMatch(/COMING_TOMORROW\)\s*\n?\s*sendWhatsAppTemplate/);
  });

  it("the restored trigger is the ONE producer, keyed on the coming_tomorrow transition", () => {
    const FN = readFileSync(join(HERE, "../functions/index.js"), "utf8");
    const LIB = readFileSync(join(HERE, "../functions/lib/order-tomorrow-notify.cjs"), "utf8");
    expect(FN).toMatch(/ref:\s*"\/orders\/\{orderId\}\/status"/);
    expect(FN).toMatch(/exports\.orderTomorrowNotify\s*=\s*onValueWritten\(/);
    // No new send path: the existing outbox producer, injected.
    // [^}]*? not [\s\S]*? — bounded to the call's own argument object, so the
    // match cannot wander into a later function's body (CodeRabbit #386).
    expect(FN).toMatch(/notifyOrderTomorrow\(\{[^}]*?enqueueWhatsApp,/);
    expect(LIB).toMatch(/const TEMPLATE\s*=\s*"order_tomorrow";/);
    expect(LIB).toMatch(/if\s*\(after !== STATE\)\s*return\s*\{\s*sent:\s*false,\s*skipped:\s*"not_coming_tomorrow"\s*\}/);
    expect(LIB).toMatch(/if\s*\(before === STATE\)\s*return\s*\{\s*sent:\s*false,\s*skipped:\s*"no_transition"\s*\}/);
    // It must not reach into PR #385's record. The module's header explains at
    // length what it deliberately does NOT touch, so prose naming a node must
    // not read as a reference to it — but stripping comments by regex is the
    // wrong way to arrange that (CodeRabbit #386): the patterns also match
    // inside string literals, so a future edit that put `holdLink` in a string
    // the stripper ate would turn this into a silent false PASS. A guard that
    // can stop guarding without saying so is worse than no guard.
    //
    // Anchor to the CODE instead. Everything above `const TEMPLATE` is header;
    // everything below is the module. No stripping, nothing to fool.
    const codeStart = LIB.indexOf("const TEMPLATE");
    expect(codeStart, "the module must still declare TEMPLATE").toBeGreaterThan(-1);
    const LIB_CODE = LIB.slice(codeStart);
    expect(LIB_CODE).not.toContain("holdLink");
    expect(LIB_CODE).not.toContain("refill_requests");
    // The behavioural half of this claim is functions/test/order-tomorrow-notify
    // test 5, which drives the notifier against a real refill_requests record
    // and asserts it comes back byte-identical.
  });

  it("the queue itself messages nobody — this is what keeps the list untouchable", () => {
    // The reinstated send hangs off the WRITE the Fulfil action already makes,
    // not off the button, precisely so this file stays empty of customer
    // vocabulary. A hold line is an ordinary request row: no badge, no order
    // number, no customer name, no second button.
    for (const banned of ["sendWhatsApp", "order_ready", "order_tomorrow", "customerPhone", "holdLink", "notify"]) {
      expect(Q, `${banned} must not appear in RefillQueue.jsx`).not.toContain(banned);
    }
  });

  it("no CLIENT fires the availability message — the send is the server's", () => {
    // A client-side fire-and-forget is how the same message reached real
    // customers 2-5 times and got the gateway number banned. The only
    // sendWhatsAppTemplate calls left in App.jsx are the three long-standing
    // order-status ones (placed / ready / out of stock).
    expect(SRC.match(/sendWhatsAppTemplate\(/g)).toHaveLength(4);   // 1 declaration + 3 call sites
    expect(SRC).not.toMatch(/refill_requests[^\n]*fulfilled[^\n]*sendWhatsApp/);
  });

  it("the hold RAISES the re-link the server send needs — stored, rendered nowhere", () => {
    const PLAN = readFileSync(join(HERE, "components/stock/onHoldRefill.js"), "utf8");
    expect(PLAN).toContain("export function holdCustomerLink");
    expect(PLAN).toContain("holdLink: holdCustomerLink(order, saDate)");
    expect(PLAN).toContain("notifyOnFulfil: !!phone");
    // Nothing on the refill surface reads it.
    expect(Q).not.toContain("holdLink");
  });

  it("the server trigger is the ONE producer, keyed on the fulfil transition", () => {
    const FN = readFileSync(join(HERE, "../functions/index.js"), "utf8");
    const LIB = readFileSync(join(HERE, "../functions/lib/hold-availability-notify.cjs"), "utf8");
    // Whitespace-tolerant (CodeRabbit #385): a formatter run must not be able to
    // report the trigger as missing. The mutation harness keeps its own EXACT
    // anchors — it WANTS to notice text drift, this gate does not.
    expect(FN).toMatch(/ref:\s*"\/refill_requests\/\{requestId\}\/status"/);
    expect(FN).toMatch(/exports\.holdAvailabilityNotify\s*=\s*onValueWritten\(/);
    // No new send path: the existing outbox producer, injected.
    expect(FN).toMatch(/notifyHoldAvailability\(\{[\s\S]*?enqueueWhatsApp,/);
    expect(LIB).toMatch(/const TEMPLATE\s*=\s*"order_ready";/);
    expect(LIB).toMatch(/if\s*\(after !== "fulfilled"\)\s*return\s*\{\s*sent:\s*false,\s*skipped:\s*"not_fulfilled"\s*\}/);
    expect(LIB).toMatch(/if\s*\(before === "fulfilled"\)\s*return\s*\{\s*sent:\s*false,\s*skipped:\s*"no_transition"\s*\}/);
  });

  it("a hold raises NOTHING (Junid, 1 Nov 2026: the refill scan is the only requester)", () => {
    expect(SRC).not.toContain("onHoldRefillPlan(");
    expect(SRC).not.toContain("patch.onHoldRefillRequestId = plan.requestId;");
    expect(SRC).not.toContain('stampRecord(plan.record, "hold")');
    expect(SRC).toContain("ON HOLD RAISES NOTHING (Junid, 1 Nov 2026)");
  });

  it("releasing a hold still withdraws its still-open ask (holdReleaseUpdate)", () => {
    expect(SRC).toMatch(/holdReleaseUpdate\(order, status/);
    // The patch carries the device stamp (src/device/deviceStamp.js) on top.
    expect(SRC).toContain('if (live && live.status === "open") await update(reqRef, stampPatch(rel.patch, "hold-released"));');
  });

  it("the rest of the customer-facing coming_tomorrow path is intact (status stamp, TV, insights)", () => {
    expect(SRC).toContain("if (status === STATUS.COMING_TOMORROW) patch.comingTomorrowAt = now;");
    expect(SRC).toContain("TV_COMING_TOMORROW_VISIBLE_MS");
    expect(SRC).toMatch(/refillRequestId: patch\.onHoldRefillRequestId/);
  });
});

describe("4 · the release gate changes VISIBILITY only — stock writes are untouched", () => {
  it("the request-row movement calls keep their exact shape (types, reasons, idempotency key)", () => {
    expect(Q).toContain('type: "transfer_out", productId: r.productId, size: r.size, qty: q,');
    expect(Q).toContain('type: "received", productId: r.productId, size: r.size, qty: q,');
    expect(Q).toContain("reason: `${DEST_LOC}_auto_refill`");
    expect(Q).toContain("reason: `${DEST_LOC}_refill_uncounted`");
    // Tranche-safe idempotency: the FIRST send keeps the historic bare rrf_ id
    // (byte-identical to every movement written before partials existed);
    // later tranches suffix the units already sent. Both applyMovement calls
    // and the fulfilledBy audit record share the ONE computed id.
    expect(Q).toContain("const mvId = already === 0 ? `rrf_${r.id}` : `rrf_${r.id}_${already}`;");
    const reqBlock = Q.slice(Q.indexOf("const fulfilRequest"), Q.indexOf("const rejectRequest"));
    expect(reqBlock.match(/movementId: mvId,/g)).toHaveLength(3);   // both applyMovement branches + the fulfilledBy audit record
    // appliedQty, not the raw pick: a retry credits what the recorded movement
    // actually carried (the sourceMovementDedupe idiom).
    expect(reqBlock).toContain("fulfilledBy`]: { movementId: mvId, qty: appliedQty,");
  });

  it("the sale-row movement calls keep the Source contract byte-for-byte", () => {
    expect(Q).toContain('const SOURCE_REFILL_REASON = "source_refill";');
    expect(Q).toContain('const SOURCE_UNCOUNTED_REASON = "source_uncounted_send";');
    expect(Q).toContain("allowNegative: true,");
    expect(Q).toContain("checkSourceMovementDuplicate");
  });

  it("the fulfil/reject paths — the only stock writers here — never consult the window gate", () => {
    const writers = Q.slice(Q.indexOf("const fulfilRequest"), Q.indexOf("// URGENT OVERRIDE"));
    expect(writers).toContain("applyMovement");
    for (const gate of ["isReleased", "partitionReleased", "earlyRelease"]) {
      expect(writers, `${gate} must not appear in a write path`).not.toContain(gate);
    }
  });

  it("the engine sources know nothing of the gate — cadence and writes exactly as deployed", () => {
    for (const enginePath of ["../functions/lib/refill-engine.cjs", "../functions/refill-scan.cjs"]) {
      const ENGINE = readFileSync(join(HERE, enginePath), "utf8");
      expect(ENGINE).not.toMatch(/releaseWindows|earlyRelease|isReleased|partitionReleased/);
    }
  });
});

describe("5 · one list, one design — the per-origin row components are gone", () => {
  it("the old Source row components no longer exist", () => {
    for (const dead of ["function SourceTodayTab", "function SourceHistoryTab", "function SourceFulfilPanel",
                        "function PendingCard", "function CompletedCard"]) {
      expect(SRC).not.toContain(dead);
    }
  });

  it("both hub tabs mount the ONE queue with the sale rows folded in", () => {
    expect(SRC).toContain("<RefillQueue products={products} dest={h} lineFilter={lineFilter}");
    expect(SRC).toContain("saleRows={activeSaleRows}");
    expect(SRC).toContain("completedSale={activeCompletedSale}");
  });

  it("the divergent action wording is dead: nothing says 'Transfer to Hub' as a row action", () => {
    expect(Q).not.toMatch(/Transfer \$\{totalPick\}|Transfer to \$/);
    expect(SRC).not.toContain("Transfer ${totalPick}");
  });
});
