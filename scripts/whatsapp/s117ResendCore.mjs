// S117 resend of WhatsApp templates Meta accepted but dropped (billing failure,
// 18 Dec 2026). Pure decision logic: no I/O, no clock reads, so every branch is
// testable. The runner is s117-resend-dropped.mjs.

// Copied from functions/index.js TEMPLATE_BODIES; the test holds them identical.
export const TEMPLATE_BODIES = {
  order_placed:      { params: 4, render: (p) => `Hi ${p[0]}! Your order #${p[1]} has been placed. ${p[2]} Size ${p[3]}. We'll notify you when it's ready! 👟` },
  order_ready:       { params: 2, render: (p) => `Hi ${p[0]}, your order #${p[1]} is ready to collect at Marathon Club. See you soon!` },
  rder_out_of_stock: { params: 1, render: (p) => `Sorry, #${p[0]} is out of stock. Please speak to our assistant 😔` },
  order_tomorrow:    { params: 1, render: (p) => `Your Marathon order ${p[0]} is scheduled for tomorrow. We will notify you when it is ready for collection.` },
};

// Position of the order id in `variables`, per template we understand.
const ORDER_ID_INDEX = { order_placed: 1, order_ready: 1, rder_out_of_stock: 0, order_tomorrow: 0 };

export const RECYCLE_MARGIN_MS = 5 * 60 * 1000;
const SA_OFFSET_MS = 2 * 3600 * 1000; // Africa/Johannesburg, no DST

export function renderText(templateName, params) {
  const e = TEMPLATE_BODIES[templateName];
  if (!e) return { ok: false, error: `Unknown templateName "${templateName}"` };
  if (!Array.isArray(params) || params.length !== e.params) return { ok: false, error: `Template "${templateName}" expects ${e.params} param(s)` };
  return { ok: true, text: e.render(params.map(String)) };
}

export function maskPhone(raw) {
  const d = String(raw || "").replace(/\D/g, "");
  return d.length >= 4 ? `***${d.slice(-4)}` : "***";
}

export const saDate = (ms) => new Date(ms + SA_OFFSET_MS).toISOString().slice(0, 10);

export function toMs(v) {
  if (v == null || v === "") return NaN;
  if (typeof v === "number") return v;
  return Date.parse(v);
}

export function orderIdOf(doc) {
  const i = ORDER_ID_INDEX[doc.templateName];
  if (i === undefined) return null;
  const v = (doc.variables || [])[i];
  return v == null || v === "" ? null : String(v);
}

// A recycled id: the order now at this key was created AFTER the message (plus a
// small margin), so it is a different order. An order created on an earlier day
// is NOT recycled: an order placed yesterday and made ready today is the same order.
export function isRecycled(order, outboxMs) {
  const oMs = toMs(order?.createdAt);
  if (!Number.isFinite(oMs) || !Number.isFinite(outboxMs)) return true; // unknowable: do not send
  return oMs > outboxMs + RECYCLE_MARGIN_MS;
}

const skip = (g, reason) => ({ decision: "skip", reason, to: g.to, orderId: g.orderId, templateName: null, variables: null, sourceDocId: g.newest.id });

// docs: { id, to, templateName, variables, status, createdAtMs, s117Test }
export function isIgnored(d) {
  return d.s117Test === true || String(d.id).startsWith("s117-");
}

// Returns an array of result rows (one per group or credit doc):
// { decision: "send"|"skip", reason, to, orderId, templateName, variables, renderedText?, sourceDocId }
export function decide({ windowDocs, postDocs = [], orders, endMs, nowMs }) {
  const results = [];
  const win = windowDocs.filter((d) => !isIgnored(d));
  const post = postDocs.filter((d) => !isIgnored(d));

  const groups = new Map();
  for (const d of win) {
    if (d.templateName === "store_credit_issued") {
      results.push({ decision: "skip", reason: "credit_not_resent_by_this_job", to: d.to, orderId: null, templateName: d.templateName, variables: null, sourceDocId: d.id });
      continue;
    }
    const orderId = orderIdOf(d);
    if (orderId === null) {
      results.push({ decision: "skip", reason: "template_not_in_scope", to: d.to, orderId: null, templateName: d.templateName, variables: null, sourceDocId: d.id });
      continue;
    }
    const key = `${d.to}|${orderId}`;
    if (!groups.has(key)) groups.set(key, { to: d.to, orderId, docs: [] });
    groups.get(key).docs.push(d);
  }

  for (const g of groups.values()) {
    g.docs.sort((a, b) => a.createdAtMs - b.createdAtMs || String(a.id).localeCompare(String(b.id)));
    g.newest = g.docs[g.docs.length - 1];
    g.oldest = g.docs[0];
    results.push(decideGroup(g, { post, orders, endMs, nowMs }));
  }
  return results;
}

function decideGroup(g, { post, orders, endMs, nowMs }) {
  const order = orders instanceof Map ? orders.get(g.orderId) : orders?.[g.orderId];
  if (order == null) return skip(g, "order_gone");
  if (order.channel === "online") return skip(g, "website_order");
  if (isRecycled(order, g.oldest.createdAtMs)) return skip(g, "order_id_reused");
  if (post.some((d) => d.to === g.to && orderIdOf(d) === g.orderId && d.status === "sent" && d.createdAtMs >= endMs)) {
    return skip(g, "told_after_recovery");
  }

  const newestOf = (t) => [...g.docs].reverse().find((d) => d.templateName === t);
  const status = order.status;
  let templateName, variables;

  if (status === "incoming") {
    const src = newestOf("order_placed");
    if (!src) return skip(g, "no_source_message");
    templateName = "order_placed"; variables = src.variables;
  } else if (status === "ready") {
    if (order.readyNotifyPending === true || toMs(order.notifyReadyAt) > nowMs) return skip(g, "ready_notice_held");
    const name = newestOf("order_ready")?.variables?.[0] ?? newestOf("order_placed")?.variables?.[0];
    if (name == null || name === "") return skip(g, "no_source_message");
    templateName = "order_ready"; variables = [name, g.orderId];
  } else if (status === "out_of_stock") {
    templateName = "rder_out_of_stock"; variables = [g.orderId];
  } else if (status === "coming_tomorrow") {
    if (!newestOf("order_tomorrow")) return skip(g, "no_source_message");
    templateName = "order_tomorrow"; variables = [g.orderId];
  } else {
    return skip(g, `done:${status}`);
  }

  const r = renderText(templateName, variables);
  if (!r.ok) return skip(g, "bad_params");
  return { decision: "send", reason: "send", to: g.to, orderId: g.orderId, templateName, variables, renderedText: r.text, sourceDocId: g.newest.id };
}

// The outbox doc to create, minus the server timestamp (the runner adds it).
export function buildOutboxDoc(row) {
  return {
    to: row.to,
    renderedText: row.renderedText,
    templateName: row.templateName,
    variables: row.variables,
    status: "pending",
    provider: null,
    // createdAt: server timestamp, added by the runner
    sentAt: null,
    messageId: null,
    attempts: 0,
    lastError: null,
    s117Resend: true,
    s117SourceDocId: row.sourceDocId,
  };
}

export const markerId = (sourceDocId) => `s117-${sourceDocId}`;

export function summarize(rows) {
  const byTemplate = {}, bySkip = {};
  for (const r of rows) {
    if (r.decision === "send") byTemplate[r.templateName] = (byTemplate[r.templateName] || 0) + 1;
    else bySkip[r.reason] = (bySkip[r.reason] || 0) + 1;
  }
  return { byTemplate, bySkip };
}

export function csvLine(cells) {
  return cells.map((c) => { const s = c == null ? "" : String(c); return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; }).join(",");
}
