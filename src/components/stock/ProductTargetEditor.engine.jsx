// ─── ENGINE of ProductTargetEditor.jsx ───
// Moved out of ProductTargetEditor.jsx word for word by scripts/diag/newapp/lift.mjs (S145-REDESIGN).
// Made by the lifter: do not edit. The old screen and the new app both run THIS code. The text
// between "@lift" and "@end" is the original; src/engine/lift.test.js proves nothing changed.
// useProductTargetEditorEngine: one product's targets at one location
import { useCallback, useMemo, useState } from "react";
import { saveProductTargets } from "./seatingStore";
import { overrideDraft, clearDraft, applyToAll, validateOverrideDraft, overridePlan, inheritedAt } from "./targetOverride";

/*@lift core1*/

// The identity of the numbers a preview was computed from — AND OF THE WORLD IT
// WAS COMPUTED AGAINST. Save is enabled only while the preview in hand carries
// the key of what is currently on screen.
//
// The context is in the key because the preview's answer depends on it: the
// inherited numbers, the cells and the existing rows all come from the ctx, and
// Refresh replaces the whole thing. Without it, a preview taken before a
// refresh stayed "current" while the world underneath it had moved — a
// reassurance about a state that no longer exists, which is the one thing this
// key exists to prevent. (CodeRabbit, PR #497.)
export function ctxSig(ctx, loc, pid) {
  // CANONICAL, not raw JSON. RTDB key order is not stable across reads, so a
  // plain stringify would report the world as changed on a re-read that
  // returned the same bytes — and a Save that disables itself for no visible
  // reason is a worse bug than the one this key fixes.
  const canon = (v) => {
    if (v === null || typeof v !== "object") return v;
    if (Array.isArray(v)) return v.map(canon);
    const out = {};
    for (const k of Object.keys(v).sort()) if (v[k] !== undefined) out[k] = canon(v[k]);
    return out;
  };
  return JSON.stringify(canon([ctx?.targets?.[loc]?.[pid] ?? null, ctx?.stock?.[loc]?.[pid] ?? null]));
}

export function draftKey(draft, sig = "") {
  const sizes = Object.keys(draft?.sizes || {}).sort()
    .map((k) => `${k}=${String(draft.sizes[k]?.target ?? "").trim()}`).join(",");
  return `${draft?.loc}::${draft?.pid}::${sizes}::rp=${String(draft?.reorderPoint ?? "").trim()}::${sig}`;
}/*@end core1*/
/*@lift core2*/

const FAILURES = {
  no_change: "nothing changed",
  drift: "these numbers changed while the screen was open — refresh and try again",
  confirm_foreign: "one of these rows was written elsewhere — confirm before clearing it",
  unsafe_key: "a size key could not be written safely",
  error: "the targets could not be written",
};/*@end core2*/

export {
  FAILURES,
};

export function useProductTargetEditorEngine({ seat, ctx, label, onDone, onFail, canWrite = false }) {/*@lift useProductTargetEditorEngine*/
  const { loc, pid } = seat;
  const [draft, setDraft] = useState(() => overrideDraft(ctx, loc, pid));
  const [everySize, setEverySize] = useState("");
  const [preview, setPreview] = useState(null);      // { key, model }
  const [busy, setBusy] = useState("");

  const errors = useMemo(() => validateOverrideDraft(draft), [draft]);
  const plan = useMemo(() => overridePlan(ctx, loc, pid, draft), [ctx, loc, pid, draft]);
  const keyNow = draftKey(draft, ctxSig(ctx, loc, pid));
  const stale = preview && preview.key !== keyNow;
  const saveable = canWrite && !busy && !Object.keys(errors).length && plan.dirty && preview && !stale;

  // What each size falls back to with no row of its own — the ghost number and
  // the "why". Computed once per render from the engine's own precedence.
  const inherited = useMemo(() => {
    const out = {};
    for (const k of Object.keys(draft.sizes)) out[k] = inheritedAt(ctx, loc, pid, k);
    return out;
  }, [ctx, loc, pid, draft.sizes]);

  const setSize = useCallback((k, v) => {
    setPreview(null);
    setDraft((d) => ({ ...d, sizes: { ...d.sizes, [k]: { ...d.sizes[k], target: v } } }));
  }, []);
  const setAll = useCallback((v) => {
    setPreview(null); setEverySize(v);
    setDraft((d) => applyToAll(d, v));
  }, []);
  const setRp = useCallback((v) => {
    setPreview(null);
    setDraft((d) => ({ ...d, reorderPoint: v }));
  }, []);

  const runPreview = async () => {
    if (busy || Object.keys(errors).length) return;
    const forKey = keyNow;
    setBusy("preview");
    try {
      // allowRemoveForeign on a DRY RUN only. A preview is a question, and
      // refusing to answer it until the owner has confirmed a removal would
      // mean asking for the confirmation before showing what it does. The SAVE
      // asks for itself, with the numbers named. (The server treats the flag as
      // permission to proceed, never as a decision that was made.)
      const res = await saveProductTargets({ ctx, loc, pid, draft, dryRun: true, allowRemoveForeign: true });
      if (!res.ok && res.reason === "no_change") { setPreview({ key: forKey, model: null, noChange: true }); return; }
      // Through FAILURES, like save and clear: saveProductTargets returns
      // reasons with no message of their own, so a failed preview otherwise
      // printed a raw token such as "unsafe_key" at the owner.
      if (!res.ok) { onFail(res.message || FAILURES[res.reason] || res.reason); return; }
      setPreview({ key: forKey, model: res.preview });
    } catch (e) { onFail(e?.message || String(e)); }
    finally { setBusy(""); }
  };

  const save = async () => {
    if (!saveable) return;
    // ── A ROW THIS CARD DID NOT WRITE IS NAMED BEFORE IT GOES ────────────────
    // Somebody typed those numbers deliberately. Removing one is legal — that
    // is what an owner-facing editor is for — but never quietly, and never
    // without the numbers being on screen at the moment of the decision. The
    // server refuses it outright without this flag.
    let allowRemoveForeign = false;
    if (plan.foreign.length) {
      const lines = plan.foreign.map((f) => `  ${f.sizeKey === "_" ? "One size" : f.sizeKey}: keep ${f.prev?.target ?? "—"}`).join("\n");
      const ok = typeof window !== "undefined" && window.confirm
        ? window.confirm(`${plan.foreign.length} of these rows were not written from this screen:\n\n${lines}\n\n`
          + `Clearing them lets ${label} follow the category policy again. The numbers are kept in the policy history.\n\nGo ahead?`)
        : false;
      if (!ok) return;
      allowRemoveForeign = true;
    }
    setBusy("save");
    try {
      const res = await saveProductTargets({ ctx, loc, pid, draft, allowRemoveForeign });
      if (!res.ok) { onFail(res.message || FAILURES[res.reason] || res.reason); return; }
      const n = (res.changes || plan.changes).length;
      onDone(`${label} — ${n} ${n === 1 ? "size" : "sizes"} updated.`);
    } catch (e) { onFail(e?.message || String(e)); }
    finally { setBusy(""); }
  };

  const clear = async () => {
    if (busy || !canWrite) return;
    const cleared = clearDraft(ctx, loc, pid);
    const p = overridePlan(ctx, loc, pid, cleared);
    if (!p.dirty) {
      // A CLEAR WITH NOTHING TO DO AND A CLEAR THAT CANNOT ACT ARE DIFFERENT
      // THINGS. When every overridden size carries a captured row the live rule
      // would refuse, the plan is empty — and saying "nothing here is
      // overridden" while the rows sit there sends the owner looking for a
      // screen that does not exist. Name the rows instead. (CodeRabbit, #497.)
      onFail(p.stuck.length
        ? `${p.stuck.length} ${p.stuck.length === 1 ? "size has" : "sizes have"} a record this screen cannot restore — clear ${p.stuck.length === 1 ? "it" : "them"} size by size above, or leave ${p.stuck.length === 1 ? "it" : "them"} as ${p.stuck.length === 1 ? "it is" : "they are"}.`
        : "Nothing here is overridden — every size already follows the category.");
      return;
    }
    const foreign = p.foreign.length;
    const ok = typeof window !== "undefined" && window.confirm
      ? window.confirm(`${label} goes back to following the category policy on `
        + `${p.remove.length + p.restore.length} ${p.remove.length + p.restore.length === 1 ? "size" : "sizes"}.`
        + (foreign ? `\n\n${foreign} of those rows were not written from this screen.` : "")
        + `\n\nGo ahead?`)
      : false;
    if (!ok) return;
    setBusy("clear");
    try {
      const res = await saveProductTargets({ ctx, loc, pid, draft: cleared, allowRemoveForeign: foreign > 0 });
      if (!res.ok) { onFail(res.message || FAILURES[res.reason] || res.reason); return; }
      onDone(`${label} — override cleared.`);
    } catch (e) { onFail(e?.message || String(e)); }
    finally { setBusy(""); }
  };

  const keys = Object.keys(draft.sizes);
  const oneSize = keys.length === 1 && keys[0] === "_";
  const rpInherited = Object.values(inherited).find((i) => i && typeof i.reorderPoint === "number");/*@end useProductTargetEditorEngine*/
  return {
    loc, pid, draft, setDraft, everySize, setEverySize, preview, setPreview, busy, setBusy, errors, plan, keyNow, stale, saveable, inherited, setSize,
    setAll, setRp, runPreview, save, clear, keys, oneSize, rpInherited,
  };
}
