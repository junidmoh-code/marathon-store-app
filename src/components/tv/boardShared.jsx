// ─── TV BOARD — pieces both division boards share ─────────────────────────────
// The Marathon board (TvDisplayMockup) and the Concrete board (ConcreteBoard)
// are two looks on ONE board: same orders, same columns, same connection
// status, same background machinery. What they share lives here, moved
// unchanged out of TvDisplayMockup.jsx (30 Nov 2026), except:
//   • useBoardBackground takes the board's division and reads ONLY that
//     division's photo list (utils/tvBackgrounds.js);
//   • it fetches only the photo on screen and the next one, never the whole
//     day's pool.
import { useEffect, useState } from "react";
import { onValue, ref } from "firebase/database";
import { database } from "../../firebase";
import { serverNowMs } from "../../utils/serverTime";
import { useTvBackgrounds, pickTvBackground, nextTvBackground, photoUrlBelongsTo } from "../../utils/tvBackgrounds";
import { tvBackgroundCache } from "./tvBackgroundCache";

export const STAGE_W = 1920;
export const STAGE_H = 1080;

// How big to draw the 1920×1080 stage (photo + board, scaled TOGETHER so the
// photo's sign always sits above the columns). As big as "cover" — the photo
// filling the screen edge to edge — but never so big that the board itself is
// cut off: the content (columns, footer, clock) spans x 101…1833 and y 50…940,
// i.e. at most 873 px from the centre sideways, 490 px up. On a 16:9 TV, and
// on a moderately wider or taller window, that IS cover (full bleed); only an
// extreme shape (a portrait window) leaves a gap, filled by the blurred wall.
// When a special is running its band sits on the floor down to the stage's
// bottom edge (y 1080), so the vertical bound becomes the full half-height and
// the band is never cropped (CodeRabbit, PR #722).
export function stageScale(vw, vh, withSpecials = false) {
  const cover = Math.max(vw / STAGE_W, vh / STAGE_H);
  const halfH = withSpecials ? STAGE_H / 2 : 500;
  return Math.min(cover, vw / (2 * 880), vh / (2 * halfH));
}
export function useStageScale(withSpecials, scaleFn = stageScale) {
  const read = () => (typeof window === "undefined"
    ? 1
    : scaleFn(window.innerWidth, window.innerHeight, withSpecials));
  const [scale, setScale] = useState(read);
  useEffect(() => {
    const onResize = () => setScale(read());
    onResize();                                  // re-read when specials come or go
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [withSpecials]);
  return scale;
}

// RTDB's own `.info/connected` — client-side metadata, no download, no rules.
// The SDK answers false before its first handshake as well as on a drop, so:
//  • until the first true the footer says "Connecting" — red only if a boot
//    has gone BOOT_GRACE_MS without ever connecting (slow store link);
//  • after that, a drop turns it red once it has lasted RECONNECT_GRACE_MS, so
//    a blip never flashes red at customers.
export const RECONNECT_GRACE_MS = 3000;
export const BOOT_GRACE_MS = 15000;
export function useRtdbConnected() {
  const [connected, setConnected] = useState(null);
  useEffect(() => {
    let everConnected = false;
    let timer = setTimeout(() => setConnected(false), BOOT_GRACE_MS);
    const unsub = onValue(ref(database, ".info/connected"), (snap) => {
      if (snap.val() === true) {
        clearTimeout(timer);
        everConnected = true;
        setConnected(true);
        return;
      }
      if (!everConnected) return;            // still booting — the boot timer stands
      clearTimeout(timer);
      timer = setTimeout(() => setConnected(false), RECONNECT_GRACE_MS);
    }, () => { clearTimeout(timer); setConnected(false); });
    return () => { clearTimeout(timer); unsub(); };
  }, []);
  return connected;
}

// The wall behind the glass: the photo the Workshop picked from THIS
// division's list (one default, or a rotation on server time so every TV
// agrees) from TODAY's pool (Johannesburg day), else `fallback` — the photo
// built into the app for that division. Rotation is checked every 5 s; a still
// photo re-checks every minute so the pool still turns over at midnight.
//
// Only the photo on screen and the NEXT one are downloaded (into Cache
// Storage, tvBackgroundCache), and from there drawn: rotating never
// re-downloads a photo the TV already holds, and a big library is never pulled
// down in one go. Photos removed from THIS division's list are dropped from
// the cache; the other division's cached photos are never touched.
// The only listener is the division's small metadata node.
export function useBoardBackground(division, fallback) {
  const cfg = useTvBackgrounds(division);
  const [nowMs, setNowMs] = useState(() => serverNowMs());
  const rotating = cfg?.mode === "rotate" && cfg.photos.length > 1;
  useEffect(() => {
    const t = setInterval(() => setNowMs(serverNowMs()), rotating ? 5000 : 60_000);
    return () => clearInterval(t);
  }, [rotating]);
  const picked = cfg ? pickTvBackground(cfg, nowMs) : null;
  const next = cfg ? nextTvBackground(cfg, nowMs) : null;
  const wantKey = [picked?.url, next?.url].filter(Boolean).join("\n");
  const allKey = cfg ? cfg.photos.map((p) => p.url).join("\n") : "";

  useEffect(() => {
    if (!cfg || cfg.readFailed) return; // an unreadable node must not empty the cache
    const cache = tvBackgroundCache();
    const want = wantKey ? wantKey.split("\n") : [];
    const owns = (u) => photoUrlBelongsTo(division, u); // never the other division's photos
    cache.prune(allKey ? allKey.split("\n") : [], owns).catch(() => {}).then(() => cache.prefetch(want));
  }, [wantKey, allKey, cfg?.readFailed, division]); // eslint-disable-line react-hooks/exhaustive-deps

  const [drawn, setDrawn] = useState(null); // { url, src } — src is the cached blob: URL
  const pickedUrl = picked?.url || "";
  useEffect(() => {
    if (!pickedUrl) return undefined;
    let live = true;
    tvBackgroundCache().resolve(pickedUrl).then((src) => { if (live) setDrawn({ url: pickedUrl, src }); });
    return () => { live = false; };
  }, [pickedUrl]);
  if (!pickedUrl) return fallback;
  // Until the pick resolves, keep what is on screen (no flash of an uncached URL).
  return drawn?.url === pickedUrl ? drawn.src : (drawn?.src || fallback);
}

// Two layers only (a TV has little memory to spare for full-HD photos): the
// photo on screen, and the next one fading in over it. The next photo is
// loaded BEFORE it starts to fade, so a change is a 1.5 s crossfade and never a
// flash of half-loaded image; a photo that fails to load is skipped and the
// current one stays. `prefix` is the board's class prefix (qb- Marathon,
// cb- Concrete): each board's stylesheet styles its own layers.
export function BoardBackground({ url, prefix = "qb" }) {
  const [layers, setLayers] = useState(() => ({ under: null, top: url }));
  useEffect(() => {
    if (url === layers.top) return undefined;
    let cancelled = false;
    const img = new Image();
    img.onload = () => { if (!cancelled) setLayers((l) => ({ under: l.top, top: url })); };
    img.src = url;
    return () => { cancelled = true; img.onload = null; };
  }, [url, layers.top]);
  return (
    <div className={`${prefix}-bg`} aria-hidden="true">
      {layers.under && <div key={`u:${layers.under}`} className={`${prefix}-bg-photo`} style={{ backgroundImage: `url(${layers.under})` }} />}
      <div key={`t:${layers.top}`} className={`${prefix}-bg-photo ${prefix}-bg-in`} style={{ backgroundImage: `url(${layers.top})` }} />
      <div className={`${prefix}-bg-dim`} />
    </div>
  );
}
