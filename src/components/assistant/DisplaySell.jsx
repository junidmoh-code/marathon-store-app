// Display pair selling (Junid, 10 Dec 2026) — the pop-up and the day counter.
// Decisions live in ../stock/displaySellCore.js; these only draw.
import { SheetBack } from "../sky/innerBack.js";
import { formatSize } from "../../utils/sizeLabel";
import { DISPLAY_SELL_TARGET } from "../stock/displaySellCore";

export function DisplaySellPrompt({ prompt, onOrder, onClose, onShowAlternatives }) {
  if (!prompt) return null;
  return (
    <div role="dialog" aria-modal="true" aria-label="Display pair" data-testid="display-sell-prompt"
      onClick={onClose}
      style={{ position: "fixed", inset: 0, zIndex: 4000, background: "rgba(0,0,0,.6)", display: "flex", alignItems: "center", justifyContent: "center", padding: 16 }}><SheetBack onClose={onClose} />
      <div onClick={(e) => e.stopPropagation()}
        style={{ position: "relative", width: "100%", maxWidth: 360, background: "#141a2b", border: "1px solid rgba(251,191,36,.5)", borderRadius: 14, padding: "20px 18px 16px", color: "#fff", fontFamily: "inherit" }}>
        <button type="button" aria-label="Close" onClick={onClose}
          style={{ position: "absolute", top: 6, right: 8, background: "none", border: "none", color: "rgba(255,255,255,.5)", fontSize: 20, cursor: "pointer", minWidth: 44, minHeight: 44, touchAction: "manipulation" }}>×</button>
        {/* S70 (Junid, 12 Dec): the same pop-up, a second trigger — the hub's
            ONE unit of this size is the display pair itself. */}
        <div style={{ fontSize: 16, fontWeight: 800, color: "#FBBF24", marginBottom: 6, paddingRight: 40 }}>
          {prompt.lastPair
            ? "Display is the last pair — tell the customer."
            : `Display is the last size ${formatSize(prompt.size)} available`}
        </div>
        <div style={{ fontSize: prompt.outSize ? 16 : 12.5, color: "rgba(255,255,255,.65)", marginBottom: 14 }}>
          {prompt.lastPair
            ? `${prompt.product?.name ? `${prompt.product.name} — ` : ""}size ${formatSize(prompt.size)}.${prompt.outSize && prompt.stores?.length ? ` On display at ${prompt.stores.join(" and ")}.` : ""} ${prompt.outSize && prompt.openRequest ? "A display partner request for this shoe is already open." : "It goes to the warehouse as a display partner request."}`
            : `${prompt.product?.name ? `${prompt.product.name} — ` : ""}on display ${prompt.days} days.`}
        </div>
        {prompt.outSize ? (
          // S108-DISPLAYCHOICE: two big buttons; nothing is requested unless Request display is tapped.
          <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
            {prompt.showAlternatives ? (
              <button type="button" data-testid="display-show-alternatives" onClick={onShowAlternatives}
                style={{ width: "100%", minHeight: 48, padding: "12px 14px", borderRadius: 10, border: "1px solid rgba(255,255,255,.3)", background: "rgba(255,255,255,.08)", color: "#fff", fontWeight: 700, fontSize: 16, cursor: "pointer", fontFamily: "inherit", touchAction: "manipulation" }}>
                Show alternatives
              </button>
            ) : null}
            {prompt.openRequest ? (
              <button type="button" data-testid="display-request-already-open" onClick={onClose}
                style={{ width: "100%", minHeight: 48, padding: "12px 14px", borderRadius: 10, border: "1px solid rgba(255,255,255,.25)", background: "rgba(255,255,255,.06)", color: "#fff", fontWeight: 700, fontSize: 16, cursor: "pointer", fontFamily: "inherit", touchAction: "manipulation" }}>
                OK
              </button>
            ) : (
              <button type="button" data-testid="order-display-pair" onClick={onOrder}
                style={{ width: "100%", minHeight: 48, padding: "12px 14px", borderRadius: 10, border: "1px solid rgba(251,191,36,.7)", background: "rgba(251,191,36,.18)", color: "#FBBF24", fontWeight: 800, fontSize: 16, cursor: "pointer", fontFamily: "inherit", touchAction: "manipulation" }}>
                Request display
              </button>
            )}
          </div>
        ) : (
        <button type="button" data-testid="order-display-pair" onClick={onOrder}
          style={{ width: "100%", padding: "12px 14px", borderRadius: 10, border: "1px solid rgba(251,191,36,.7)", background: "rgba(251,191,36,.18)", color: "#FBBF24", fontWeight: 800, fontSize: 14, cursor: "pointer", fontFamily: "inherit", touchAction: "manipulation" }}>
          {prompt.lastPair ? "Request display partner" : "Order display pair"}
        </button>
        )}
      </div>
    </div>
  );
}

export function DisplaySellCounter({ sold, style }) {
  if (!Number.isFinite(sold)) return null;
  const hit = sold >= DISPLAY_SELL_TARGET;
  return (
    <span data-testid="display-sell-counter" title="Display pairs sold today"
      style={{ display: "inline-flex", alignItems: "center", gap: 6, padding: "6px 12px", borderRadius: 999, fontSize: 13, fontWeight: 400, whiteSpace: "nowrap",
        background: "var(--id-ctl-bg)", border: "1px solid var(--id-line)", color: hit ? "var(--sky-good)" : "var(--id-amber)", ...style }}>
      Display pairs today {sold} / {DISPLAY_SELL_TARGET}
    </span>
  );
}
