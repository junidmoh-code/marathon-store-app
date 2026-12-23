// ─── ENGINE: AI Photo Studio: the photos to review, the product picker, generate, approve, reject, keep, download, regenerate ───
// Moved out of App.jsx word for word by scripts/diag/newapp/lift.mjs (S145-REDESIGN,
// 23 Dec 2026). The old screens and the new app both run THIS code. The text
// between "@lift" and "@end" is the original; lift.test.js proves nothing changed.
import { useState, useRef, useMemo } from "react";
import { ref, update, get } from "firebase/database";
import { isAiPhotoUrl } from "../utils/aiPhoto";
import { httpsCallable } from "firebase/functions";
import { database, auth, functions } from "../firebase";
import { reviewPhotosPick } from "../components/admin/adminSearch";
import { setPrimaryPhotoInApp } from "../utils/primaryPhotoBrowser";
import { serverNowMs } from "../utils/serverTime";
import { useStageAsk } from "../components/shared/StageAsk";
import { startLookFor, defaultLookForAll, concreteCapable, MARATHON_ONLY_NOTE, LOOK_LABEL, concretePlateNeed } from "../utils/genLook";
import { concretePlateStatus } from "../utils/concretePlateStatus";
import { buildGenerateRequest, costByEngineStr, photoFailureSuffix } from "../components/shopify/aiStudioCore";
import {
  writeApprovedProposalThumb, usePhotoProposals, RECENT_DAYS, RECENT_CAP, uploadTs, saDay,
} from "./core";

export function useReviewPhotosEngine({ products = [] }) {/*@lift useReviewPhotosEngine*/
  const proposals = usePhotoProposals();
  const [busyId, setBusyId]   = useState(null);
  const [regenIds, setRegenIds] = useState(() => new Set()); // ids currently re-generating (per-row lock)
  const [dlIds, setDlIds]     = useState(() => new Set()); // ids currently downloading (per-row lock, UI)
  const dlBusyRef = useRef(new Set()); // synchronous double-click guard (state lags a fast second tap)
  // The product whose Regenerate popup is open (null = closed). The popup carries
  // its own AI + fix + comment choices and resets every time it opens, so nothing
  // stays selected after a send.
  const [regenFor, setRegenFor] = useState(null);
  const [bulkBusy, setBulkBusy] = useState(false);
  const [quality, setQuality] = useState("medium");
  // Engine: "auto" = route by category (Footwear→Gemini, else OpenAI); or force one
  // to compare. Only sent when not "auto"; the function auto-routes otherwise.
  const [engine, setEngine] = useState("auto");
  const engineArg = engine !== "auto" ? { engine } : {};
  // Style: "white" = classic white-bg re-shoot (default, unchanged behavior).
  // "house" = Marathon house-style scene — Style Kit references + Nano Banana
  // Pro (engine choice doesn't apply; the function forces NB Pro).
  const [style, setStyle] = useState("white");
  const house = style === "house";
  const styleArg = house ? { style: "house" } : {};
  // THE HOUSE STYLE, ASKED AT THE TAP (Junid, 30 Nov 2026): Marathon (the white / house choice above) or Concrete
  // (the fixed plate). A batch asks once.
  const { ask: askStages, sheet: lookSheet } = useStageAsk({ plateStatus: concretePlateStatus });
  // THE STAGE SHEET on this screen too (3 Dec 2026): this Generate's photo service runs Gemini alone, so Photoroom's tiles say so.
  const askLook = async (o) => (await askStages({ ...o, photoroom: false }))?.look || null;
  const [runBusy, setRunBusy] = useState(false);
  const [runMsg, setRunMsg]   = useState(null);
  const [lightbox, setLightbox] = useState(null);
  // Product picker: choose specific products to generate (multi-select).
  const [picking, setPicking]   = useState(false);
  const [pickSearch, setPickSearch] = useState("");
  // One filter value: "recent" = newest uploads (the default view) · "" = all ·
  // "cat:Footwear" = a whole top-level · "sub:Caps & Hats" = one subcategory.
  // Non-recent values come from a single grouped dropdown so subcategories are
  // directly pickable.
  const [pickFilter, setPickFilter] = useState("recent");
  const [selectedIds, setSelectedIds] = useState(() => new Set());
  // Re-run a product that already has a proposal (e.g. to redo earlier batches
  // through the improved engine). Off by default so the normal flow still hides
  // done products.
  const [includeDone, setIncludeDone] = useState(false);

  // Products already generated (pending/approved) are excluded so you don't re-pick
  // them; rejected ones stay available to retry.
  const handledIds = useMemo(() => new Set(
    Object.entries(proposals || {}).filter(([, v]) => v && v.status !== "rejected").map(([id]) => id)
  ), [proposals]);
  const pickList = useMemo(() => {
    let avail = (products || []).filter(p => p && p.id && p.name && p.photoUrl && (includeDone || !handledIds.has(p.id)));
    if (pickFilter.startsWith("cat:")) { const c = pickFilter.slice(4); avail = avail.filter(p => p.category === c); }
    else if (pickFilter.startsWith("sub:")) { const s = pickFilter.slice(4); avail = avail.filter(p => p.subcategory === s); }
    // Newest uploads across all categories (recent): last RECENT_DAYS days, newest
    // first, capped at RECENT_CAP for the grid. Label-number product ranks first.
    return reviewPhotosPick(avail, pickSearch, {
      recent: pickFilter === "recent", cutoff: serverNowMs() - RECENT_DAYS * 864e5, uploadTs, cap: RECENT_CAP,
    });
  }, [products, pickSearch, pickFilter, handledIds, includeDone]);
  // Day-grouped view of the Recent list: [{ day:"2026-07-06", items:[…] }, …].
  // pickList is already newest-first, so groups come out in display order.
  const recentGroups = useMemo(() => {
    if (pickFilter !== "recent") return [];
    const groups = [];
    for (const p of pickList) {
      const day = saDay(uploadTs(p));
      if (!groups.length || groups[groups.length - 1].day !== day) groups.push({ day, items: [] });
      groups[groups.length - 1].items.push(p);
    }
    return groups;
  }, [pickFilter, pickList]);
  // Per-category / per-subcategory count of products that are STILL pickable
  // (have a source photo + not already generated). Shown next to each dropdown
  // option so you can see at a glance which categories have work left — without
  // this, picking a fully-done category just shows "0 products" with no clue why.
  const availBuckets = useMemo(() => {
    const cat = {}, sub = {};
    for (const p of (products || [])) {
      if (!p || !p.id || !p.name || !p.photoUrl) continue;
      if (!includeDone && handledIds.has(p.id)) continue;
      if (p.category)    cat[p.category]    = (cat[p.category]    || 0) + 1;
      if (p.subcategory) sub[p.subcategory] = (sub[p.subcategory] || 0) + 1;
    }
    return { cat, sub };
  }, [products, handledIds, includeDone]);
  const toggleSel = (id) => setSelectedIds(s => { const n = new Set(s); n.has(id) ? n.delete(id) : n.add(id); return n; });
  // Add the products currently shown (after the category/search filters) to the
  // selection — e.g. "select all Jerseys" in one tap. Capped at the 200/batch
  // limit the generate flow enforces server-side, so the UI never promises more
  // than one run can process.
  const PICK_CAP = 200;
  const PICK_RENDER_CAP = 60; // only render this many rows (a category can be 1000+ → don't DOM/fetch 1000 full-res source photos). Narrow with a subcategory; counts in the dropdown show where the work is.
  const selectAllShown = () => setSelectedIds(s => {
    const n = new Set(s);
    for (const p of pickList) { if (n.size >= PICK_CAP) break; n.add(p.id); }
    return n;
  });
  const generateSelected = async () => {
    const ids = [...selectedIds];
    if (!ids.length) return;
    const byId = new Map((products || []).map((p) => [p && p.id, p]));
    // Concrete is clothing only: one question for the batch when it has clothing; the rest go to Marathon.
    const clothIds = ids.filter((id) => concreteCapable(byId.get(id)));
    const look = await askLook({ defaultLook: clothIds.length ? defaultLookForAll(clothIds.map((id) => byId.get(id) || {})) : "marathon", count: ids.length, concrete: clothIds.length > 0 });
    if (!look) return;
    const concrete = look === "concrete";
    const concreteIds = concrete ? clothIds : [];
    const marathonIds = ids.filter((id) => !concreteIds.includes(id));
    setRunBusy(true); setRunMsg(`Generating ${ids.length} selected — ${concreteIds.length ? `Concrete ${concreteIds.length}` : ""}${concreteIds.length && marathonIds.length ? ", " : ""}${marathonIds.length ? `Marathon ${marathonIds.length}${house ? " house style" : ""}` : ""} at ${quality}… (slow — image generation)${concrete && marathonIds.length ? ` · ${MARATHON_ONLY_NOTE} for the non-clothing ones` : ""}`);
    try {
      const call = httpsCallable(functions, "generateProductPhotos");
      // Each house's batch reports on its own: one failing never hides the other's (paid) results.
      const settled = await Promise.allSettled([
        concreteIds.length ? call({ productIds: concreteIds, reprocess: true, quality, style: "concrete" }) : null,
        marathonIds.length ? call({ productIds: marathonIds, reprocess: true, quality, ...engineArg, ...styleArg }) : null,
      ]);
      const parts = settled.map((x, i) => (x.status === "fulfilled" ? x.value : { data: { processed: 0, failed: (i === 0 ? concreteIds : marathonIds).length, failures: [{ id: "batch", reason: `${i === 0 ? "Concrete" : "Marathon"} batch: ${String(x.reason?.message || x.reason)}` }] } }));
      const sum = (k) => parts.reduce((n, p) => n + (Number(p?.data?.[k]) || 0), 0);
      const res = { data: { processed: sum("processed"), failed: sum("failed"), estCostUSD: sum("estCostUSD"), costByEngine: Object.assign({}, ...parts.map((p) => p?.data?.costByEngine || {})), failures: parts.flatMap((p) => p?.data?.failures || []) } };
      const d = res?.data || {};
      setRunMsg(`Done — ${d.processed} generated, ${d.failed} failed (≈ $${Number(d.estCostUSD || 0).toFixed(4)} est)${costByEngineStr(d.costByEngine)}${photoFailureSuffix(d.failures)}.`);
      setSelectedIds(new Set()); setPicking(false);
    } catch (e) {
      const m = String(e?.message || e);
      setRunMsg(`Couldn't run: ${m}${m.toLowerCase().includes("internal") || m.toLowerCase().includes("not-found") ? " — is generateProductPhotos deployed?" : ""}`);
    } finally { setRunBusy(false); }
  };

  const pending = useMemo(() => Object.entries(proposals || {})
    .filter(([, v]) => v && v.status !== "approved" && v.status !== "rejected")
    .map(([id, v]) => ({ id, ...v })), [proposals]);
  const decidedCount = useMemo(() => Object.values(proposals || {}).filter(v => v && (v.status === "approved" || v.status === "rejected")).length, [proposals]);

  const approve = async (row) => {
    setBusyId(row.id);
    try {
      // THE ONE WRITE (setPrimaryPhoto): the replaced photo goes to history
      // (Undo photo brings it back), and the till thumbnail is rebuilt from
      // the approved proposal BEFORE photoUrl moves.
      const res = await setPrimaryPhotoInApp(row.id, {
        product: products.find((x) => x.id === row.id) || {}, newUrl: row.proposedUrl, source: "ai_studio",
        // Approve = the approved photo is the display photo everywhere (Junid, 10 Dec 2026 — S65).
        approved: true,
        // The kept original is never replaced: set only when none is kept and the proposal's is a real original.
        by: auth.currentUser?.uid || null, extra: await (async () => {
          // The kept original as STORED now (not the render snapshot): never replaced once kept.
          const pr = products.find((x) => x.id === row.id) || {};
          if ((await get(ref(database, `products/${row.id}/photoUrlOriginal`))).val()) return {};
          const o = [row.originalUrl, pr.photoUrl].find((u) => typeof u === "string" && u && !isAiPhotoUrl(u));
          return o ? { photoUrlOriginal: o } : {};
        })(),
      }, { rebuildThumb: writeApprovedProposalThumb });
      if (!res.ok) throw new Error(res.message);
      await update(ref(database, `aiAssistant/photoProposals/${row.id}`), { status: "approved", decidedAt: serverNowMs() });
      return true;
    } catch (e) { setRunMsg(`Approve failed for “${row.name || row.id}”: ${e?.message || e}`); return false; }
    finally { setBusyId(null); }
  };
  // Save the CURRENT proposed photo onto the product as an extra angle, so a later
  // Regenerate (which re-shoots in place) doesn't throw away a good angle Gemini
  // already produced — at NO extra generation cost. Each generation has a unique,
  // permanent storage URL, so we just append that URL to products/{id}/gallery.
  const galleryOf = (id) => { const p = products.find(x => x.id === id); return Array.isArray(p?.gallery) ? p.gallery.filter(Boolean) : []; };
  const keepExtra = async (row) => {
    const url = row.proposedUrl;
    if (!url) return false;
    const gallery = galleryOf(row.id);
    if (gallery.includes(url)) { setRunMsg(`That photo is already kept for “${row.name || row.id}”.`); return true; }
    try {
      await update(ref(database, `products/${row.id}`), { gallery: [...gallery, url] });
      setRunMsg(`Kept as an extra angle for “${row.name || row.id}” — ${gallery.length + 1} extra${gallery.length ? "s" : ""} saved.`);
      return true;
    } catch (e) { setRunMsg(`Couldn't keep photo: ${e?.message || e}`); return false; }
  };
  const removeExtra = async (row, url) => {
    const gallery = galleryOf(row.id).filter(u => u !== url);
    try { await update(ref(database, `products/${row.id}`), { gallery }); setRunMsg(`Removed an extra angle from “${row.name || row.id}”.`); }
    catch (e) { setRunMsg(`Couldn't remove: ${e?.message || e}`); }
  };
  // Download the AI-generated (proposed) photo to the device. Storage URLs are
  // cross-origin, so a bare <a download> would just navigate — fetch → blob →
  // object-URL keeps the save-as behaviour (Firebase Storage sends CORS on GET).
  // On Safari/iOS the file-share sheet is used instead: a web page can't write
  // into the Photos library directly, but sharing the image FILE puts "Save
  // Image" one tap away — straight into Photos, never via the Downloads folder.
  // Falls back to opening the photo in a new tab if the fetch is blocked.
  const downloadPhoto = async (row) => {
    const url = row.proposedUrl;
    // Ref guard is synchronous — a double-click's second tap lands before React
    // re-renders the disabled state, so a state-only check would race.
    if (!url || dlBusyRef.current.has(row.id)) return;
    dlBusyRef.current.add(row.id);
    setDlIds(s => new Set(s).add(row.id));
    try {
      const res = await fetch(url);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const blob = await res.blob();
      const ext = (blob.type.split("/")[1] || "jpg").replace("jpeg", "jpg");
      const base = String(row.name || row.id).toLowerCase().replace(/[^\w]+/g, "-").replace(/^-+|-+$/g, "") || row.id;
      const file = new File([blob], `${base}-ai.${ext}`, { type: blob.type || "image/jpeg" });
      // Share sheet where supported (Safari/iOS/iPadOS): "Save Image" → Photos.
      if (typeof navigator !== "undefined" && navigator.canShare && navigator.canShare({ files: [file] })) {
        try {
          await navigator.share({ files: [file], title: row.name || "Product photo" });
          setRunMsg(`Shared “${row.name || row.id}” — tap "Save Image" to add it to Photos.`);
          return;
        } catch (e) {
          // User closed the sheet — not an error, and don't ALSO download.
          if (e?.name === "AbortError") return;
          // Share failed for real (e.g. gesture expired) → fall through to download.
        }
      }
      const a = document.createElement("a");
      a.href = URL.createObjectURL(blob);
      a.download = file.name;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(a.href), 4000);
      setRunMsg(`Downloaded “${row.name || row.id}” photo.`);
    } catch {
      window.open(url, "_blank", "noopener");
      setRunMsg("Direct download blocked — opened the photo in a new tab (right-click / long-press to save).");
    } finally {
      dlBusyRef.current.delete(row.id);
      setDlIds(s => { const n = new Set(s); n.delete(row.id); return n; });
    }
  };
  const reject = async (row) => {
    setBusyId(row.id);
    try { await update(ref(database, `aiAssistant/photoProposals/${row.id}`), { status: "rejected", decidedAt: serverNowMs() }); }
    catch (e) { setRunMsg(`Reject failed for “${row.name || row.id}”: ${e?.message || e}`); }
    finally { setBusyId(null); }
  };
  const approveAll = async () => {
    // A photo flagged "blurred bottom" is never approved in bulk (11 Dec 2026): it stays here to look at.
    const clear = pending.filter((r) => r.qualityFlag !== "blurred_bottom");
    const blurredN = pending.length - clear.length;
    if (!clear.length) { if (blurredN) setRunMsg(`Nothing approved: ${blurredN} with a blurred bottom — approve those one at a time, or Regenerate.`); return; }
    // The wear rule is a prompt, and a prompt is a request: the model can still
    // quietly tidy a scuff. On the Shopify product page a reviewer sees one
    // photo at a time beside its original; here one tap accepts everything, so
    // the dialog has to say what that means (owner ruling 2026-08-20).
    if (!window.confirm(
      `Approve ALL ${clear.length} photos?\n\n` +
      (blurredN ? `${blurredN} with a blurred bottom are left out.\n\n` : "") +
      `This swaps those products to the generated version. Originals are kept.\n\n` +
      `Wear is part of the goods: the AI is told to leave every scuff, scratch and worn edge exactly ` +
      `as photographed, but that is an instruction, not a guarantee. Approving all ${clear.length} ` +
      `without looking accepts any it tidied away.`
    )) return;
    setBulkBusy(true);
    let okN = 0, failN = 0;
    try { for (const r of clear) { (await approve(r)) ? okN++ : failN++; } }
    finally { setBulkBusy(false); setRunMsg(`Approved ${okN}${failN ? `, ${failN} failed (see above)` : ""}${blurredN ? `, ${blurredN} left out (blurred bottom)` : ""}.`); }
  };
  // Re-shoot THIS one product. opts from the Regenerate popup: { note, engine }.
  // The popup's choices win; "auto"/empty fall back to the studio-level engine.
  const regenerate = async (row, opts = {}) => {
    const prod = (products || []).find((p) => p && p.id === row.id) || row;
    // Regenerate starts on the house this proposal was made in; non-clothing goes straight to Marathon.
    const clothing = concreteCapable(prod);
    const look = await askLook({ defaultLook: clothing ? startLookFor({ ...prod, houseStyle: row.houseStyle || (row.style === "concrete" ? "concrete" : null) }) : "marathon", name: row.name || row.id, need: concretePlateNeed(prod), concrete: clothing });
    if (!look) return;
    if (!clothing) setRunMsg(`“${row.name || row.id}”: ${MARATHON_ONLY_NOTE}.`);
    setRegenIds(s => new Set(s).add(row.id));
    const note = String(opts.note || "").trim();
    const engine = opts.engine;
    setRunMsg(`Regenerating “${row.name || row.id}” — ${LOOK_LABEL[look]}${look !== "concrete" && house ? " house style" : ""} at ${quality}${!house && engine && engine !== "auto" ? ` via ${engine}` : ""}${note ? ` — “${note}”` : ""}…`);
    try {
      // The SAME request shape the Shopify product page sends (aiStudioCore) —
      // one builder, so a change to how the function is called can never reach
      // one surface and miss the other. `engineArg` is the studio-level engine
      // this popup fell back to when its own choice was "auto".
      const res = await httpsCallable(functions, "generateProductPhotos")(buildGenerateRequest({
        productId: row.id,
        style: house ? "house" : "white",
        note,
        engine: (engine === "gemini" || engine === "openai") ? engine : (engineArg.engine || "auto"),
        quality,
        look,
      }));
      const d = res?.data || {};
      setRunMsg(d.processed ? `Regenerated “${row.name || row.id}” (${quality}, ≈ $${Number(d.estCostUSD || 0).toFixed(4)})${costByEngineStr(d.costByEngine)}.` : `Regenerate failed for “${row.name || row.id}”${photoFailureSuffix(d.failures)}.`);
    } catch (e) { setRunMsg(`Regenerate failed for “${row.name || row.id}”: ${e?.message || e}`); }
    finally { setRegenIds(s => { const n = new Set(s); n.delete(row.id); return n; }); }
  };

  const imgBox = { width:"100%", aspectRatio:"1", objectFit:"contain", background:"rgba(255,255,255,.05)", borderRadius:12, border:"1px solid rgba(255,255,255,.08)", cursor:"zoom-in", display:"block" };/*@end useReviewPhotosEngine*/
  return {
    proposals, busyId, setBusyId, regenIds, setRegenIds, dlIds, setDlIds, dlBusyRef, regenFor, setRegenFor, bulkBusy, setBulkBusy, quality, setQuality,
    engine, setEngine, engineArg, style, setStyle, house, styleArg, askStages, lookSheet, askLook, runBusy, setRunBusy, runMsg, setRunMsg, lightbox,
    setLightbox, picking, setPicking, pickSearch, setPickSearch, pickFilter, setPickFilter, selectedIds, setSelectedIds, includeDone, setIncludeDone,
    handledIds, pickList, recentGroups, availBuckets, toggleSel, PICK_CAP, PICK_RENDER_CAP, selectAllShown, generateSelected, pending, decidedCount,
    approve, galleryOf, keepExtra, removeExtra, downloadPhoto, reject, approveAll, regenerate, imgBox,
  };
}
