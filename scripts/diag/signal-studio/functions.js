// Fake callables: answers come from seed.js, every call is recorded in window.__calls.
import { CALLABLES, extraAnswer } from "./seed.js";
export const getFunctions = () => ({});
export const httpsCallable = (_f, name) => async (data) => {
  (window.__calls = window.__calls || []).push({ name, data });
  (window.__log = window.__log || []).push({ k: "call", name, value: data === undefined ? null : JSON.parse(JSON.stringify(data)) });
  window.__pending = (window.__pending || 0) + 1;
  await new Promise((r) => setTimeout(r, 250));
  window.__pending--;
  // window.__answer (out/flick: real-size lists, items that arrive while scrolling) may answer first; `usual` is the answer below.
  const usual = () => { const m = extraAnswer(name, data); if (m !== undefined) return m; const a = CALLABLES[name]; return typeof a === "function" ? a(data) : a ?? { ok: true }; };
  const long = await window.__answer?.(name, data, usual); if (long !== undefined) return { data: long };
  const more = extraAnswer(name, data); if (more !== undefined) return { data: more };
  const a = CALLABLES[name]; return { data: typeof a === "function" ? a(data) : a ?? { ok: true } };
};
