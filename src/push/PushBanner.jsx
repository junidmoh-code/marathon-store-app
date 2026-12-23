// ─── THE IN-APP BANNER ───────────────────────────────────────────────────────
// What a staff member sees INSTEAD of a system notification while the app is
// open. Top of the screen, above everything, tappable to jump to the queue.
//
// Positioned below the safe-area inset so it clears the notch on an installed
// iPhone, and given a z-index under the fatal-error banner in main.jsx — a
// crash notice must never be covered by a refill alert.

export default function PushBanner({ banner, onOpen, onDismiss }) {
  if (!banner) return null;
  return (
    <div
      className="sg-enter"
      role="status"
      aria-live="polite"
      style={{
        position: "fixed", top: "calc(env(safe-area-inset-top, 0px) + 10px)",
        left: 12, right: 12, zIndex: 2147483000,
        maxWidth: 460, margin: "0 auto",
        display: "flex", alignItems: "center", gap: 12,
        padding: "12px 12px 12px 14px", borderRadius: 18,
        background: "#0D1016",
        border: "1px solid rgba(232,115,10,.45)",
        boxShadow: "inset 0 1px 0 rgba(255,255,255,.1), 0 18px 60px rgba(0,0,0,.65)",
        color: "#FFFFFF",
        fontFamily: "-apple-system, BlinkMacSystemFont, 'SF Pro Display', sans-serif",
      }}>
      <span style={{
        width: 34, height: 34, flex: "0 0 auto", borderRadius: 11, display: "grid", placeItems: "center",
        color: "#FF9A3D", background: "rgba(232,115,10,.18)", border: "1px solid rgba(232,115,10,.3)",
      }}>
        <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <path d="M18 8A6 6 0 006 8c0 7-3 9-3 9h18s-3-2-3-9M13.73 21a2 2 0 01-3.46 0" />
        </svg>
      </span>

      <button
        onClick={onOpen}
        style={{
          flex: 1, minWidth: 0, textAlign: "left", background: "transparent", border: 0,
          padding: 0, cursor: "pointer", color: "inherit", fontFamily: "inherit",
        }}>
        <span style={{ display: "block", fontSize: 14, fontWeight: 750, color: "#fff" }}>{banner.title}</span>
        <span style={{
          display: "block", fontSize: 12.5, color: "#D3D8E2",
          overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap",
        }}>{banner.body} · Tap to open</span>
      </button>

      <button
        onClick={onDismiss}
        aria-label="Dismiss"
        style={{
          flex: "0 0 auto", width: 36, height: 36, borderRadius: 999, cursor: "pointer",
          border: "1px solid rgba(160,175,200,.16)", background: "rgba(140,155,180,.12)",
          color: "#D3D8E2", fontSize: 14, lineHeight: 1,
        }}>
        ✕
      </button>
    </div>
  );
}
