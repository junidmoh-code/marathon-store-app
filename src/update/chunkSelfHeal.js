// ─── A PHONE ON AN OLD BUILD HEALS ITSELF (S129, 20 Dec 2026) ────────────────
// A deploy renames every lazily loaded file and hosting answers an old name with the app's HTML page. A phone that
// opened the app before a deploy and then needs one of those files (the offline mirror's bootstrap above all) fails
// to import it and is left with a half-built local copy: a short product list, no refill list. This reloads the page
// ONCE onto the current release when — and only when — the failure is a missing file AND /version.json says a newer
// release exists. The guards: online only (a dropped line is not a stale build), never over something busy, one
// attempt per HEAL_GAP_MS (a lying CDN cannot make it loop), and a failed version check does nothing.
import { CURRENT_VERSION, isNewVersion, isUpdateBusy, hasUnsavedInput, reloadIo } from "./updateChecker";

export const HEAL_KEY = "marathon.chunkHeal.at";
export const HEAL_GAP_MS = 10 * 60 * 1000;

// What browsers say when a module file could not be fetched, or came back as the HTML page instead of JavaScript.
const STALE_FILE = /dynamically imported module|Importing a module script failed|Unable to preload|error loading dynamically|Failed to load module script|MIME type|Unexpected token '<'|expected expression, got '<'/i;
export function isStaleChunkError(err) {
  return STALE_FILE.test(String((err && err.message) || err || ""));
}

const store = () => { try { return typeof localStorage !== "undefined" ? localStorage : null; } catch { return null; } };

/** May one more automatic reload be spent right now? */
export function healAllowed(now = Date.now(), ls = store()) {
  try {
    const last = Number(ls?.getItem(HEAL_KEY));
    return !(Number.isFinite(last) && last > 0 && now - last < HEAL_GAP_MS);
  } catch { return true; }
}

/**
 * Call with any error you caught from a dynamic import (or let main.jsx's listeners do it). Resolves true when it reloaded.
 * `io` is injectable for tests.
 */
export async function healIfStale(err, io = {}) {
  const nav = io.nav ?? (typeof navigator !== "undefined" ? navigator : null);
  const now = io.now ?? Date.now();
  const ls = io.ls ?? store();
  const doFetch = io.fetch ?? (typeof fetch === "function" ? fetch.bind(globalThis) : null);
  const reload = io.reload ?? (() => reloadIo.reload());
  if (!isStaleChunkError(err)) return false;
  if (nav && nav.onLine === false) return false;
  if ((io.busy ?? (() => isUpdateBusy() || hasUnsavedInput()))()) return false;
  if (!healAllowed(now, ls) || !doFetch) return false;
  let fetched;
  try {
    const res = await doFetch(`/version.json?t=${now}`, { cache: "no-store" });
    if (!res.ok) return false;
    fetched = (await res.json())?.version;
  } catch { return false; }
  if (!isNewVersion(io.current ?? CURRENT_VERSION, fetched)) return false;
  try { ls?.setItem(HEAL_KEY, String(now)); } catch { /* no storage: the version check above still bounds it */ }
  reload();
  return true;
}

/** main.jsx: one set of listeners for the whole page. */
export function installChunkSelfHeal(win = typeof window !== "undefined" ? window : null) {
  if (!win) return () => {};
  const onPreload = (e) => { try { e.preventDefault?.(); } catch { /* ignore */ } healIfStale(e?.payload || e); };
  const onRejection = (e) => { healIfStale(e?.reason); };
  const onError = (e) => {
    // A <script type=module> or <link> that could not be loaded raises a plain "error" event on the element.
    const t = e?.target;
    // Only this site's own built files (/assets/...); an icon, a font or a third-party script failing is not a stale build.
    const url = String(t?.src || t?.href || "");
    if (t && (t.tagName === "SCRIPT" || t.tagName === "LINK") && /^https?:\/\/[^/]+\/assets\//.test(url) && url.startsWith(win.location?.origin || "\0"))
      healIfStale(new Error("Failed to load module script"));
    else healIfStale(e?.error || e?.message);
  };
  win.addEventListener("vite:preloadError", onPreload);
  win.addEventListener("unhandledrejection", onRejection);
  win.addEventListener("error", onError, true);
  return () => {
    win.removeEventListener("vite:preloadError", onPreload);
    win.removeEventListener("unhandledrejection", onRejection);
    win.removeEventListener("error", onError, true);
  };
}
