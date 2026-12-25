// Every call to the server goes through here, so that what it SAYS is shown in roles, not names (roleWords.js).
// The call itself, its data and every other field of the answer are untouched.
import { httpsCallable as raw } from "firebase/functions";
import { roleWords } from "./roleWords.js";
const SAID = ["message", "reason", "note", "why", "text", "error", "detail"], LISTS = ["reasons", "notes", "warnings"];
export function plainAnswer(d) {
  if (!d || typeof d !== "object" || Array.isArray(d)) return d;
  let out = d;
  const put = (k, v) => { if (v !== d[k]) { if (out === d) out = { ...d }; out[k] = v; } };
  for (const k of SAID) if (typeof d[k] === "string") put(k, roleWords(d[k]));
  for (const k of LISTS) if (Array.isArray(d[k]) && d[k].some((x) => typeof x === "string" && roleWords(x) !== x)) put(k, d[k].map((x) => roleWords(x)));
  return out;
}
export function httpsCallable(...args) {
  const fn = raw(...args);
  if (typeof fn !== "function") return fn;
  return async (...a) => {
    try { const res = await fn(...a); const data = plainAnswer(res?.data); return data === res?.data ? res : { ...res, data }; }
    catch (e) { const m = roleWords(e?.message); if (m !== e?.message) { try { e.message = m; } catch { /* read-only: shown as it came */ } } throw e; }
  };
}
