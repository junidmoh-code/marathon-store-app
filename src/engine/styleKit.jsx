// ─── ENGINE: the Style Kit: kits, reference photos, prompts, categories and products assigned to a kit ───
// Moved out of App.jsx word for word by scripts/diag/newapp/lift.mjs (S145-REDESIGN,
// 23 Dec 2026). The old screens and the new app both run THIS code. The text
// between "@lift" and "@end" is the original; lift.test.js proves nothing changed.
import { useState, useEffect, useRef, useMemo } from "react";
import { ref, onValue, set, update, remove } from "firebase/database";
import { ref as storageRef, uploadBytes, getDownloadURL, deleteObject } from "firebase/storage";
import { database, storage } from "../firebase";
import { labelNumberFirst, numberRank } from "../utils/productSearch";
import { serverNowMs } from "../utils/serverTime";
import { setUpdateBusy } from "../update/updateChecker";
import { usePermissions } from "../components/PermissionsContext";
import { useTaxonomy } from "../components/admin/useTaxonomy";
import { kitDefs as skKitDefs, kitCounts as skKitCounts, enabledRefs as skEnabledRefs, promptFor as skPromptFor, slugKitKey as skSlugKitKey, categoryKitOf as skCategoryKitOf } from "../../functions/lib/style-kit-catalogue.mjs";
import {
  compressImageFile, STYLE_KIT_KINDS, STYLE_KIT_MAX_SENT,
} from "./core";

export function useStyleKitEngine({ products = [] }) {/*@lift useStyleKitEngine*/
  const { user } = usePermissions();
  const [kit, setKit] = useState({});
  useEffect(() => {
    const unsub = onValue(ref(database, "aiAssistant/styleKit"), snap => setKit(snap.val() || {}));
    return () => unsub();
  }, []);
  const { registry: taxonomy } = useTaxonomy();
  const [template, setTemplate] = useState("sneaker");
  const [uploadKind, setUploadKind] = useState("other");
  const [uploading, setUploading] = useState(false);
  const [msg, setMsg] = useState(null);
  const fileRef = useRef(null);
  // Prompt draft: null = showing the saved (or default) text; a string = edited.
  const [draft, setDraft] = useState(null);
  const [savingPrompt, setSavingPrompt] = useState(false);
  const [showCats, setShowCats] = useState(false);
  const [prodQ, setProdQ] = useState("");
  useEffect(() => { setDraft(null); setMsg(null); setProdQ(""); }, [template]);

  // ── The Catalogue: every kit, what it covers, what it sends ──
  const defs = useMemo(() => skKitDefs(kit), [kit]);
  const counts = useMemo(() => skKitCounts(products, kit), [products, kit]);
  const liveOf = (k) => skEnabledRefs(kit, k).length;
  const children = (parent) => Object.values(defs).filter(d => (d.parent || null) === parent);
  // Top-level kits in the built-in order, Junid's own after.
  const topKits = [...children(null)].sort((a, b) => (a.custom - b.custom));
  // A kit's products include its sub-kits' (Caps covers Caps > Trucker too).
  const coverTotal = (k, seen = new Set()) => {
    if (seen.has(k)) return 0; seen.add(k);
    return (counts[k] || 0) + children(k).reduce((n, c) => n + coverTotal(c.key, seen), 0);
  };
  const sel = defs[template] ? template : "sneaker";
  const selDef = defs[sel];

  const t = kit[sel] || {};
  const refsArr = useMemo(() => Object.entries(t.refs || {})
    .map(([id, r]) => ({ id, ...r }))
    .sort((a, b) => (a.addedAt || 0) - (b.addedAt || 0)), [t.refs]);
  const enabled = refsArr.filter(r => r.enabled !== false);
  // The generator sends the FIRST STYLE_KIT_MAX_SENT enabled refs (oldest first)
  // — badge exactly those so what's "live" is never a guess.
  const sentIds = new Set(enabled.slice(0, STYLE_KIT_MAX_SENT).map(r => r.id));
  // Where this kit's products go while it has no enabled photos.
  const fallbackFor = (k) => { let cur = defs[k]?.parent; while (cur && !liveOf(cur)) cur = defs[cur]?.parent; return cur ? defs[cur].label : "the house-style default (Sneakers / Clothing)"; };

  const isCustomPrompt = typeof t.prompt === "string" && t.prompt.trim().length > 0;
  const effectivePrompt = skPromptFor(kit, sel).prompt;
  const shownPrompt = draft !== null ? draft : effectivePrompt;
  const promptDirty = draft !== null && draft.trim() !== effectivePrompt.trim();

  const handleFiles = async (e) => {
    const files = [...(e.target.files || [])];
    e.target.value = "";
    if (!files.length) return;
    const target = sel; // the kit the files were picked for, even if Junid taps another kit mid-upload
    setUploading(true); setMsg(`Uploading ${files.length} reference${files.length === 1 ? "" : "s"} to ${defs[target]?.label || target}…`);
    // A new app version never reloads this tab under an upload (the updater's busy registry).
    setUpdateBusy("stylekit-upload", true);
    try {
    let ok = 0, fail = 0;
    for (const file of files) {
      try {
        // References drive scene fidelity — keep more detail than product thumbs.
        const blob = await compressImageFile(file, 1600, 800 * 1024);
        const refId = `r${serverNowMs()}_${Math.random().toString(36).slice(2, 7)}`;
        const path = `aiStudio/styleKit/${target}/${refId}.jpg`;
        const sRef = storageRef(storage, path);
        await uploadBytes(sRef, blob, { contentType: "image/jpeg", cacheControl: "public, max-age=31536000, immutable" });
        const url = await getDownloadURL(sRef);
        await set(ref(database, `aiAssistant/styleKit/${target}/refs/${refId}`), {
          url, path, enabled: true, addedAt: serverNowMs(), by: user?.email || "",
          ...(target === "clothing" ? { kind: uploadKind } : {}),
        });
        ok++;
      } catch (err) { fail++; console.warn("styleKit ref upload failed:", err); }
    }
    setMsg(`Added ${ok} reference${ok === 1 ? "" : "s"} to ${defs[target]?.label || target}${fail ? ` · ${fail} failed` : ""}.`);
    } finally { setUpdateBusy("stylekit-upload", false); setUploading(false); }
  };
  const toggleRef = (r) => update(ref(database, `aiAssistant/styleKit/${sel}/refs/${r.id}`), { enabled: r.enabled === false });
  const setRefKind = (r, kind) => update(ref(database, `aiAssistant/styleKit/${sel}/refs/${r.id}`), { kind });
  const deleteRef = async (r) => {
    if (!window.confirm("Delete this reference image?")) return;
    try {
      await remove(ref(database, `aiAssistant/styleKit/${sel}/refs/${r.id}`));
      if (r.path) deleteObject(storageRef(storage, r.path)).catch(() => {}); // best-effort; the RTDB entry is the source of truth
      setMsg("Reference deleted.");
    } catch (err) { setMsg(`Couldn't delete: ${err?.message || err}`); }
  };
  // Move a photo to another kit in one write: the same file, its entry re-homed (added time kept, so its
  // place in "first 6 sent" order is its own). One multi-path update — never in two kits, never in none.
  const moveRef = async (r, to) => {
    if (!to || to === sel) return;
    const { id, ...entry } = r;
    try {
      await update(ref(database, "aiAssistant/styleKit"), {
        [`${to}/refs/${id}`]: { ...entry, movedFrom: sel, movedAt: serverNowMs() },
        [`${sel}/refs/${id}`]: null,
      });
      setMsg(`Moved to ${defs[to]?.label || to}.`);
    } catch (err) { setMsg(`Couldn't move: ${err?.message || err}`); }
  };
  const savePrompt = async () => {
    const text = shownPrompt.trim();
    if (!text) { setMsg("Prompt can't be empty — use Reset to go back to the default."); return; }
    setSavingPrompt(true);
    try { await set(ref(database, `aiAssistant/styleKit/${sel}/prompt`), text); setDraft(null); setMsg("Prompt saved — applies from the next generation."); }
    catch (err) { setMsg(`Couldn't save: ${err?.message || err}`); }
    finally { setSavingPrompt(false); }
  };
  const resetPrompt = async () => {
    if (!window.confirm("Reset this kit's prompt to the built-in default?")) return;
    setSavingPrompt(true);
    try { await set(ref(database, `aiAssistant/styleKit/${sel}/prompt`), null); setDraft(null); setMsg("Reset to the built-in default prompt."); }
    catch (err) { setMsg(`Couldn't reset: ${err?.message || err}`); }
    finally { setSavingPrompt(false); }
  };
  // ── Sub-categories (Caps > Trucker) ──
  const addSubKit = async () => {
    const name = (window.prompt(`New sub-category under ${selDef.label} (e.g. Trucker):`) || "").trim();
    if (!name) return;
    let key = skSlugKitKey(`${sel}-${name}`);
    if (!key || defs[key] || key.startsWith("_")) key = `${key || "kit"}-${Math.random().toString(36).slice(2, 5)}`;
    try {
      await update(ref(database, `aiAssistant/styleKit/${key}`), { label: name, parent: sel, createdAt: serverNowMs(), by: user?.email || "" });
      setTemplate(key); setMsg(`Made ${selDef.label} › ${name}. Add its photos, then assign products or categories to it.`);
    } catch (err) { setMsg(`Couldn't make it: ${err?.message || err}`); }
  };
  const deleteSubKit = async () => {
    if (!selDef.custom) return;
    if (refsArr.length) { setMsg("Remove or move its photos first."); return; }
    if (children(sel).length) { setMsg("Delete or move its own sub-categories first."); return; }
    if (!window.confirm(`Delete the sub-category ${selDef.label}? Its products go back to ${defs[selDef.parent]?.label || "their category kit"}.`)) return;
    // Its own fields only — never the whole node, so a photo moved in from another tab meanwhile is not wiped.
    const updates = { [`${sel}/label`]: null, [`${sel}/parent`]: null, [`${sel}/prompt`]: null, [`${sel}/createdAt`]: null, [`${sel}/by`]: null };
    for (const [pid, k] of Object.entries(kit._routes?.products || {})) if (k === sel) updates[`_routes/products/${pid}`] = null;
    for (const [c, k] of Object.entries(kit._routes?.categories || {})) if (k === sel) updates[`_routes/categories/${c}`] = null;
    try { await update(ref(database, "aiAssistant/styleKit"), updates); setTemplate(selDef.parent || "sneaker"); }
    catch (err) { setMsg(`Couldn't delete: ${err?.message || err}`); }
  };
  // ── One-tap assignment ──
  const assignCategory = async (catKey, kitKey) => {
    // An explicit pick is stored as picked; "automatic" (empty) clears it back to the default map.
    try { await set(ref(database, `aiAssistant/styleKit/_routes/categories/${catKey}`), kitKey || null); }
    catch (err) { setMsg(`Couldn't assign: ${err?.message || err}`); }
  };
  const assignProduct = async (pid, kitKey) => {
    try { await set(ref(database, `aiAssistant/styleKit/_routes/products/${pid}`), kitKey || null); }
    catch (err) { setMsg(`Couldn't assign: ${err?.message || err}`); }
  };
  const productRoutes = kit._routes?.products || {};
  const assignedHere = useMemo(() => products.filter(p => p && productRoutes[p.id] === sel), [products, productRoutes, sel]);
  const prodHits = useMemo(() => {
    const q = prodQ.trim().toLowerCase();
    if (q.length < 2) return [];
    const words = q.split(/\s+/);
    return labelNumberFirst(products.filter(p => p && p.id && !p.deleted && (numberRank(p, q) || words.every(w => `${p.name || ""} ${p.sku || ""} ${p.barcode || ""}`.toLowerCase().includes(w)))), q).slice(0, 12);
  }, [products, prodQ]);
  const catRows = useMemo(() => {
    const byCat = {};
    for (const p of products) { if (!p || p.deleted || p.archived) continue; const k = p.categoryKey || ""; byCat[k] = (byCat[k] || 0) + 1; }
    const cats = Object.values(taxonomy?.cats || {}).filter(c => c && c.key && c.active !== false);
    const known = new Set(cats.map(c => c.key));
    const extra = Object.keys(byCat).filter(k => k && !known.has(k)).map(k => ({ key: k, label: k }));
    return [...cats, ...extra].map(c => ({ key: c.key, label: c.label || c.key, n: byCat[c.key] || 0, kit: skCategoryKitOf(kit, c.key) }))
      .sort((a, b) => String(a.label).localeCompare(String(b.label)));
  }, [products, taxonomy, kit]);
  const kitOptions = Object.values(defs).map(d => ({ key: d.key, label: d.parent ? `${defs[d.parent]?.label || d.parent} › ${d.label}` : d.label }));

  // Clothing kit: group by cosmetic garment-type label so the spread across
  // types is visible. Every other kit: one flat group.
  const groups = sel === "clothing"
    ? STYLE_KIT_KINDS.map(k => ({ kind: k, items: refsArr.filter(r => (r.kind || "other") === k) })).filter(g => g.items.length)
    : [{ kind: null, items: refsArr }];

  const chip = (on, tint = "#4A7FFF") => ({
    background: on ? `${tint}38` : "rgba(255,255,255,.05)", color: on ? "#C9D9FF" : "rgba(255,255,255,.55)",
    border: "1px solid " + (on ? `${tint}90` : "rgba(255,255,255,.13)"),
    borderRadius: 999, padding: "7px 14px", fontSize: 12, fontWeight: 700, cursor: "pointer",
  });/*@end useStyleKitEngine*/
  return {
    user, kit, setKit, taxonomy, template, setTemplate, uploadKind, setUploadKind, uploading, setUploading, msg, setMsg, fileRef, draft, setDraft,
    savingPrompt, setSavingPrompt, showCats, setShowCats, prodQ, setProdQ, defs, counts, liveOf, children, topKits, coverTotal, sel, selDef, t, refsArr,
    enabled, sentIds, fallbackFor, isCustomPrompt, effectivePrompt, shownPrompt, promptDirty, handleFiles, toggleRef, setRefKind, deleteRef, moveRef,
    savePrompt, resetPrompt, addSubKit, deleteSubKit, assignCategory, assignProduct, productRoutes, assignedHere, prodHits, catRows, kitOptions, groups,
    chip,
  };
}
