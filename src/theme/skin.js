// The app's skin: "day" (the blue sky), "night" (black, the mountain) or "auto"
// (follows the phone). Kept on this device only (localStorage "marathon_skin");
// nothing is read from or written to the database.
//
// index.html runs the same two lines before the first paint, so the app never
// flashes the wrong skin. If you change the key or the values, change it there.
export const SKIN_KEY = "marathon_skin";
export const SKINS = ["day", "night", "auto"];
const BAR = { day: "#1d9bfb", night: "#000000" };
const listeners = new Set();

const darkQuery = () => (typeof window !== "undefined" && window.matchMedia ? window.matchMedia("(prefers-color-scheme: dark)") : null);

let held = null;   // the choice when the phone will not store it (private mode): kept until the app closes
export function skinChoice() {
  if (held) return held;
  try { const v = localStorage.getItem(SKIN_KEY); return SKINS.includes(v) ? v : "auto"; } catch { return "auto"; }
}
/** The skin on the screen for a choice: "day" or "night". */
export function skinShown(choice = skinChoice()) {
  if (choice === "day" || choice === "night") return choice;
  return darkQuery()?.matches ? "night" : "day";
}
export function applySkin(choice = skinChoice()) {
  const shown = skinShown(choice);
  if (typeof document === "undefined") return shown;
  document.documentElement.dataset.theme = shown;
  document.querySelector('meta[name="theme-color"]')?.setAttribute("content", BAR[shown]);
  if (document.body) document.body.style.background = BAR[shown];
  return shown;
}
export function setSkin(choice) {
  if (!SKINS.includes(choice)) return;
  try { localStorage.setItem(SKIN_KEY, choice); held = null; } catch { held = choice; /* private mode: the choice holds until the app closes */ }
  applySkin(choice);
  listeners.forEach((fn) => fn(choice));
}
export function onSkinChange(fn) { listeners.add(fn); return () => listeners.delete(fn); }

/** Called once from main.jsx: keeps "auto" in step with the phone, and other open tabs in step with this one. */
export function startSkin() {
  applySkin();
  const q = darkQuery();
  const follow = () => { if (skinChoice() === "auto") applySkin("auto"); };
  if (q?.addEventListener) q.addEventListener("change", follow); else q?.addListener?.(follow);
  window.addEventListener("storage", (e) => { if (e.key === SKIN_KEY) { applySkin(); listeners.forEach((fn) => fn(skinChoice())); } });
}
