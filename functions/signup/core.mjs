// ─── SIGN-UP WITH A WHATSAPP CODE: every decision (Junid, 26 Dec 2026, point 5) ──────────────────────────────────────
// Pure but for the parts handed in, so the unit tests and the made-up-data build run exactly this file.
//
// WHAT IT GIVES: a place on a waiting list, and a ticket that can ask one question: "am I still waiting?".
// WHAT IT NEVER GIVES: a Firebase sign-in, a /users record, or anything belonging to an account that exists already.
// It does not read or write /users at all. Approving somebody is a later piece of work and is not in here.
//
//   signup/codes/{number, keyed hash}   the one live code of a number (hashed), its limits and its lock
//   signup/callers/{address, hashed}    how often one caller asked today
//   signup/hour                         codes sent by everybody together this hour
//   signup/waiting/{number}             name, number, state "waiting", when. The server is its only writer.
//   signup/tickets/{ticket, hashed}     which number a phone proved, and until when
export const LIMITS = Object.freeze({
  codeMs: 10 * 60_000,          // a code works for 10 minutes
  gapMs: 60_000,                // one minute between codes to a number
  perNumberDay: 5,              // codes a number may get in a day; a failed send does not use one up ...
  triesPerNumberDay: 10,        // ... but no number gets more tries than this
  perCallerDay: 20,             // times one caller (one internet address) may ask in a day, for any number
  allPerHour: 40,               // codes to everybody together in an hour
  wrongCodes: 5,                // wrong codes in a row, also across new codes, before the lock
  lockMs: 24 * 3600_000,
  ticketMs: 30 * 86_400_000,
});
const ROOT = "signup";
const SA_MS = 2 * 3600_000;
const dayOf = (ms) => new Date(ms + SA_MS).toISOString().slice(0, 10);

/** A South African cell number as 27XXXXXXXXX, or null. Other countries: not offered. */
export function cellNumber(raw) {
  if (typeof raw !== "string" || raw.length > 30 || /[^\d\s()+.-]/.test(raw)) return null;
  let d = raw.replace(/\D/g, "");
  if (d.startsWith("0027")) d = d.slice(2);
  if (d.length === 10 && d[0] === "0") d = `27${d.slice(1)}`;
  return /^27[678]\d{8}$/.test(d) ? d : null;
}
export function cleanName(raw) {
  if (typeof raw !== "string") return null;
  const s = raw.replace(/[\p{C}<>]/gu, " ").replace(/\s+/g, " ").trim().slice(0, 60);
  return /\p{L}.*\p{L}/u.test(s) ? s : null;
}

/** May a new code go to this number now? → { refuse, waitMs? } or { next }. */
export function askDecision(cur, { now, hash, req, name, purpose }) {
  const r = cur || {};
  if (r.lockedUntil > now) return { refuse: "locked" };
  if (r.status !== "failed" && now - (r.sentAt ?? -Infinity) < LIMITS.gapMs) return { refuse: "wait", waitMs: LIMITS.gapMs - (now - r.sentAt) };
  const day = dayOf(now), same = r.day === day, good = same ? r.good || 0 : 0, tries = same ? r.tries || 0 : 0;
  if (good >= LIMITS.perNumberDay || tries >= LIMITS.triesPerNumberDay) return { refuse: "daily_limit" };
  return { next: { hash, req, name: name || null, purpose, sentAt: now, expiresAt: now + LIMITS.codeMs, status: "sending", day, good: good + 1, tries: tries + 1, wrong: r.lockedUntil ? 0 : r.wrong || 0, lockedUntil: null } };
}

/** Is this the code? Always answers { next } to store, with the outcome beside it. */
export function checkDecision(cur, { now, hash, req }) {
  if (!cur) return { outcome: "no_code", next: null };
  if (cur.lockedUntil > now) return { outcome: "locked", next: cur };
  if (!cur.hash || cur.req !== req) return { outcome: "no_code", next: cur };
  if (!(cur.expiresAt > now)) return { outcome: "expired", next: { ...cur, hash: null, req: null, name: null } };
  if (cur.hash === hash) return { outcome: "right", purpose: cur.purpose, name: cur.name || null, next: { ...cur, hash: null, req: null, name: null, wrong: 0 } };
  const wrong = (cur.wrong || 0) + 1;
  if (wrong >= LIMITS.wrongCodes) return { outcome: "locked", next: { ...cur, wrong, lockedUntil: now + LIMITS.lockMs, hash: null, req: null, name: null } };
  return { outcome: "wrong", left: LIMITS.wrongCodes - wrong, next: { ...cur, wrong } };
}

/**
 * d: { on, db, now(), makeCode(), makeToken(), mac(text), sendCode(number, code) → message id, failedLater?(id) → true/false }
 *   mac = a keyed hash (HMAC with a secret): a stolen copy of the list of codes cannot be tried out without the secret.
 * → handle({ data, caller })
 */
export function makeSignUp(d) {
  const at = (p) => d.db.ref(`${ROOT}/${p}`);
  const val = async (p) => (await at(p).once("value")).val();
  const no = (reason, more) => ({ ok: false, reason, ...more });
  // A transaction's first call can see null whatever is stored, so nothing below refuses because of null alone.
  const decide = async (ref, fn) => {
    let out;
    await ref.transaction((cur) => { out = fn(cur); return out.refuse ? undefined : out.next; });
    return out;
  };

  async function callerMayAsk(caller) {
    const day = dayOf(d.now());
    const out = await decide(at(`callers/${d.mac(`caller|${caller || "unknown"}`).slice(0, 32)}`), (cur) => {
      const n = cur?.day === day ? cur.n || 0 : 0;
      return n >= LIMITS.perCallerDay ? { refuse: true } : { next: { day, n: n + 1 } };
    });
    return !out.refuse;
  }

  async function ask(purpose, data, caller) {
    const number = cellNumber(data.number);
    if (!number) return no("bad_number");
    const name = purpose === "create" ? cleanName(data.name) : null;
    if (purpose === "create" && !name) return no("bad_name");
    if (!(await callerMayAsk(caller))) return no("caller_limit");
    // "Log in" says plainly that a number has no account. "Create" never says that a number is known: whoever holds the
    // phone finds out after the code, and nobody else does.
    if (purpose === "login" && !(await val(`waiting/${number}`))) return no("no_account");

    const requestId = d.makeToken(), code = d.makeCode(), now = d.now();
    const req = d.mac(`request|${requestId}`), ref = at(`codes/${d.mac(`number|${number}`)}`);
    const put = await decide(ref, (cur) => askDecision(cur, { now, req, name, purpose, hash: d.mac(`code|${number}|${requestId}|${code}`) }));
    if (put.refuse) return no(put.refuse, put.waitMs ? { waitSeconds: Math.ceil(put.waitMs / 1000) } : undefined);

    // Only this request's own record is marked, never a newer one.
    const mark = (failed) => decide(ref, (cur) => ({ next: !cur || cur.req !== req ? cur : failed ? { ...cur, status: "failed", hash: null, req: null, name: null, good: Math.max(0, (cur.good || 0) - 1) } : { ...cur, status: "sent" } }));
    const hour = Math.floor(now / 3600_000);
    const room = await decide(at("hour"), (cur) => { const n = cur?.hour === hour ? cur.n || 0 : 0; return n >= LIMITS.allPerHour ? { refuse: true } : { next: { hour, n: n + 1 } }; });
    if (room.refuse) { await mark(true); return no("busy"); }
    // failedLater (optional): WhatsApp takes a message for a number that has no WhatsApp and says so seconds later.
    try {
      const id = await d.sendCode(number, code);
      if (d.failedLater && (await d.failedLater(id))) throw new Error("not delivered");
    } catch { await mark(true); return no("send_failed"); }
    await mark(false);
    return { ok: true, requestId, waitSeconds: LIMITS.gapMs / 1000 };
  }

  async function check(data) {
    const number = cellNumber(data.number), requestId = data.requestId, code = data.code;
    if (!number || typeof requestId !== "string" || !requestId || requestId.length > 100) return no("no_code");
    if (typeof code !== "string" || !/^\d{6}$/.test(code)) return no("bad_code");
    const now = d.now(), hash = d.mac(`code|${number}|${requestId}|${code}`), req = d.mac(`request|${requestId}`);
    const r = await decide(at(`codes/${d.mac(`number|${number}`)}`), (cur) => checkDecision(cur, { now, hash, req }));
    if (r.outcome !== "right") return no(r.outcome, r.left ? { left: r.left } : undefined);
    // First time: a new line on the waiting list. Known already: its own line, exactly as it stands.
    if (r.purpose === "create") await decide(at(`waiting/${number}`), (cur) => ({ next: cur || { number, name: r.name, state: "waiting", at: now } }));
    else if (!(await val(`waiting/${number}`))) return no("no_account");
    const ticket = d.makeToken();
    await at(`tickets/${d.mac(`ticket|${ticket}`)}`).set({ number, at: now, until: now + LIMITS.ticketMs });
    return { ok: true, state: "waiting", ticket };
  }

  const ticketPath = (t) => (typeof t === "string" && t.length >= 20 && t.length <= 100 ? `tickets/${d.mac(`ticket|${t}`)}` : null);
  async function status(data) {
    const p = ticketPath(data.ticket), t = p && (await val(p));
    if (!t || !(t.until > d.now()) || !(await val(`waiting/${t.number}`))) return { ok: true, state: "none" };
    return { ok: true, state: "waiting" };   // the only thing a ticket can ever learn
  }
  async function leave(data) { const p = ticketPath(data.ticket); if (p) await at(p).remove(); return { ok: true }; }

  return async function handle({ data, caller }) {
    if (d.on !== true) return no("off");
    const x = data && typeof data === "object" ? data : {};
    switch (x.action) {
      case "create": return ask("create", x, caller);
      case "login": return ask("login", x, caller);
      case "check": return check(x);
      case "status": return status(x);
      case "leave": return leave(x);
      default: return no("bad_request");
    }
  };
}
