// ─── ENGINE of SpecialsTab.jsx ───
// Moved out of SpecialsTab.jsx word for word by scripts/diag/newapp/lift.mjs (S145-REDESIGN).
// Made by the lifter: do not edit. The old screen and the new app both run THIS code. The text
// between "@lift" and "@end" is the original; src/engine/lift.test.js proves nothing changed.
// useSpecialsEngine: starting and ending specials, each with a preview
import { useEffect, useMemo, useState } from "react";
import { loadSpecials, startSpecials, endSpecials } from "./priceStore";
import { buildSpecialStartPlan, buildSpecialEndPlan } from "../../utils/specials";
import { serverNowIso } from "../../utils/serverTime";
import { auth } from "../../firebase";
import { specialsCandidates } from "./adminSearch";


export function useSpecialsEngine({ products = [] }) {/*@lift useSpecialsEngine*/
  const [specials, setSpecials] = useState(null); // null = loading
  const [notice, setNotice] = useState(null);
  const [busy, setBusy] = useState(false);
  // End flow
  const [endSelected, setEndSelected] = useState(() => new Set());
  const [endPreview, setEndPreview] = useState(null); // a built plan
  // Start flow
  const [search, setSearch] = useState("");
  const [addSelected, setAddSelected] = useState(() => new Set());
  const [mode, setMode] = useState("percent");
  const [percentDraft, setPercentDraft] = useState("");
  const [priceDraft, setPriceDraft] = useState("");
  const [plannedEnd, setPlannedEnd] = useState("");
  const [startPreview, setStartPreview] = useState(null); // a built plan

  const refresh = () => {
    loadSpecials().then((s) => {
      setSpecials(s || {});
      setEndSelected(new Set());
    }).catch((e) => setNotice({ kind: "err", text: `Could not load specials: ${e?.message || e}` }));
  };
  useEffect(() => { refresh(); }, []);

  const liveById = useMemo(() => new Map(products.filter((p) => p && p.id).map((p) => [p.id, p])), [products]);
  const active = useMemo(() => Object.entries(specials || {})
    .map(([pid, e]) => ({ pid, ...e }))
    .sort((a, b) => String(b.startedAt || "").localeCompare(String(a.startedAt || ""))), [specials]);

  const nowIso = serverNowIso();
  const today = nowIso.slice(0, 10);
  const overdue = (e) => e.plannedEndAt && String(e.plannedEndAt).slice(0, 10) < today;

  // Start-flow candidates: catalogue minus active specials, searched.
  const candidates = useMemo(() => {
    return specialsCandidates(products, specials, search, 30);
  }, [products, specials, search]);
  const selectedProducts = useMemo(() => {
    const byId = new Map(products.filter((p) => p && p.id).map((p) => [p.id, p]));
    return [...addSelected].map((id) => byId.get(id)).filter(Boolean);
  }, [products, addSelected]);

  const toggle = (set, setter) => (id) => setter((prev) => { const n = new Set(prev); n.has(id) ? n.delete(id) : n.add(id); return n; });
  const toggleAdd = toggle(addSelected, setAddSelected);
  const toggleEnd = toggle(endSelected, setEndSelected);

  const openStartPreview = () => {
    const user = auth.currentUser;
    const plan = buildSpecialStartPlan({
      products, specials: specials || {}, selectedIds: [...addSelected],
      mode, percentDraft, priceDraft, plannedEndAt: plannedEnd.trim() || null,
      startedAt: serverNowIso(), startedBy: user ? user.uid : null, startedByEmail: user?.email || null,
    });
    if (!plan.ok) { setNotice({ kind: "err", text: plan.error }); return; }
    setNotice(null);
    setStartPreview(plan);
  };

  // try/finally on every handler so a rejection can never strand the controls
  // disabled (CodeRabbit, PR #355).
  const doStart = async () => {
    if (!startPreview || busy) return;
    setBusy(true);
    try {
      const res = await startSpecials(startPreview);
      setStartPreview(null);
      if (!res.ok) { setNotice({ kind: "err", text: "Nothing was written: " + res.message }); refresh(); return; }
      setNotice({ kind: "ok", text: `Special started on ${res.count} product${res.count === 1 ? "" : "s"} (batch ${res.batchId}). End it from the list above — the old price comes back exactly.` });
      setAddSelected(new Set()); setSearch(""); setPercentDraft(""); setPriceDraft(""); setPlannedEnd("");
      refresh();
    } catch (e) {
      setNotice({ kind: "err", text: "Nothing was written: " + (e?.message || e) });
    } finally {
      setBusy(false);
    }
  };

  const openEndPreview = () => {
    const plan = buildSpecialEndPlan({ products, specials: specials || {}, selectedIds: [...endSelected] });
    if (!plan.ok) { setNotice({ kind: "err", text: plan.error }); return; }
    setNotice(null);
    setEndPreview(plan);
  };

  const doEnd = async () => {
    if (!endPreview || busy) return;
    setBusy(true);
    try {
      const res = await endSpecials(endPreview);
      setEndPreview(null);
      if (!res.ok) { setNotice({ kind: "err", text: "Nothing was written: " + res.message }); refresh(); return; }
      setNotice({ kind: "ok", text: `Special ended on ${res.count} product${res.count === 1 ? "" : "s"} — normal prices restored (batch ${res.batchId}).` });
      refresh();
    } catch (e) {
      setNotice({ kind: "err", text: "Nothing was written: " + (e?.message || e) });
    } finally {
      setBusy(false);
    }
  };/*@end useSpecialsEngine*/
  return {
    specials, setSpecials, notice, setNotice, busy, setBusy, endSelected, setEndSelected, endPreview, setEndPreview, search, setSearch, addSelected,
    setAddSelected, mode, setMode, percentDraft, setPercentDraft, priceDraft, setPriceDraft, plannedEnd, setPlannedEnd, startPreview, setStartPreview,
    refresh, liveById, active, nowIso, today, overdue, candidates, selectedProducts, toggle, toggleAdd, toggleEnd, openStartPreview, doStart,
    openEndPreview, doEnd,
  };
}
