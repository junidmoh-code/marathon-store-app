import { PrimaryPhoto } from "../shared/PrimaryPhoto.jsx";
import { retailPriceOf } from "../../utils/retailPrice";

/** "Popular this week" — a sideways row above the search results. Renders
 *  nothing when there is nothing to show. */
export default function PopularRow({ products, onPick }) {
  if (!products.length) return null;
  return (
    <div data-testid="popular-row" style={{ paddingBottom: 14 }}>
      <div style={{ fontSize: 12, fontWeight: 800, letterSpacing: ".06em", textTransform: "uppercase", color: "#9DBCFF", marginBottom: 8 }}>
        Popular this week
      </div>
      <div style={{ display: "flex", gap: 8, overflowX: "auto", paddingBottom: 4 }}>
        {products.map((p) => {
          const price = retailPriceOf(p);
          return (
            <button key={p.id} type="button" onClick={() => onPick(p)} title={p.name}
              style={{ flex: "0 0 112px", padding: 0, textAlign: "left", cursor: "pointer", overflow: "hidden", borderRadius: 12,
                       background: "rgba(255,255,255,.04)", border: "1px solid rgba(60,110,255,.3)", color: "#fff", fontFamily: "inherit" }}>
              <div style={{ width: "100%", height: 84, display: "flex", alignItems: "center", justifyContent: "center", background: "rgba(255,255,255,.05)", fontSize: 34 }}>
                {p.photoUrl
                  ? <PrimaryPhoto product={p} alt="" style={{ width: "100%", height: "100%", objectFit: "contain" }} />
                  : <span>{p.photo || "👟"}</span>}
              </div>
              <div style={{ padding: "6px 8px 8px" }}>
                <div style={{ fontSize: 12, fontWeight: 700, lineHeight: 1.25, height: 30, overflow: "hidden" }}>{p.name}</div>
                {price !== null && (
                  <div style={{ fontSize: 12, fontWeight: 800, color: "#4A7FFF", marginTop: 2 }}>
                    R{price.toLocaleString("en-ZA", { maximumFractionDigits: 2 })}
                  </div>
                )}
              </div>
            </button>
          );
        })}
      </div>
    </div>
  );
}
