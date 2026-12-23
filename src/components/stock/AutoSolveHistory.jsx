// ─── MISSING PRODUCTS › HISTORY (S66, Junid 10 Dec 2026) ─────────────────────
// Every auto-solve at intake, newest first: the product, where it went, the
// reason ("Timberland to Hub 1, 44 of 44"), and when. Undo works until Central
// has started on the stock (each request stands down on its own once picked or
// sent); an undone pattern stops auto-solving (the row's blockPath). Other
// rows of the Solved history are listed too, read-only here — their Undo stays
// where it always was.
// Reads the Solved history by key (orderByKey + limitToLast) — never whole.
import { useState } from "react";
import { ref, update } from "firebase/database";
import { database, auth } from "../../firebase";
import { serverNowMs } from "../../utils/serverTime";
import { useSolvedLog, markSolvedUndone } from "./solvedLogStore";
import { undoSneakerRequest } from "./missingActions";
/*@engine*/
import {
  when, useAutoSolveHistoryEngine,
} from "./AutoSolveHistory.engine.jsx";
export {
  undoAutoSolveRow,
} from "./AutoSolveHistory.engine.jsx";
/*@engine end*/
/*@lifted core1: SEED_RE, BLOCK_RE, undoAutoSolveRow, when (AutoSolveHistory.engine.jsx)*/

export default function AutoSolveHistory({ canUndo = true }) {/*@lifted useAutoSolveHistoryEngine (AutoSolveHistory.engine.jsx)*/
  const {
    log, ui, rows, onUndo,
  } = useAutoSolveHistoryEngine({ canUndo });/*@back*/
  if (!rows.length) return <div style={{ padding: 18, color: "rgba(255,255,255,.6)", fontSize: 13 }}>{log.settled ? "Nothing solved yet." : "Loading…"}</div>;
  return (
    <div data-history>
      {rows.map((u) => {
        const auto = u.kind === "autosolve";
        const undone = u.status === "undone" || ui[u.key]?.done;
        return (
          <div key={u.key} data-history-row={u.key} style={{ display: "flex", gap: 10, alignItems: "center", padding: "9px 10px", marginBottom: 6, borderRadius: 12, background: auto ? "rgba(61,220,132,.07)" : "rgba(255,255,255,.04)", border: `1px solid ${auto ? "rgba(61,220,132,.25)" : "rgba(255,255,255,.08)"}`, opacity: undone ? 0.55 : 1 }}>
            <div style={{ width: 44, height: 44, borderRadius: 9, overflow: "hidden", background: "#fff", flexShrink: 0 }}>
              {u.photo ? <img src={u.photo} alt="" style={{ width: "100%", height: "100%", objectFit: "cover" }} /> : null}
            </div>
            <div style={{ flex: 1, minWidth: 0, fontSize: 12.5, color: "rgba(255,255,255,.8)" }}>
              <div style={{ fontWeight: 800, color: "#fff", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{auto ? "Auto-solved — " : u.kind === "concrete" ? "Concrete — " : "Solved — "}{u.name}</div>
              <div>{auto ? u.msg || u.reason : u.msg || ""}</div>
              <div style={{ fontSize: 11, color: "rgba(255,255,255,.5)" }}>{[u.byName, when(u.at)].filter(Boolean).join(" · ")}{undone ? " · Undone" : ""}</div>
              {ui[u.key]?.err ? <div style={{ fontSize: 11.5, color: "#ff6b6b" }}>{ui[u.key].err}</div> : null}
            </div>
            {auto && !undone && canUndo ? (
              <button data-undo={u.key} onClick={() => onUndo(u)} disabled={!!ui[u.key]?.busy}
                style={{ background: "rgba(251,191,36,.08)", border: "1px solid rgba(251,191,36,.4)", color: "#fbbf24", borderRadius: 10, padding: "8px 12px", fontWeight: 800, fontSize: 12.5, flexShrink: 0 }}>
                {ui[u.key]?.busy ? "…" : "Undo"}
              </button>
            ) : null}
          </div>
        );
      })}
      {log.hasMore ? <button onClick={log.loadMore} style={{ width: "100%", minHeight: 40, borderRadius: 10, background: "rgba(255,255,255,.06)", color: "#fff", border: "none", fontWeight: 700 }}>Show older</button> : null}
    </div>
  );
}
