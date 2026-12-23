// ─── ENGINE of InitialDistributionWizard.jsx ───
// Moved out of InitialDistributionWizard.jsx word for word by scripts/diag/newapp/lift.mjs (S145-REDESIGN).
// Made by the lifter: do not edit. The old screen and the new app both run THIS code. The text
// between "@lift" and "@end" is the original; src/engine/lift.test.js proves nothing changed.
// useInitialDistributionEngine: sending the first stock from Central to the shops and hubs, resumable
import { useEffect, useMemo, useState } from "react";
import { ref, onValue, push, child } from "firebase/database";
import { database } from "../../firebase";
import { decodeSizeKey } from "../../utils/sizeKey";
import { applyMovement } from "./applyMovement";
import { transferMovementId } from "./transferDraft";
import { suggestInitialDistribution, distributionDests } from "./distributionSuggest";
import { useNetwork } from "../../utils/useNetwork";
import { centralId } from "./sectionRouting";
import { GRAY, FONT } from "./ui";
import { usePermissions } from "../PermissionsContext";

/*@lift core1*/

// ---- persisted batch draft (transferDraft idiom, one slot PER PRODUCT so a
// second product's distribution can never clobber another's unfinished batch)
const DRAFT_SCHEMA = 1;
const draftKey = (productId) => `initial_distribution_draft_v1:${productId}`;
function loadDistDraft(productId) {
  try {
    const d = JSON.parse(localStorage.getItem(draftKey(productId)) || "null");
    if (d && d.schema === DRAFT_SCHEMA && d.productId === productId &&
        d.batchId && Array.isArray(d.pending) && d.pending.length) return d;
  } catch { /* corrupt draft = no draft */ }
  return null;
}
// Returns false when storage is blocked (quota/private mode) so the wizard can
// warn that this device has no crash recovery; transfers stay idempotent.
function saveDistDraft(draft) {
  try { localStorage.setItem(draftKey(draft.productId), JSON.stringify({ schema: DRAFT_SCHEMA, ...draft })); return true; } catch { return false; }
}
function clearDistDraft(productId) {
  try { localStorage.removeItem(draftKey(productId)); } catch { /* ignore */ }
}/*@end core1*/

export {
  DRAFT_SCHEMA, draftKey, loadDistDraft, saveDistDraft, clearDistDraft,
};

export function useInitialDistributionEngine({ product, onClose }) {/*@lift useInitialDistributionEngine*/
  // Same actorRole resolution as every transfer-capable module (NoTargetQueue
  // et al.) — never trusted by the rules (they read the signed-in user's own
  // stockRole node), purely the ledger's audit stamp.
  const { permRecord, isSuperAdmin } = usePermissions();
  const actorRole = isSuperAdmin ? "admin" : (permRecord?.stockRole || null);
  const { registry: network } = useNetwork();

  // An unfinished batch for THIS product resumes instead of restarting.
  const [draft] = useState(() => loadDistDraft(product.id));
  const [step, setStep] = useState(draft ? "resume" : "ask"); // resume|ask → edit → done
  const [central, setCentral] = useState(null);        // { size: qty } live, decoded
  const [dests, setDests] = useState([]);               // destination list, from the suggestion output
  const [alloc, setAlloc] = useState({});               // { dest: { size: qty } } operator numbers
  const [locsOn, setLocsOn] = useState({});             // { dest: bool }
  const [busy, setBusy] = useState(false);
  const [batchId, setBatchId] = useState(draft?.batchId || null); // minted lazily at first confirm
  const [draftWarn, setDraftWarn] = useState(false);   // storage blocked — no crash recovery on this device
  const [result, setResult] = useState(null);          // { moved, failed:[{dest,size,qty,reason}] }
  const sizes = Array.isArray(product?.sizes) && product.sizes.length ? product.sizes : [];

  // Live Central on-hand for this one product — a single-node subscription,
  // same source of truth as Locator/SetQuantity (never a /stock-wide read).
  useEffect(() => {
    const unsub = onValue(ref(database, `stock/${centralId(network)}/${product.id}`), (snap) => {
      const out = {};
      for (const [k, cell] of Object.entries(snap.val() || {})) {
        out[decodeSizeKey(k)] = Math.max(0, Number(cell?.qty) || 0);
      }
      setCentral(out);
    }, () => setCentral({}));
    return unsub;
  }, [product.id]);

  // Preload: the raw standard tables and the module's default destination
  // selection (policy in the header comment). No availability clamping —
  // the over-allocation block below is the only shortage mechanism.
  const start = () => {
    // Destinations from the network registry: the original five in their
    // order, then Concrete, Hub 3 and the Concrete Stockroom (offered, never
    // pre-ticked while not live). Everything here leaves from Central, which
    // supplies both sections.
    const { suggestions, defaultOn } = suggestInitialDistribution({ product, dests: distributionDests(network), network });
    const destList = Object.keys(suggestions);
    const nextAlloc = {};
    for (const dest of destList) {
      const lines = {};
      for (const s of sizes) lines[s] = suggestions[dest]?.[s] ?? 0;
      nextAlloc[dest] = lines;
    }
    setDests(destList); setAlloc(nextAlloc); setLocsOn({ ...defaultOn }); setStep("edit");
  };

  // Remaining at Central per size = on-hand minus everything allocated to
  // enabled destinations. Negative → over-allocated → Confirm blocked.
  const remaining = useMemo(() => {
    const out = {};
    for (const s of sizes) {
      let allocated = 0;
      for (const dest of dests) {
        if (locsOn[dest]) allocated += alloc[dest]?.[s] || 0;
      }
      out[s] = (central?.[s] ?? 0) - allocated;
    }
    return out;
  }, [sizes, dests, alloc, locsOn, central]);
  const overAllocated = sizes.filter((s) => remaining[s] < 0);

  const enabledLines = useMemo(() => {
    const lines = [];
    for (const dest of dests) {
      if (!locsOn[dest]) continue;
      for (const s of sizes) {
        const qty = alloc[dest]?.[s] || 0;
        if (qty > 0) lines.push({ dest, size: s, qty });
      }
    }
    return lines;
  }, [alloc, locsOn, dests, sizes]);

  const setQty = (dest, size, qty) =>
    setAlloc((a) => ({ ...a, [dest]: { ...a[dest], [size]: Math.max(0, qty) } }));

  // ---- transfer layer handoff: the operator's final lines, nothing else ----
  // The draft is written BEFORE the first movement and re-saved after every
  // line, so at any instant it holds exactly the lines not yet confirmed
  // landed. It clears ONLY when nothing is pending.
  const runTransfers = async (lines, movedBase = 0) => {
    if (busy) return;
    setBusy(true);
    const batch = batchId || push(child(ref(database), "transfers")).key;
    setBatchId(batch);
    let moved = movedBase; const failed = [];
    let pending = lines.slice();
    setDraftWarn(!saveDistDraft({ productId: product.id, productName: product.name, batchId: batch, moved, pending }));
    for (const { dest, size, qty } of lines) {
      let res;
      try {
        res = await applyMovement({
          type: "transfer_out", productId: product.id, size, qty,
          from: centralId(network), to: dest, actorRole,
          reason: "initial_distribution",
          movementId: transferMovementId(batch, product.id, size, dest),
          link: { transferId: batch },
        });
      } catch (e) { res = { ok: false, reason: String(e?.message || e) }; }
      pending = pending.filter((l) => !(l.dest === dest && l.size === size));
      if (res.ok) moved += qty;
      else {
        const line = { dest, size, qty, reason: res.reason === "insufficient_stock" ? `only ${res.available} at Central` : res.reason };
        failed.push(line);
        pending = [...pending, { dest, size, qty }];
      }
      if (pending.length) saveDistDraft({ productId: product.id, productName: product.name, batchId: batch, moved, pending });
      else clearDistDraft(product.id);
    }
    setBusy(false);
    setResult({ moved, failed });
    setStep("done");
  };

  // Failed lines stay editable before a retry (an insufficient-stock line can
  // be lowered instead of failing forever). qty 0 drops the line — and the
  // draft — for that cell.
  const setFailedQty = (idx, qty) => {
    setResult((r) => {
      const failedNext = r.failed.map((f, i) => (i === idx ? { ...f, qty: Math.max(0, qty) } : f));
      const pending = failedNext.filter((f) => f.qty > 0).map(({ dest, size, qty: q }) => ({ dest, size, qty: q }));
      if (pending.length) saveDistDraft({ productId: product.id, productName: product.name, batchId, moved: r.moved, pending });
      else clearDistDraft(product.id);
      return { ...r, failed: failedNext };
    });
  };

  const destTotals = dests
    .map((dest) => ({ dest, units: locsOn[dest] ? sizes.reduce((n, s) => n + (alloc[dest]?.[s] || 0), 0) : 0 }))
    .filter((d) => d.units > 0);
  const totalUnits = destTotals.reduce((n, d) => n + d.units, 0);
  const centralLeft = sizes.reduce((n, s) => n + Math.max(0, remaining[s]), 0);

  const pill = (on) => ({
    border: on ? "1px solid rgba(74,127,255,.65)" : "1px solid rgba(255,255,255,.14)",
    background: on ? "rgba(60,110,255,.18)" : "rgba(255,255,255,.04)",
    color: on ? "#fff" : GRAY, borderRadius: 999, padding: "6px 12px",
    fontSize: 12, fontWeight: 700, cursor: busy ? "default" : "pointer",
    opacity: busy ? 0.6 : 1, fontFamily: FONT,
  });

  const retryLines = result ? result.failed.filter((f) => f.qty > 0).map(({ dest, size, qty }) => ({ dest, size, qty })) : [];/*@end useInitialDistributionEngine*/
  return {
    permRecord, isSuperAdmin, actorRole, network, draft, step, setStep, central, setCentral, dests, setDests, alloc, setAlloc, locsOn, setLocsOn, busy,
    setBusy, batchId, setBatchId, draftWarn, setDraftWarn, result, setResult, sizes, start, remaining, overAllocated, enabledLines, setQty, runTransfers,
    setFailedQty, destTotals, totalUnits, centralLeft, pill, retryLines,
  };
}
