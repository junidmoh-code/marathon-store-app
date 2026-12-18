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
// A key ending in "*" is a prefix: every alert key starting with it is held (staff has per-hub keys).
export const INPUT_KEY = { failures: "send-failures", tokenInfo: "token", health: "health", analytics: "delivery", staff: "staff-*" };
export const TOKEN_REJECTED_LINE = "Meta WhatsApp token rejected (code 190): rotate in Business Settings > System users https://business.facebook.com/settings/system-users , then `gcloud secrets versions add meta-whatsapp-token`";
export const INPUTS = ["failures", "tokenInfo", "health", "analytics", "staff"];
export const STAFF_ALARM_MS = 10 * 60e3;
export const STAFF_SILENT_MS = 20 * 60e3;
export const STAFF_MIN_ORDERS = 3;
export const STAFF_TOKENFAIL_MAX = 5; // alert when count > 5
const JHB_OFFSET_MS = 2 * 3600e3; // Africa/Johannesburg is UTC+2 all year (no DST)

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

// Every day 08:00-17:30 Africa/Johannesburg (shops trade on Sundays too: ~300 orders on Sun 13 Dec).
export function isStaffHours(nowMs) {
  const d = new Date(nowMs + JHB_OFFSET_MS);
  const day = d.getUTCDay(), min = d.getUTCHours() * 60 + d.getUTCMinutes();
  return day >= 0 && min >= 8 * 60 && min <= 17 * 60 + 30;
}

// entries: {timestampMs, kind: "sent"|"alarm"|"tokenfail"|"skip", hub, delivered, tokens, code, text?, pruned?}
export function judgeStaff({ entries, nowMs, ordersPlaced20m } = {}) {
  const causes = [];
  const inWin = (e, ms) => { const t = Number(e?.timestampMs); return Number.isFinite(t) && t >= nowMs - ms && t <= nowMs; };
  const all = (entries || []).filter((e) => e && Number.isFinite(Number(e.timestampMs)) && Number(e.timestampMs) <= nowMs);

  const alarms = all.filter((e) => e.kind === "alarm" && inWin(e, STAFF_ALARM_MS)).sort((a, b) => a.timestampMs - b.timestampMs);
  if (alarms.length) {
    causes.push({ key: "staff-alarm", line: `Staff new-order push: ${alarms.length} alarm(s) in 10 min, e.g. ${String(alarms[0].text ?? "").slice(0, 300)}` });
  }

  const sent = all.filter((e) => e.kind === "sent");
  if (isStaffHours(nowMs) && Number(ordersPlaced20m) >= STAFF_MIN_ORDERS && !sent.some((e) => inWin(e, STAFF_SILENT_MS))) {
    causes.push({ key: "staff-silent", line: `Staff new-order push silent: ${ordersPlaced20m} orders placed in 20 min but no staff push sent` });
  }

  const newest = {};
  for (const e of sent) if (e.hub && (!newest[e.hub] || e.timestampMs > newest[e.hub].timestampMs)) newest[e.hub] = e;
  for (const [hub, e] of Object.entries(newest)) {
    if (Number(e.delivered) === 0 || Number(e.tokens) === 0) { // a hub with one device is legitimate; none is not
      causes.push({ key: `staff-devices-${hub}`, line: `Staff push for ${hub}: last send reached ${e.delivered ?? "?"} of ${e.tokens ?? "?"} device(s); few or no staff devices registered` });
    }
  }

  const transient = all.filter((e) => e.kind === "tokenfail" && !e.pruned && inWin(e, STAFF_ALARM_MS));
  if (transient.length > STAFF_TOKENFAIL_MAX) {
    const codes = [...new Set(transient.map((e) => e.code || "?"))].slice(0, 3).join(", ");
    causes.push({ key: "staff-tokenfail", line: `Staff push: ${transient.length} transient token failures in 10 min (${codes})` });
  }
  return causes;
}

export function judge({ failures, tokenInfo, health, analytics, staff, nowMs, consecutiveErrors = {} } = {}) {
  const causes = [];
  const next = {};
  const held = [];
  const inputs = { failures, tokenInfo, health, analytics, staff };
  const tokenRejected = [tokenInfo, health, analytics].some(isAuthErr);
  if (tokenRejected) causes.push({ key: "token-rejected", line: TOKEN_REJECTED_LINE }); // own key: an earlier 24 h expiry warning must not hide it

  for (const name of INPUTS) {
    const v = inputs[name];
    if (name === "staff" && v === undefined) continue; // optional input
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

  if (staff && !hasErr(staff)) causes.push(...judgeStaff({ ...staff, nowMs }));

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
  const prefixes = held.filter((k) => k.endsWith("*")).map((k) => k.slice(0, -1));
  const isHeld = (k) => prefixes.some((p) => k.startsWith(p));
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
    if (!present.has(k) && !isHeld(k)) { cleared.push(k); delete lastAlert[k]; }
  }
  return { due, cleared, state: { ...(state || {}), lastAlert } };
}
