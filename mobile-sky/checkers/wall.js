// Runs first in /checkers/index.html, before any of the app. Put into the page as it is by vite.config.mjs.
// The made-up shop shares its address with the real app, so: (1) only someone the sign-in screen sent may stay;
// (2) the phone's storage is replaced by one in memory, so nothing a real sign-in left is read and nothing is left behind;
// (3) nothing outside the app is asked, and no link opens the browser. The page's content policy says the same once more.
(function () {
  var MARK = "marathon.checkers", real = null, away = function () { try { real && real.removeItem(MARK); } catch (e) {} location.replace("/"); };
  try { real = window.sessionStorage; } catch (e) {}
  if (!real || real.getItem(MARK) !== "1" || !/\bMarathonSkyApp\//.test(navigator.userAgent)) { window.__stopped = true; away(); throw new Error("not for this page"); }
  function memory() {
    var m = new Map();
    return Object.freeze({
      getItem: function (k) { k = String(k); return m.has(k) ? m.get(k) : null; }, setItem: function (k, v) { m.set(String(k), String(v)); },
      removeItem: function (k) { m.delete(String(k)); }, clear: function () { m.clear(); },
      key: function (i) { return Array.from(m.keys())[i] || null; }, get length() { return m.size; },
    });
  }
  var put = function (name, value) { Object.defineProperty(window, name, { value: value, configurable: false, writable: false }); if (window[name] !== value) throw new Error(name); };
  try { put("localStorage", memory()); put("sessionStorage", memory()); put("indexedDB", undefined); put("caches", undefined); }
  catch (e) { window.__stopped = true; away(); throw e; }          // storage that cannot be replaced = no made-up shop

  var note = function (words) { var n = document.getElementById("checkers-note"); if (!n) return; n.textContent = typeof words === "string" ? words : "This opens outside the app, so it is switched off in the made-up shop."; n.hidden = false; clearTimeout(note.t); note.t = setTimeout(function () { n.hidden = true; }, 3500); };
  var outside = function (u) { try { var x = new URL(String(u), location.href); return !/^(data|blob|about|javascript):$/.test(x.protocol) && (x.protocol !== location.protocol || x.host !== location.host); } catch (e) { return false; } };
  var fetched = window.fetch.bind(window);
  window.fetch = function (u, o) { return outside(u && u.url || u) ? Promise.reject(new Error("Switched off: this is the made-up shop.")) : fetched(u, o); };
  var opened = window.open.bind(window);
  window.open = function (u, t, f) { if (u && outside(u)) { note(); return null; } return opened(u, t, f); };
  document.addEventListener("click", function (e) { var a = e.target && e.target.closest && e.target.closest("a[href]"); if (a && outside(a.href)) { e.preventDefault(); note(); } }, true);
  if (window.navigation && navigation.addEventListener) navigation.addEventListener("navigate", function (e) { if (outside(e.destination.url)) { e.preventDefault(); note(); } });
  // Back or a swipe must not bring this page up again after leaving, as a phone can do from memory without starting it.
  window.addEventListener("pageshow", function (e) { if (e.persisted && real.getItem(MARK) !== "1") away(); });
  window.__leaveCheckers = away; window.__checkersNote = note;
})();
