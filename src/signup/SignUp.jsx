// ─── GET STARTED: create an account or log in with a WhatsApp code (Junid, 26 Dec 2026, point 5) ─────────────────────
// Only screens. Every decision (codes, limits, who waits) is the server's: functions/signup/core.mjs.
// This file never imports firebase: `call` sends one request and gives back the server's answer. Without `call` (the
// look-only page, scripts/signup-look) the buttons only walk through the screens.
import { useCallback, useEffect, useRef, useState } from "react";
import "./signup.css";

export const SAY = {
  bad_name: "Type your name and surname.",
  bad_number: "Type a South African cell number, like 082 000 0001.",
  no_account: "This number has no account yet, so no code was sent. Go back and tap Create an account.",
  daily_limit: "This number has had all its codes for today. Try again tomorrow.",
  caller_limit: "Too many tries from this connection today. Try again tomorrow.",
  locked: "Too many wrong codes. This number is locked for 24 hours.",
  busy: "Codes cannot be sent right now. Try again in an hour.",
  send_failed: "The code could not be sent to this number on WhatsApp. Check that the number has WhatsApp, then try again.",
  bad_code: "The code has 6 digits.",
  no_code: "That code does not work any more. Send a new code.",
  expired: "That code is too old. Send a new code.",
  off: "Sign-up is not switched on yet.",
};
const FAILED = "That did not work. Check the internet and try again.";
export function sayWhy(r) {
  if (r?.reason === "wait") return `A code was sent less than a minute ago. Try again in ${r.waitSeconds} seconds.`;
  if (r?.reason === "wrong") return `That code is not right. ${r.left} ${r.left === 1 ? "try" : "tries"} left.`;
  return SAY[r?.reason] || FAILED;
}
const digits = (s) => s.replace(/\D/g, "").slice(0, 6);
const TICKET = "marathon_signup_ticket";
export const phoneTickets = {
  get: () => { try { return localStorage.getItem(TICKET); } catch { return null; } },
  set: (t) => { try { localStorage.setItem(TICKET, t); } catch { /* kept until the app closes */ } },
  clear: () => { try { localStorage.removeItem(TICKET); } catch { /* none */ } },
};

function Field({ label, ...p }) {
  return <label className="su-field"><span>{label}</span><input className="su-in" {...p} /></label>;
}

export default function SignUp({ call = null, tickets = null, onStaff = null, first = null }) {
  const saved = useRef(call && tickets ? tickets.get() : null);
  const [at, setAt] = useState(first || (saved.current ? "waiting" : "start"));
  const [from, setFrom] = useState("create");       // which screen asked for the code
  const [name, setName] = useState("");
  const [number, setNumber] = useState("");
  const [code, setCode] = useState("");
  const [left, setLeft] = useState(0);              // seconds until a new code may be asked
  const [busy, setBusy] = useState(false);
  const [bad, setBad] = useState(null);
  const [good, setGood] = useState(null);
  const requestId = useRef(null), working = useRef(false);

  const open = (to) => { setAt(to); setBad(null); setGood(null); setCode(""); };
  useEffect(() => { if (first) open(first); }, [first]);
  useEffect(() => {
    if (left <= 0) return undefined;
    const t = setTimeout(() => setLeft(left - 1), 1000);
    return () => clearTimeout(t);
  }, [left]);

  // One request at a time. A request that never arrives is told like any other failure.
  const send = async (data) => {
    if (working.current) return null;
    working.current = true; setBusy(true); setBad(null); setGood(null);
    try { return (await call(data)) || {}; } catch { return {}; } finally { working.current = false; setBusy(false); }
  };

  async function ask(kind) {
    if (!call) { setFrom(kind); open("code"); return; }
    const r = await send(kind === "create" ? { action: "create", name, number } : { action: "login", number });
    if (!r) return;
    if (!r.ok) { setBad(sayWhy(r)); return; }
    requestId.current = r.requestId; setLeft(r.waitSeconds || 60); setFrom(kind);
    if (at === "code") { setCode(""); setGood("A new code is on its way."); } else open("code");
  }
  async function check(c) {
    if (!call) { open("waiting"); return; }
    const r = await send({ action: "check", number, requestId: requestId.current, code: c });
    if (!r) return;
    if (!r.ok) { setCode(""); setBad(sayWhy(r)); return; }
    saved.current = r.ticket; tickets?.set(r.ticket); open("waiting");
  }
  const typeCode = (v) => { const c = digits(v); setCode(c); if (c.length === 6 && c !== code) check(c); };

  // The waiting screen asks one thing, when it opens and when the person comes back to the app.
  const still = useCallback(async () => {
    if (!call || !saved.current) return;
    let r = null; try { r = await call({ action: "status", ticket: saved.current }); } catch { return; }   // no internet: stay as it is
    if (r?.ok && r.state === "none") { saved.current = null; tickets?.clear(); setAt("start"); setBad("This phone is not logged in any more. Log in with your number."); }
  }, [call, tickets]);
  useEffect(() => {
    if (at !== "waiting" || !call) return undefined;
    still();
    const back = () => { if (document.visibilityState === "visible") still(); };
    if (typeof document === "undefined") return undefined;
    document.addEventListener("visibilitychange", back);
    return () => document.removeEventListener("visibilitychange", back);
  }, [at, call, still]);
  const leave = () => {
    if (call && saved.current) Promise.resolve(call({ action: "leave", ticket: saved.current })).catch(() => {});
    saved.current = null; tickets?.clear(); open("start");
  };

  const said = (<>
    {bad && <p className="su-said su-said--bad" role="alert">{bad}</p>}
    {good && <p className="su-said" role="status">{good}</p>}
  </>);
  const numberField = <Field label="Cell number" type="tel" inputMode="tel" autoComplete="tel" name="tel" placeholder="082 000 0001" maxLength={20} value={number} onChange={(e) => setNumber(e.target.value)} />;
  const form = (kind) => (e) => { e.preventDefault(); ask(kind); };
  const back = (to) => <button type="button" className="su-link" onClick={() => open(to)}>Back</button>;

  return (
    <main className="su" data-testid="signup" data-at={at}>
      <p className="su-brand">Marathon</p>
      <section className="id-card su-card">
        {at === "start" && (<>
          <h1>Get started</h1>
          <p className="id-quiet">You need a cell number with WhatsApp.</p>
          {said}
          <button type="button" className="id-main su-wide" onClick={() => open("create")}>Create an account</button>
          <button type="button" className="su-second" onClick={() => open("login")}>Log in</button>
          {onStaff && <button type="button" className="su-link" onClick={onStaff}>Staff sign-in with a PIN</button>}
        </>)}
        {at === "create" && (
          <form onSubmit={form("create")} noValidate>
            <h1>Create an account</h1>
            <p className="id-quiet">We send a 6-digit code to your WhatsApp.</p>
            <Field label="Name and surname" type="text" autoComplete="name" name="name" autoCapitalize="words" maxLength={60} value={name} onChange={(e) => setName(e.target.value)} />
            {numberField}{said}
            <button type="submit" className="id-main su-wide" disabled={busy}>{busy ? "Sending…" : "Send the code"}</button>
            {back("start")}
          </form>
        )}
        {at === "login" && (
          <form onSubmit={form("login")} noValidate>
            <h1>Log in</h1>
            <p className="id-quiet">We send a 6-digit code to your WhatsApp.</p>
            {numberField}{said}
            <button type="submit" className="id-main su-wide" disabled={busy}>{busy ? "Sending…" : "Send the code"}</button>
            {back("start")}
          </form>
        )}
        {at === "code" && (
          <form onSubmit={(e) => { e.preventDefault(); if (code.length === 6) check(code); else setBad(SAY.bad_code); }} noValidate>
            <h1>Type the code</h1>
            <p className="id-quiet">We sent it on WhatsApp to {number || "082 000 0001"}. It works for 10 minutes.</p>
            <label className="su-field"><span>6-digit code</span>
              <input className="su-in su-code" type="text" inputMode="numeric" pattern="[0-9]*" autoComplete="one-time-code" name="one-time-code" maxLength={6} autoFocus={!!call} disabled={busy} value={code} onChange={(e) => typeCode(e.target.value)} />
            </label>
            {said}
            <button type="submit" className="id-main su-wide" disabled={busy}>{busy ? "Checking…" : "Continue"}</button>
            <button type="button" className="su-second" disabled={busy || left > 0} onClick={() => ask(from)}>{left > 0 ? `New code in ${left} s` : "Send a new code"}</button>
            <p className="id-quiet su-tip">No message? Check that this number has WhatsApp.</p>
            <button type="button" className="su-link" onClick={() => open(from)}>Change the number</button>
          </form>
        )}
        {at === "waiting" && (<>
          <h1>Waiting for approval</h1>
          <p className="id-quiet">Your number is confirmed. The owner still has to approve your account. Open the app again later to check.</p>
          <button type="button" className="su-link" onClick={leave}>Log out</button>
        </>)}
      </section>
    </main>
  );
}
