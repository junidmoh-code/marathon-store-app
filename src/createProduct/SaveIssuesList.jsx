// "Needs a person" — products saved with the instant Save whose background
// steps have not finished 30 minutes later (S25-FASTSAVE, Junid 5 Dec 2026:
// "if a background step fails, the product is marked and listed for a person,
// never lost and never saved twice"). The product itself is saved and in the
// catalogue; this says what is still missing and what to do. The list comes
// from the productSaveIssues function (a keyed read of the last 48 hours),
// asked when the Add Product screen opens and every 10 minutes while it is
// open and in front (never while the app is hidden).
import { memo, useEffect, useState } from "react";
import { httpsCallable } from "firebase/functions";
import { functions } from "../firebase";

const FONT = "'Inter', -apple-system, sans-serif";
const REFRESH_MS = 10 * 60 * 1000;

export function issueText(missing) {
  const parts = [];
  if ((missing || []).includes("photo")) parts.push("no photo arrived — search for it below and add the photo (the phone that saved it may have been cleared)");
  if ((missing || []).includes("barcode")) parts.push("no barcode — open it from Stock → Barcodes and print a label");
  return parts.join("; ");
}

const hhmm = (ms) => { try { return new Date(ms).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }); } catch { return ""; } };

function SaveIssuesList({ onOpen = null }) {
  const [issues, setIssues] = useState([]);
  useEffect(() => {
    let alive = true, call = null;
    const load = async () => {
      try {
        if (!call) call = httpsCallable(functions, "productSaveIssues", { timeout: 20000 });
        const res = await call({});
        if (alive) setIssues(Array.isArray(res?.data?.issues) ? res.data.issues : []);
      } catch { /* not deployed yet, no signal, no permission: show nothing, try again later */ }
    };
    load();
    const t = setInterval(() => { if (typeof document === "undefined" || !document.hidden) load(); }, REFRESH_MS);
    return () => { alive = false; clearInterval(t); };
  }, []);
  if (!issues.length) return null;
  return (
    <div data-save-issues={issues.length} style={{ marginBottom: 14 }}>
      <div style={{ fontSize: 14, fontWeight: 500, color: "var(--sky-ink-deep)", margin: "0 2px 6px" }}>Needs a person · {issues.length}</div>
      {issues.map((x) => (
        <div key={x.productId} className="si-card" style={{ background: "rgba(251,191,36,.07)", border: "1px solid rgba(251,191,36,.35)", borderRadius: 24, padding: "14px 16px", marginBottom: 8, fontFamily: FONT }}>
          <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
            <div style={{ flex: 1, minWidth: 0 }}>
              <div style={{ fontSize: 15, fontWeight: 500, color: "#fff", lineHeight: 1.25, overflowWrap: "anywhere" }}>{x.name}</div>
              <div style={{ fontSize: 11, color: "rgba(255,255,255,.5)", marginTop: 2 }}>{x.sku ? `SKU ${x.sku} · ` : ""}saved {hhmm(x.savedAt)}</div>
            </div>
            {onOpen && <button onClick={() => onOpen(x.productId)} style={{ background: "rgba(255,255,255,.1)", color: "#fff", border: "none", borderRadius: 9, padding: "8px 12px", fontSize: 12, fontWeight: 700, cursor: "pointer", fontFamily: FONT }}>Open</button>}
          </div>
          <div style={{ fontSize: 13, fontWeight: 400, lineHeight: 1.4, color: "var(--sky-ink-deep, #FBBF24)", marginTop: 8 }}>Saved, but {issueText(x.missing)}.</div>
        </div>
      ))}
    </div>
  );
}
export default memo(SaveIssuesList);
