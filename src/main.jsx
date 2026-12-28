import { ownScroll } from "./components/sky/openAtTop.js";
import { isFirebaseArgumentError, isForeignScriptError } from "./utils/withoutUndefined";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "./appShell.css";
import "./styles/fonts.css";
import "./styles/sky.css";
import "./styles/sky-theme.css";
import "./styles/sky-admin.css";
import "./styles/sky-stock.css";
import "./styles/sky-chips.css";
import "./styles/identity-legacy.css";
import "./styles/identity.css";
import "./styles/skin-night.css";
import { startSkin } from "./theme/skin.js";
startSkin();
import { startChipRowFade } from "./utils/chipRowFade.js";
startChipRowFade();
import App from "./App.jsx";
import { startUpdateChecker } from "./update/updateChecker.js";
import { installChunkSelfHeal } from "./update/chunkSelfHeal.js";
import { applyPushDeepLink } from "./push/deepLink.js";
import { consumePairingHash } from "./btHandoff/handoff.js";
import { MirrorGate } from "./offline/MirrorGate.jsx";
import DeviceQuarantine from "./device/DeviceQuarantine.jsx";
import { auth, storage } from "./firebase.js";
import { installGestureGuard } from "./pageZoom.js";
import { keepBoxInView } from "./device/phoneKeyboard.js";
import { consumeAssignHash } from "./components/cardrecon/portalAssign.js";
import { installZoomLock } from "./device/zoomLock.js";

// The app never zooms (Junid 5 Nov) — pinch / double-tap / focus; the photo
// viewer zooms on its own (ZoomImage). See src/device/zoomLock.js.
installZoomLock();

// S105/S124: iOS Safari pinch-zoom guard (lifted only while the Warehouse tab is open; see pageZoom.js).
installGestureGuard();

// On a phone the box being typed in stays above the phone's own keyboard (src/device/phoneKeyboard.js).
keepBoxInView();

// Last-resort crash surface: show ANY uncaught error / promise rejection as a
// fixed banner on screen, so a failure can never be a silent black screen with
// no clue (which is what the Returns view showed). Sits below React's error
// boundaries and catches the async / event-handler errors those can't.
if (typeof window !== "undefined") {
  const showFatal = (msg) => {
    try {
      let el = document.getElementById("__fatal_error");
      if (!el) {
        el = document.createElement("div");
        el.id = "__fatal_error";
        el.style.cssText = "position:fixed;left:0;right:0;top:env(safe-area-inset-top,0px);z-index:2147483647;background:#7f1d1d;color:#fff;font:12px/1.5 -apple-system,system-ui,sans-serif;padding:10px 40px 10px 12px;white-space:pre-wrap;word-break:break-word;max-height:45vh;overflow:auto;box-shadow:0 2px 10px rgba(0,0,0,.5)";
        const x = document.createElement("button");
        x.textContent = "✕";
        x.style.cssText = "position:absolute;right:8px;top:6px;background:transparent;border:0;color:#fff;font-size:16px;cursor:pointer";
        x.onclick = () => el.remove();
        el.appendChild(x);
        document.body.appendChild(el);
      }
      const line = document.createElement("div");
      line.textContent = "⚠ " + msg;
      el.appendChild(line);
    } catch { /* ignore */ }
  };
  // A Firebase write-argument error (an undefined field) is a code bug to log,
  // never a red banner on a staff screen (Junid 26 Nov 2026).
  const quiet = (msg) => { if (isFirebaseArgumentError(msg)) { console.warn("[quiet]", msg); return true; } return false; };
  window.addEventListener("error", (e) => { const m = String(e?.message || e?.error || e); if (quiet(m)) return; if (isForeignScriptError(e)) { console.warn("[quiet]", m); return; } showFatal(m + (e?.filename ? `  (${e.filename}:${e.lineno})` : "")); });
  window.addEventListener("unhandledrejection", (e) => { const m = String(e?.reason?.message || e?.reason || e); if (quiet(m)) return; showFatal("Promise: " + m); });
}

// A tapped push notification lands here as /?push=order&hub=…&order=… .
// Consumed BEFORE React mounts, because the workspace, the warehouse hub and
// its tab are all seeded from localStorage at first render — writing those keys
// first is what makes the deep link work with no route, no parser and no second
// source of truth about where a screen lives. See src/push/deepLink.js.
applyPushDeepLink();

// Bluetooth order hand-off: the pairing QR on Till 1 opens this app with
// #bt-pair=<code>. Stored once on this tablet, then taken out of the URL.
{
  const paired = consumePairingHash();
  if (paired) {
    setTimeout(() => alert(paired.ok
      ? `This tablet now sends ${paired.shop} orders to ${paired.till} over Bluetooth.\n\nThe first time you place an order, pick the till in the Bluetooth list.`
      : "That pairing code is not valid. Scan the QR on the till again."), 0);
  }
}

// The POS Card Recon's "Assign" on an unassigned SimplyBLU terminal opens
// Card machines here with #card-assign=<TID> (src/components/cardrecon/portalAssign.js).
consumeAssignHash();

// Long-lived warehouse/TV tabs: poll /version.json and pick up new deploys on
// their own (banner + idle auto-reload; never mid-count — see updateChecker.js).
// Deliberately NOT a service worker — see the SW rollback note below.
startUpdateChecker();
// A phone on an old build that cannot fetch a renamed file reloads itself ONCE onto the current release (chunkSelfHeal.js).
installChunkSelfHeal();

// ─── THE OFFLINE MIRROR ──────────────────────────────────────────────────────
// Whether a device mirrors is ONE value in the database — /mirror_switch/
// enabled — watched live and obeyed without a reload. With it off, MirrorGate
// renders App and imports nothing else: the mirror's own module graph is
// behind a dynamic import inside it, so it is never fetched or parsed and this
// app is exactly what it was. With it on, the device is asked ONCE for a tap
// on Download and the copy comes down behind a working app — nothing here ever
// holds the screen. See docs/store-offline-mirror.md.
// Dev-only timing harness (src/dev/perfMarks.js): fetched only on the dev
// server or when a developer has set localStorage mc.perf=1 in this browser.
try {
  if (import.meta.env.DEV || window.localStorage.getItem("mc.perf") === "1") {
    import("./dev/perfMarks.js").then((m) => m.installPerfMarks()).catch(() => {});
  }
} catch { /* no storage — no harness */ }

// Screens that are fetched on first use (utils/lazyScreen.jsx) are fetched in
// the background once the first screen has its data and the phone is quiet, one
// at a time, only the ones this person may open and never on a data-saver line.
import("./utils/lazyScreen.jsx").then((m) => m.schedulePreloadLazyScreens()).catch(() => {});

ownScroll();
createRoot(document.getElementById("root")).render(
  <StrictMode>
    <MirrorGate auth={auth} storage={storage}>
      <App />
    </MirrorGate>
    {/* Beside the app, never around it: see src/device/DeviceQuarantine.jsx. */}
    <DeviceQuarantine auth={auth} />
  </StrictMode>
);

// ─── PWA: the CACHING service worker stays DISABLED (rolled back 2026-05-09) ──
// Installed PWA on iOS was showing 0 data on Source/Warehouse/Assistant/Returns
// while regular Safari worked. The root cause was never identified, so the
// caching worker is still neither registered nor served as active, and any SW
// already installed on a staff phone is unregistered + its caches cleared on
// next visit. Manifest + icons + iOS meta are unaffected, so home-screen
// install + standalone display still work.
//
// ── THE ONE EXCEPTION: /firebase-messaging-sw.js ─────────────────────────────
// Web push cannot exist without a service worker, so the push worker is spared
// here BY NAME. It is not the worker that was rolled back and it cannot become
// it: it registers no fetch handler (so the browser bypasses it for every
// navigation and resource request), opens no cache, and lives under the /fcm/
// scope, which matches no page in this app. Sparing it therefore restores
// nothing of the 2026-05-09 failure — see public/firebase-messaging-sw.js.
//
// The filter is a SUFFIX match on the script URL, not an equality check on a
// full URL, so it keeps working across origins (localhost, the preview channel,
// the live site) without a per-environment list.
if ("serviceWorker" in navigator) {
  navigator.serviceWorker.getRegistrations()
    .then((regs) => Promise.all(
      regs
        .filter((r) => !(r.active || r.installing || r.waiting)?.scriptURL?.endsWith("/firebase-messaging-sw.js"))
        .map((r) => r.unregister()),
    ))
    .catch(() => {});
}
// Caches were cleared WHOLESALE here, because the push worker opens none and
// there was nothing to preserve. There is now: the offline mirror keeps its
// product thumbnails in Cache Storage — 111 MB downloaded once per device —
// and this line ran on every single boot.
//
// The exception, and the argument that it restores nothing of the 2026-05-09
// service-worker failure, live in src/offline/cacheClear.js. It is a function
// rather than a line here because a line could only be pinned by matching this
// file's source text, and a mutation audit walked straight past two such pins.
if (typeof caches !== "undefined" && caches.keys) {
  import("./offline/cacheClear.js")
    .then(({ clearCachesExceptPhotos }) => clearCachesExceptPhotos())
    .catch(() => {});
}

// Capture the Android install prompt so the App can fire it on user gesture.
// Kept active — install prompt works without a service worker on Chrome.
window.addEventListener("beforeinstallprompt", (e) => {
  e.preventDefault();
  window.__pwaInstallPrompt = e;
  window.dispatchEvent(new CustomEvent("pwa-install-available"));
});
