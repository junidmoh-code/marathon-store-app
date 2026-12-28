// A browser's history and address, for the tests of the way back: pushState, replaceState, back, go, popstate and hashchange
// behave as in Chrome and Safari (going is not immediate; pushState tells nobody).
export function fakeBrowser(hash = "") {
  const listeners = {}, store = {};
  let entries = [{ url: `/${hash}`, state: null }], at = 0, y = 0;
  const on = (t, f) => { (listeners[t] ||= new Set()).add(f); }, off = (t, f) => listeners[t]?.delete(f);
  const tell = (e) => [...(listeners[e.type] || [])].forEach((f) => f(e));
  const hashOf = (u) => { const i = u.indexOf("#"); return i < 0 || i === u.length - 1 ? "" : u.slice(i); };
  const land = (from) => { tell({ type: "popstate", state: entries[at].state }); if (hashOf(from) !== hashOf(entries[at].url)) tell({ type: "hashchange" }); };
  const move = (n) => setTimeout(() => { const to = at + n; if (n === 0 || to < 0 || to >= entries.length) return; const from = entries[at].url; at = to; land(from); }, 0);
  const window = {
    innerHeight: 800, get scrollY() { return y; }, scrollTo: (_x, v) => { y = typeof _x === "object" ? _x.top : v; },
    addEventListener: on, removeEventListener: off, dispatchEvent: tell,
    location: { pathname: "/", search: "", get hash() { return hashOf(entries[at].url); },
      set hash(v) { const h = v && !v.startsWith("#") ? `#${v}` : v; const from = entries[at].url; if (hashOf(from) === h) return; entries = [...entries.slice(0, at + 1), { url: `/${h}`, state: null }]; at += 1; setTimeout(() => land(from), 0); } },
    history: {
      get state() { return entries[at].state; }, get length() { return entries.length; },
      pushState: (s, _t, url) => { entries = [...entries.slice(0, at + 1), { url, state: structuredClone(s) }]; at += 1; },
      replaceState: (s, _t, url) => { entries = entries.map((e, i) => (i === at ? { url: url ?? e.url, state: structuredClone(s) } : e)); },
      back: () => move(-1), go: move, forward: () => move(1),
    },
  };
  // The page is as long as `tall`, and can only be scrolled that far.
  const page = { tall: 5000 };
  window.scrollTo = (_x, v) => { y = Math.max(0, Math.min(v, page.tall - 800)); };
  return {
    window, page, scroll: (v) => { y = v; }, where: () => ({ at, urls: entries.map((e) => e.url) }),
    document: { get documentElement() { return { scrollHeight: page.tall }; }, querySelectorAll: () => [] },
    localStorage: { getItem: (k) => store[k] ?? null, setItem: (k, v) => { store[k] = String(v); }, removeItem: (k) => { delete store[k]; } },
    /** The same tab, loaded again: the history stays, everything in memory is gone. */
    settle: () => new Promise((r) => setTimeout(r, 5)),
  };
}
