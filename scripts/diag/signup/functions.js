// Stand-in for the server: `signUp` runs functions/signup/core.mjs here, on a made-up database kept in this browser.
// Stand-in for WhatsApp: the message is shown in a box at the top of the page. A number ending in 99 has no WhatsApp.
// 083 000 0002 is already waiting. Everything else goes to the usual fakes.
import { makeSignUp } from "../../../functions/signup/core.mjs";
import { memDb } from "./memdb.mjs";
import { httpsCallable as usual } from "../signal-studio/functions.js";
export { getFunctions } from "../signal-studio/functions.js";

const KEY = "qa.signup", start = { signup: { waiting: { 27830000002: { number: "27830000002", name: "Made Up", state: "waiting", at: 1 } } } };
const db = memDb(JSON.parse(localStorage.getItem(KEY) || "null") || start, { nullFirst: true, changed: (root) => { localStorage.setItem(KEY, JSON.stringify(root)); window.__signup = root; } });
window.__signup = db.root;
const mac = (t) => { let a = 0x811c9dc5, b = 0x1000193; for (const c of `made-up|${t}`) { a = Math.imul(a ^ c.charCodeAt(0), 16777619) >>> 0; b = Math.imul(b ^ a, 2246822519) >>> 0; } return (a.toString(16) + b.toString(16)).padStart(16, "0").repeat(2); };
const random = (n) => Array.from(crypto.getRandomValues(new Uint8Array(n)), (x) => x.toString(16).padStart(2, "0")).join("");
const show = (number, code) => {
  document.getElementById("qa-wa")?.remove();
  const el = Object.assign(document.createElement("div"), { id: "qa-wa", textContent: `Made-up WhatsApp to ${number}: ${code}` });
  el.style.cssText = "position:fixed;z-index:99;left:12px;right:12px;top:12px;padding:10px 14px;border-radius:14px;background:#0b3d2a;color:#fff;font:500 14px/1.4 sans-serif;text-align:center";
  document.body.append(el); window.__code = code; setTimeout(() => el.remove(), 8000);
};
const handle = makeSignUp({
  on: true, db, now: () => Date.now() + (window.__later || 0), mac, makeToken: () => random(24), makeCode: () => String(crypto.getRandomValues(new Uint32Array(1))[0] % 1_000_000).padStart(6, "0"),
  sendCode: async (number, code) => { if (number.endsWith("99")) throw new Error("no WhatsApp"); show(number, code); },
});
export const httpsCallable = (f, name) => (name !== "signUp" ? usual(f, name) : async (data) => {
  (window.__calls = window.__calls || []).push({ name, data });
  await new Promise((r) => setTimeout(r, 200));
  return { data: await handle({ data, caller: "made-up" }) };
});
