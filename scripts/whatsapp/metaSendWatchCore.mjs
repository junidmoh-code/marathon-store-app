// S114 Meta WhatsApp send watchdog: pure decision logic (no I/O). See meta-send-watch.mjs.

export const WINDOW_MS = 10 * 60e3;
export const TOKEN_WARN_MS = 7 * 24 * 3600e3;
export const FAIL_THRESHOLD = 3; // alert when count > 3
export const ANALYTICS_SPAN_MS = 3 * 3600e3;
export const ANALYTICS_LAG_MS = 30 * 60e3;
export const MIN_SENT = 30;
export const MIN_RATIO = 0.6;
export const ERROR_RUNS = 3;
export const REALERT_MS = 60 * 60e3;
export const REALERT_BY_KEY = { token: 24 * 3600e3 };
// Input -> cause key it is responsible for. When the input could not be read, that key is "held":
// its alert state is left untouched and it is never reported as cleared.
export const INPUT_KEY = { failures: "send-failures", tokenInfo: "token", health: "health", analytics: "delivery" };
export const TOKEN_REJECTED_LINE = "Meta WhatsApp token rejected (code 190): rotate in Business Settings > System users https://business.facebook.com/settings/system-users , then `gcloud secrets versions add meta-whatsapp-token`";
export const INPUTS = ["failures", "tokenInfo", "health", "analytics"];

export function countFailures(logEntries, nowMs, windowMs = WINDOW_MS) {
  const byOutcome = {};
  const samples = [];
  let count = 0;
  for (const e of logEntries || []) {
    if (!e || e.outcome === "sent") continue;
    const t = Number(e.timestampMs);
    if (!Number.isFinite(t) || t < nowMs - windowMs || t > nowMs) continue;
    count++;
    const o = e.outcome || "unknown";
    byOutcome[o] = (byOutcome[o] || 0) + 1;
    if (samples.length < 3) samples.push({ templateName: e.templateName, outcome: o, error: e.error });
  }
  return { count, byOutcome, samples };
}

// Sum sent/delivered over data points in [now-3h, now-30min] (Meta lags). Points are {start,end,sent,delivered}, seconds.
export function analyticsTotals(analytics, nowMs) {
  const pts = analytics?.data_points ?? analytics?.analytics?.data_points ?? [];
  const from = (nowMs - ANALYTICS_SPAN_MS) / 1000;
  const to = (nowMs - ANALYTICS_LAG_MS) / 1000;
  let sent = 0, delivered = 0;
  for (const p of pts) {
    const start = Number(p.start), end = Number(p.end ?? p.start);
    if (!(start >= from) || !(end <= to)) continue;
    sent += Number(p.sent) || 0;
    delivered += Number(p.delivered) || 0;
  }
  return { sent, delivered };
}

const hasErr = (x) => x && typeof x === "object" && "error" in x && x.error;
// Meta says the token is bad: error code 190 or HTTP 401 (kept on the settled value by the runner).
const isAuthErr = (x) => hasErr(x) && (Number(x.code) === 190 || Number(x.status) === 401);

export function judge({ failures, tokenInfo, health, analytics, nowMs, consecutiveErrors = {} } = {}) {
  const causes = [];
  const next = {};
  const held = [];
  const inputs = { failures, tokenInfo, health, analytics };
  const tokenRejected = [tokenInfo, health, analytics].some(isAuthErr);
  if (tokenRejected) causes.push({ key: "token-rejected", line: TOKEN_REJECTED_LINE }); // own key: an earlier 24 h expiry warning must not hide it

  for (const name of INPUTS) {
    const v = inputs[name];
    if (isAuthErr(v)) { next[name] = 0; held.push(INPUT_KEY[name]); continue; } // held: no "back to normal" while the token is dead // reported as the token cause, not as a watch error
    if (hasErr(v)) {
      held.push(INPUT_KEY[name]);
      next[name] = (consecutiveErrors[name] || 0) + 1;
      if (next[name] >= ERROR_RUNS) {
        causes.push({ key: `watch-error-${name}`, line: `Meta send watchdog could not read ${name} for ${next[name]} runs in a row: ${String(v.error).slice(0, 200)}` });
      }
    } else next[name] = 0;
  }

  if (failures && !hasErr(failures) && failures.count > FAIL_THRESHOLD) {
    const outs = Object.entries(failures.byOutcome || {}).map(([k, n]) => `${k} ${n}`).join(", ");
    const s = (failures.samples || [])[0];
    const eg = s ? `, e.g. ${s.templateName || "?"}: ${String(s.error ?? "").slice(0, 200)}` : "";
    causes.push({ key: "send-failures", line: `Meta WhatsApp sends failed ${failures.count} times in the last 10 minutes (${outs})${eg}` });
  }

  if (tokenInfo && !hasErr(tokenInfo)) {
    const d = tokenInfo.data ?? tokenInfo;
    const exp = Number(d.expires_at) || 0;
    if (tokenRejected) {
      // already reported as rejected
    } else if (d.is_valid === false) {
      causes.push({ key: "token", line: "Meta WhatsApp token is no longer valid (debug_token is_valid=false)" });
    } else if (exp > 0 && exp * 1000 - nowMs <= TOKEN_WARN_MS) {
      const days = Math.max(0, (exp * 1000 - nowMs) / 86400e3).toFixed(1);
      causes.push({ key: "token", line: `Meta WhatsApp token expires in ${days} days (${new Date(exp * 1000).toISOString().slice(0, 10)})` });
    }
  }

  if (health && !hasErr(health)) {
    const hs = health.health_status ?? health;
    const blocked = [];
    if (hs.can_send_message === "BLOCKED") blocked.push("overall");
    const descs = [];
    for (const e of hs.entities || []) {
      if ((e.entity_type === "PHONE_NUMBER" || e.entity_type === "WABA") && e.can_send_message === "BLOCKED") {
        blocked.push(e.entity_type);
        for (const er of e.errors || []) descs.push(er.error_description || er.error_code || "?");
      }
    }
    if (blocked.length) {
      causes.push({ key: "health", line: `Meta WhatsApp health: sending BLOCKED (${[...new Set(blocked)].join(", ")})${descs.length ? ": " + descs.join("; ").slice(0, 400) : ""}` });
    }
  }

  if (analytics && !hasErr(analytics)) {
    const { sent, delivered } = analyticsTotals(analytics, nowMs);
    if (sent >= MIN_SENT && delivered / sent < MIN_RATIO) {
      causes.push({ key: "delivery", line: `Meta WhatsApp delivery low: ${delivered} delivered of ${sent} sent (${Math.round((delivered / sent) * 100)}%) between 3h and 30min ago` });
    }
  }

  return { causes, consecutiveErrors: next, held };
}

// state: {lastAlert: {key: ms}}
export function dueAlerts(causes, state, nowMs, held = []) {
  const lastAlert = { ...(state?.lastAlert || {}) };
  const present = new Set([...causes.map((c) => c.key), ...held]);
  const due = [];
  for (const c of causes) {
    const last = lastAlert[c.key];
    if (last === undefined || nowMs - last >= (REALERT_BY_KEY[c.key] ?? REALERT_MS)) {
      due.push(c);
      lastAlert[c.key] = nowMs;
    }
  }
  const cleared = [];
  for (const k of Object.keys(lastAlert)) {
    if (!present.has(k)) { cleared.push(k); delete lastAlert[k]; }
  }
  return { due, cleared, state: { ...(state || {}), lastAlert } };
}
