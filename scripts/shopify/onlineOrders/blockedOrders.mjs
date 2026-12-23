// ── What happens to a blocked customer's order (Junid, 21 Dec 2026) ───────────
// blockList.mjs records the hit; this carries it out, once, however often it is run or restarted:
// tell Junid → cancel on Shopify (no Shopify refund) → ask PayFast by email to refund the full amount
// to the original payment method → one short email to the customer → watch for PayFast's answer.
// Everything outside is injected (Shopify, mail, clock, saving), so all of it is tested with fakes.
//
// EVERY EMAIL IS SENT AT MOST ONCE: its Message-ID is fixed, "about to send" is saved before sending,
// and after a crash or an unclear failure the Sent folder is asked before it is ever sent again.

export const JUNID_TO = "gunidmoh@gmail.com";
export const PAYFAST_TO = "financialops@payfast.help"; // where the 21 Dec manual refund request was processed from
export const MERCHANT_ID = "17423075";
const MIN = 60e3, DAY = 86400e3;
export const RETRY_SEND_MS = 10 * MIN;
export const STUCK_MS = 30 * MIN;
export const CHASE_MS = 3 * DAY;
export const LATE_MS = 21 * DAY; // of the 30 the customer was promised

export const ORDER_Q = `query ($id: ID!) { order(id: $id) {
  id name createdAt cancelledAt displayFulfillmentStatus email
  transactions(first: 50) { kind status gateway amountSet { shopMoney { amount } } receiptJson } } }`;
export const CANCEL_M = `mutation ($orderId: ID!, $staffNote: String) {
  orderCancel(orderId: $orderId, reason: OTHER, restock: true, notifyCustomer: false,
    refundMethod: { originalPaymentMethodsRefund: false }, staffNote: $staffNote) {
    job { id } orderCancelUserErrors { field message } } }`;

const cents = (t) => Math.round(Number(t?.amountSet?.shopMoney?.amount) * 100) || 0;
export const rand = (c) => `R${(c / 100).toFixed(2)}`;
function receipt(t) {
  try { return typeof t.receiptJson === "string" ? JSON.parse(t.receiptJson) || {} : t.receiptJson || {}; }
  catch { return {}; }
}

/** Pure: what is owed back and whether PayFast can simply be asked for it. */
export function refundPlan(order, { canRequest = true } = {}) {
  const ok = (t) => t.status === "SUCCESS";
  const sales = (order.transactions ?? []).filter((t) => (t.kind === "SALE" || t.kind === "CAPTURE") && ok(t));
  const paid = sales.reduce((n, t) => n + cents(t), 0);
  const back = (order.transactions ?? []).filter((t) => t.kind === "REFUND" && (ok(t) || t.status === "PENDING")).reduce((n, t) => n + cents(t), 0);
  const owed = paid - back;
  if (paid <= 0) return { status: "manual", amountCents: 0, paidCents: 0, why: "Shopify shows no successful payment on the order" };
  if (owed <= 0) {
    const pending = (order.transactions ?? []).some((t) => t.kind === "REFUND" && t.status === "PENDING");
    return pending
      ? { status: "manual", amountCents: 0, paidCents: paid, why: "Shopify shows a refund still PENDING; check that it completes" }
      : { status: "none", amountCents: 0, paidCents: paid, why: "Shopify already shows it all refunded" };
  }
  const payfast = sales.length === 1 && /payfast/i.test(sales[0].gateway) ? String(receipt(sales[0]).payment_id ?? "") : "";
  if (!canRequest || !payfast) return { status: "manual", amountCents: owed, paidCents: paid, why: "it was not paid as one PayFast payment on the Marathon account" };
  return { status: "request", amountCents: owed, paidCents: paid, paymentId: payfast };
}

export const refundSubject = (name) => `Manual refund request - merchant ID ${MERCHANT_ID} - order ${name}`;
function refundMail(rec) {
  return {
    to: PAYFAST_TO,
    subject: refundSubject(rec.name),
    body: `Hi PayFast team,

Please refund this payment on merchant ${MERCHANT_ID} (Marathon Club) to the original payment method:

Order: ${rec.name}
PayFast payment ID: ${rec.refund.paymentId}
Transaction date: ${rec.orderDate}
Amount paid: ${rand(rec.refund.paidCents)}
Amount to refund: ${rand(rec.refund.amountCents)}

The order is cancelled and nothing will be shipped. Please refund this once only and reply to confirm.

Thank you,
Marathon Club`,
  };
}
function customerMail(rec, to) {
  const money = rec.refund.amountCents > 0 ? ` The full amount paid, ${rand(rec.refund.amountCents)}, will be refunded to your original payment method within 30 days of purchase.` : " The amount paid will be refunded within 30 days of purchase.";
  return {
    to,
    subject: `Your Marathon Club order ${rec.name}`,
    body: `Hello,

Your order ${rec.name} has been cancelled under the standing notice from Marathon Club management.${money}

Marathon Club`,
  };
}
const toJunid = (rec, what, body) => ({ to: JUNID_TO, subject: `[S134-BLOCKLIST] ${rec.name}: ${what}`, body });

/** Is this reply PayFast saying the money HAS gone back? Unsure reads as no: the case stays open and Junid sees the words. */
export function saysRefunded(text) {
  const own = String(text ?? "").split(/\n\s*(?:>|On .{5,80}wrote:|From: |-----)/)[0].slice(0, 800);
  if (/\b(no|not|unable|cannot|can't|couldn't|fail(?:ed|ure)?|declin\w*|reject\w*|unsuccessful\w*)\b/i.test(own)) return false;
  return own.split(/(?<=[.!?])\s+/).some((s) =>
    (/\brefund\b[^.!?]{0,40}\b(?:has been|was) (?:successfully )?(?:processed|completed)\b/i.test(s) || /\b(?:has been|was) (?:successfully )?refunded\b/i.test(s))
    && !/\b(once|when|after|if|until|will|review|request)\b/i.test(s));
}

/**
 * Carry one hit as far as it will go now. `rec` is saved through deps.save after every step.
 * deps: { graphql, send({to,subject,body,messageId}), wasSent(messageId), replies(rec) → [{id,text}], save(rec), now(), log, canRequest }
 */
export async function processHit(rec, deps) {
  const { graphql, send, wasSent, replies, save, now, log = () => {} } = deps;
  if (rec.done) return rec;
  rec.mails ||= {};

  async function sendOnce(key, mail) {
    const m = (rec.mails[key] ||= { messageId: `<blocked-${rec.orderId}-${key}@marathonclub.co.za>` });
    if (m.sentAt) return true;
    try {
      if (m.tryingAt) {
        if (await wasSent(m.messageId)) { m.sentAt = m.tryingAt; await save(rec); return true; }
        if (now() - m.tryingAt < RETRY_SEND_MS) return false;
      }
      m.tryingAt = now();
      await save(rec);
      await send({ ...mail, messageId: m.messageId });
      m.sentAt = now();
      await save(rec);
      return true;
    } catch (e) {
      log(`  ✗ ${rec.name} ${key} email: ${String(e?.message || e)}`);
      return false;
    }
  }
  // One email for each KIND of trouble, so a later, different one is not silent.
  const stuck = async (kind, why) => {
    log(`  … ${rec.name}: ${why}`);
    if (now() - rec.foundAt >= STUCK_MS) {
      await sendOnce(`stuck-${kind}`, toJunid(rec, "needs a look", `The blocked customer's order ${rec.name} is off the packing list, but: ${why}.\nThe system keeps trying. Do not ship it.`));
    }
    return rec;
  };

  let order;
  const gid = `gid://shopify/Order/${rec.orderId}`;
  const read = async () => (await graphql(ORDER_Q, { id: gid })).order;
  try { order = await read(); } catch (e) { return stuck("read", `Shopify could not be read (${String(e?.message || e).slice(0, 120)})`); }
  if (!order) return stuck("missing", "Shopify does not return the order");
  rec.name = order.name || rec.name;
  rec.orderDate = String(order.createdAt).slice(0, 10);
  const plan = refundPlan(order, { canRequest: deps.canRequest !== false });

  await sendOnce("fired", toJunid(rec, "blocked customer's order", `A new order from a blocked customer was stopped.

Order: ${rec.name}
Matched on: ${rec.by.join(", ")}
Amount paid: ${rand(plan.paidCents)}

It was not put on the packing list. The system now cancels it, asks PayFast to refund it and emails the customer. You get another email only when PayFast answers or something needs you. Do not approve any other refund for this order (Shopify will not show the PayFast one).`));

  if (!order.cancelledAt) {
    if (order.displayFulfillmentStatus !== "UNFULFILLED") return stuck("fulfilled", "Shopify shows it (partly) fulfilled, so it was not cancelled or refunded");
    if (!rec.cancelAskedAt || now() - rec.cancelAskedAt >= RETRY_SEND_MS) {
      rec.cancelAskedAt = now();
      await save(rec);
      try {
        const res = await graphql(CANCEL_M, { orderId: gid, staffNote: "Blocked customer: cancelled automatically. PayFast is asked by email to refund; do not refund again here." }, { mutation: true });
        const errs = res.orderCancel?.orderCancelUserErrors ?? [];
        if (errs.length) return stuck("refused", `Shopify refused the cancel (${errs.map((e) => e.message).join("; ").slice(0, 160)})`);
        order = await read(); // the cancel is a job: often done already, otherwise the next run sees it
      } catch (e) { return stuck("cancel", `the cancel failed (${String(e?.message || e).slice(0, 120)})`); }
    }
    if (!order?.cancelledAt) return stuck("pending", "Shopify has not finished cancelling it");
  }

  // Decided once and kept: a later run never re-decides what was already asked for.
  // Until a request has been tried, the balance is read afresh.
  if (!rec.refund || !rec.mails.refund) { rec.refund = plan; await save(rec); }
  const r = rec.refund;
  if (r.status === "request") {
    if (!(await sendOnce("refund", refundMail(rec)))) return stuck("refund", "the refund request to PayFast has not gone yet");
  } else if (r.status === "manual") {
    await sendOnce("manual", toJunid(rec, "refund needs you", `Order ${rec.name} is cancelled, but the refund (${rand(r.amountCents)}) was NOT requested automatically: ${r.why}. It is due within 30 days of ${rec.orderDate}.`));
  }

  if (order.email) await sendOnce("customer", customerMail(rec, order.email));
  if (!order.email || (!rec.mails.customer?.sentAt && now() - rec.foundAt >= STUCK_MS)) {
    await sendOnce("no-customer-email", toJunid(rec, "customer not emailed", `Order ${rec.name} is cancelled, but the customer's email has not gone${order.email ? " yet (the system keeps trying)" : ": the order has no email address"}.`));
  }

  if (r.status !== "request") {
    const told = r.status === "none" || rec.mails.manual?.sentAt;
    if (told && (order.email ? rec.mails.customer?.sentAt : rec.mails["no-customer-email"]?.sentAt) && rec.mails.fired?.sentAt) { rec.done = true; await save(rec); }
    return rec;
  }

  const sentAt = rec.mails.refund.sentAt;
  let answers = [];
  let readFailed = false;
  // The mailbox is shared: looked at once a quarter hour, not every pass.
  if (now() - (rec.repliesAt || 0) >= 15 * MIN) try { answers = await replies(rec); rec.repliesAt = now(); await save(rec); } catch (e) { readFailed = true; log(`  ✗ ${rec.name}: PayFast replies unreadable (${String(e?.message || e)})`); }
  rec.answered ||= [];
  for (const a of answers) {
    if (rec.answered.includes(a.id)) continue;
    const done = saysRefunded(a.text);
    const ok = await sendOnce(`reply-${rec.answered.length}`, toJunid(rec, done ? "PayFast says refunded" : "PayFast replied", `PayFast answered the refund request for ${rec.name} (${rand(r.amountCents)}).${done ? "" : " It does not clearly say the money has gone back, so please read it in the shop mailbox."}\n\nTheir words:\n${String(a.text).slice(0, 600)}`));
    if (!ok) break;
    rec.answered.push(a.id);
    if (done) r.confirmedAt = now();
    await save(rec);
  }
  if (r.confirmedAt) {
    if (order.email ? rec.mails.customer?.sentAt : rec.mails["no-customer-email"]?.sentAt) { rec.done = true; await save(rec); }
    return rec;
  }
  // "No answer" is only said when the mailbox has been read since the three days were up.
  if (!readFailed && !rec.answered.length && now() - sentAt >= CHASE_MS && rec.repliesAt >= sentAt + CHASE_MS) {
    const first = refundMail(rec);
    if (await sendOnce("chase", { ...first, subject: `Re: ${first.subject}`, body: `Hi PayFast team,\n\nFollowing up on our refund request below, which we have no answer to yet. If it is already refunded, please only confirm; do not refund twice.\n\n${first.body}` })) {
      await sendOnce("chase-junid", toJunid(rec, "no answer from PayFast yet", `No answer from PayFast in 3 days on the ${rand(r.amountCents)} refund for ${rec.name}. It was chased once.`));
    }
  }
  if (now() - Date.parse(order.createdAt) >= LATE_MS) {
    await sendOnce("late", toJunid(rec, "refund not confirmed", `The ${rand(r.amountCents)} refund for ${rec.name} is still not confirmed by PayFast. The customer was promised it within 30 days of ${rec.orderDate}.`));
  }
  return rec;
}
