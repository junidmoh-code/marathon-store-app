// AiStudioView and everything only it uses, fetched when it is opened (utils/lazyScreen.jsx). Moved out of App.jsx by scripts/split/split-app.mjs.
import { SheetBack } from "../components/sky/innerBack.js";
import { useKept, useOnChange } from "../components/sky/wayBack.js";
import { useState, useEffect, useRef, useMemo, useDeferredValue, Fragment } from "react";
import { ref, onValue, set, update, remove, get } from "firebase/database";
import AiSpendTab from "../components/AiSpendTab";
import { isAiPhotoUrl } from "../utils/aiPhoto";
import { ref as storageRef, uploadBytes, getDownloadURL, getBlob, deleteObject } from "firebase/storage";
import { httpsCallable } from "../utils/callable.js";
import { database, storage, auth, functions } from "../firebase";
import { labelNumberFirst, numberRank } from "../utils/productSearch";
import { reviewPhotosPick } from "../components/admin/adminSearch";
import { writeApprovedThumbFromUrl } from "../utils/productThumb";
import { setPrimaryPhotoInApp } from "../utils/primaryPhotoBrowser";
import { serverNowMs } from "../utils/serverTime";
import { PrimaryPhoto } from "../components/shared/PrimaryPhoto.jsx";
import NearRows from "../components/shared/NearRows.jsx";
import { subscribeLivePath } from "../utils/sharedLiveRead";
import { setUpdateBusy } from "../update/updateChecker";
import { brandOnRename } from "../utils/brands.js";
import { CATEGORY_TREE } from "../utils/productCategory";
import { usePermissions } from "../components/PermissionsContext";
import { useStageAsk } from "../components/shared/StageAsk";
import { startLookFor, defaultLookForAll, concreteCapable, MARATHON_ONLY_NOTE, LOOK_LABEL, concretePlateNeed } from "../utils/genLook";
import { concretePlateStatus } from "../utils/concretePlateStatus";
// The photo regenerator's vocabulary and call-shaping, shared with the same
// tool on the Shopify product page so the two can never offer different fixes
// or send differently-shaped requests (src/components/shopify/aiStudioCore.js).
import { FIX_PRESETS, PHOTO_ENGINES, NOTE_MAX, buildGenerateRequest, costByEngineStr, photoFailureSuffix, toggleFix, fixFits } from "../components/shopify/aiStudioCore";
import ChipTabs from "../components/shared/ChipTabs.jsx";
import { headwearRenamePatch } from "../utils/headwearCategory.js";
import { useTaxonomy } from "../components/admin/useTaxonomy";
// The Style Kit Catalogue's routing — the SAME module the generators import (functions/lib).
import { kitDefs as skKitDefs, kitCounts as skKitCounts, enabledRefs as skEnabledRefs, promptFor as skPromptFor, slugKitKey as skSlugKitKey, categoryKitOf as skCategoryKitOf, coveringKit as skCoveringKit, CATEGORY_KIT as SK_CATEGORY_KIT, BASE_KITS as skBaseKits, MAX_REFS_SENT as SK_MAX_REFS_SENT } from "../../functions/lib/style-kit-catalogue.mjs";
import { compressImageFile, uploadThumbObject, removeThumbObject, uploadBoxPhoto, PHOTO_MAP_BY_ID, usePersistedTab, seedSearchIdentityFrom, useIsNarrow, InsightReorderTab } from "./shared.jsx";
import { ProductPhoto, FONT, RoleIcons } from "./base.jsx";

// ── THE APPROVED AI PHOTO NEEDS ITS OWN THUMBNAIL ────────────────────────────
// Approving an AI re-shoot points products/{id}/photoUrl at the proposal object
// and deliberately leaves photo.jpg alone. The offline thumbnail lives at ONE
// deterministic path per product and was generated from photo.jpg — so before
// this, an approval left the shop showing the clean white-background photo
// while every till showed the ORIGINAL, for ever. The logic lives in
// productThumb.js (testable, no Firebase imports); this binds it to this app's
// Storage handle.
//
// getBlob, not fetch(). The proposal URL carries a Firebase download token,
// which is a bearer credential that works without reference to the rules;
// getBlob goes through the SDK and is gated by them. (The bucket's CORS allows
// both — verified live, 2026-09-04.)
const downloadByUrl = (url) => getBlob(storageRef(storage, url));
const writeApprovedProposalThumb = (productId, proposedUrl) =>
  writeApprovedThumbFromUrl(productId, proposedUrl, {
    download: downloadByUrl, upload: uploadThumbObject, remove: removeThumbObject,
  });

function updateProductName(id, newName, product = null) {
  if (!id || !newName.trim()) return Promise.resolve();
  // Seed FIRST, then rename. The other order would race: a rebuild landing
  // between the two would read the new public name as the identity.
  return seedSearchIdentityFrom(product && product.id === id ? product : { id, name: null })
    .then(() => {
      // A product with no brand (or a flagged one) gets its brand re-derived
      // from the new name; a set brand is never touched (brands.js brandOnRename).
      const b = product && product.id === id ? brandOnRename(product, newName.trim()) : null;
      // A rename to a cap / beanie / bucket hat name re-files a one-size
      // product under Caps & Beanies in the same write (utils/headwearCategory.js).
      // Read by key, fresh: the caller may hold only the outgoing name.
      return get(ref(database, `products/${id}`)).then((snap) => {
        const hw = headwearRenamePatch(snap.val(), newName.trim());
        return update(ref(database, `products/${id}`), { name: newName.trim(), ...(b || {}), ...(hw || {}) });
      });
    })
    .catch(err => console.warn("updateProductName failed:", err));
}

// ─── AI NAME CLEANUP — REVIEW & APPROVE ───────────────────────────────────────
// Live view of /aiAssistant/nameProposals (written by the cleanProductNames Cloud
// Function — a vision + typed-name merge). The catalogue name changes ONLY when an
// admin approves a row here; nothing auto-applies. Approve writes the (optionally
// edited) suggested name to /products/{id}.name and marks the proposal approved;
// Reject marks it rejected; both decisions stop the row reappearing on a re-run.
export function useNameProposals() {
  const [proposals, setProposals] = useState({});
  // Shared and held (utils/sharedLiveRead.js): AI Studio opened this list once
  // per mount — and the photo list twice, from two tabs — and a trip to
  // another app cost it again. Measured 27 Nov 2026: names 873,650 B, photos
  // 592,901 B. One listener now, kept through a short hide.
  useEffect(() => {
    const unsub = subscribeLivePath("aiAssistant/nameProposals", snap => setProposals(snap.val() || {}),
      (err) => console.warn("/aiAssistant/nameProposals read failed:", err?.message ?? err));
    return () => unsub();
  }, []);
  return proposals;
}

// ─── AI PHOTO CLEANUP — REVIEW & APPROVE ──────────────────────────────────────
// Side-by-side original vs AI white-background re-shoot (written by the
// generateProductPhotos function to /aiAssistant/photoProposals). Approve swaps the
// product's photoUrl to the white-bg version but KEEPS the original (stored in
// photoUrlOriginal; the original file at products/{id}/photo.jpg is never touched).
// Reject discards. Nothing auto-applies.
export function usePhotoProposals() {
  const [proposals, setProposals] = useState({});
  // Shared and held (utils/sharedLiveRead.js): AI Studio opened this list once
  // per mount — and the photo list twice, from two tabs — and a trip to
  // another app cost it again. Measured 27 Nov 2026: names 873,650 B, photos
  // 592,901 B. One listener now, kept through a short hide.
  useEffect(() => {
    const unsub = subscribeLivePath("aiAssistant/photoProposals", snap => setProposals(snap.val() || {}),
      (err) => console.warn("/aiAssistant/photoProposals read failed:", err?.message ?? err));
    return () => unsub();
  }, []);
  return proposals;
}

// FIX_PRESETS, costByEngineStr and photoFailureSuffix moved to
// components/shopify/aiStudioCore.js when the Shopify product page gained the
// same regenerator — one definition, imported by both surfaces.

// ─── "RECENT" PICKER CATEGORY ─────────────────────────────────────────────────
// Newest photo uploads across ALL categories. Upload time = photoUpdatedAt
// (stamped on every admin photo upload/replace since 2026-07); fallback is the
// creation time encoded in the product id ("p" + serverNowMs() — every product id
// in the DB conforms), so legacy products sort correctly too. AI-studio
// approvals deliberately do NOT stamp photoUpdatedAt: an approved re-shoot
// isn't a new upload.
const RECENT_DAYS = 14; // ~20 uploads/day currently → a fortnight is plenty of lookback…
const RECENT_CAP  = 100; // …but render only the newest 100 (thumbnails are lazy-loaded, so a bigger grid than PICK_RENDER_CAP stays cheap)
const uploadTs = (p) => {
  if (typeof p?.photoUpdatedAt === "number" && p.photoUpdatedAt > 0) return p.photoUpdatedAt;
  const n = Number(String(p?.id || "").slice(1));
  return Number.isFinite(n) && n > 0 ? n : 0;
};
// SA-time (UTC+2, no DST) day bucket → header label "Today" / "Yesterday" / "3 Jul".
const saDay = (ms) => new Date(ms + 2 * 60 * 60 * 1000).toISOString().slice(0, 10);
const RECENT_MONTHS = ["Jan","Feb","Mar","Apr","May","Jun","Jul","Aug","Sep","Oct","Nov","Dec"];
const recentDayLabel = (day) => {
  if (day === saDay(serverNowMs())) return "Today";
  if (day === saDay(serverNowMs() - 864e5)) return "Yesterday";
  return `${Number(day.slice(8, 10))} ${RECENT_MONTHS[Number(day.slice(5, 7)) - 1]}`;
};

// One card in the Recent grid: square photo, name strip, green selection ring
// (same selected-green as the list rows). Still placeholder + fade-in so the
// grid doesn't pop as thumbnails arrive.
function RecentPickCard({ p, selected, onToggle }) {
  const [loaded, setLoaded] = useState(false);
  return (
    <div onClick={onToggle} title={p.name}
         style={{ position:"relative", borderRadius:12, overflow:"hidden", cursor:"pointer",
                  background:"rgba(255,255,255,.04)",
                  border:"1px solid " + (selected ? "rgba(74,202,122,.65)" : "rgba(255,255,255,.08)"),
                  boxShadow: selected ? "0 0 0 1px rgba(74,202,122,.65), 0 4px 18px rgba(74,202,122,.14)" : "none",
                  transition:"border-color .15s ease, box-shadow .15s ease" }}>
      <PrimaryPhoto product={p} alt="" onLoad={() => setLoaded(true)} fallback={<div style={{ width:"100%", aspectRatio:"1" }}/>}
           style={{ width:"100%", aspectRatio:"1", objectFit:"cover", display:"block",
                    opacity: loaded ? 1 : 0, transition:"opacity .25s ease" }}/>
      {!loaded && (
        <div style={{ position:"absolute", inset:0,
                      background:"rgba(255,255,255,.06)",
                      }}/>
      )}
      <div style={{ position:"absolute", left:0, right:0, bottom:0, padding:"14px 7px 5px",
                    background:"linear-gradient(transparent, rgba(0,0,0,.72))",
                    fontSize:10, fontWeight:600, color:"rgba(255,255,255,.88)",
                    overflow:"hidden", textOverflow:"ellipsis", whiteSpace:"nowrap" }}>{p.name}</div>
      {selected && (
        <span style={{ position:"absolute", top:5, right:5, width:20, height:20, borderRadius:"50%",
                       background:"#4ACA7A", color:"#04150B", fontSize:12, fontWeight:900,
                       display:"flex", alignItems:"center", justifyContent:"center" }}>✓</span>
      )}
    </div>
  );
}

function AdminReviewPhotosTab({ products = [] }) {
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
  const [picking, setPicking]   = useKept("AdminReviewPhotosTab.picking", false);
  const [pickSearch, setPickSearch] = useKept("AdminReviewPhotosTab.pickSearch", "");
  // One filter value: "recent" = newest uploads (the default view) · "" = all ·
  // "cat:Footwear" = a whole top-level · "sub:Caps & Hats" = one subcategory.
  // Non-recent values come from a single grouped dropdown so subcategories are
  // directly pickable.
  const [pickFilter, setPickFilter] = useKept("AdminReviewPhotosTab.pickFilter", "recent");
  const [selectedIds, setSelectedIds] = useState(() => new Set());
  // Re-run a product that already has a proposal (e.g. to redo earlier batches
  // through the improved engine). Off by default so the normal flow still hides
  // done products.
  const [includeDone, setIncludeDone] = useKept("AdminReviewPhotosTab.includeDone", false);

  // Products already generated (pending/approved) are excluded so you don't re-pick
  // them; rejected ones stay available to retry.
  const handledIds = useMemo(() => new Set(
    Object.entries(proposals || {}).filter(([, v]) => v && v.status !== "rejected").map(([id]) => id)
  ), [proposals]);
  const pickWith = (query) => {
    let avail = (products || []).filter(p => p && p.id && p.name && p.photoUrl && (includeDone || !handledIds.has(p.id)));
    if (pickFilter.startsWith("cat:")) { const c = pickFilter.slice(4); avail = avail.filter(p => p.category === c); }
    else if (pickFilter.startsWith("sub:")) { const s = pickFilter.slice(4); avail = avail.filter(p => p.subcategory === s); }
    // Newest uploads across all categories (recent): last RECENT_DAYS days, newest
    // first, capped at RECENT_CAP for the grid. Label-number product ranks first.
    return reviewPhotosPick(avail, query, {
      recent: pickFilter === "recent", cutoff: serverNowMs() - RECENT_DAYS * 864e5, uploadTs, cap: RECENT_CAP,
    });
  };
  const pickQ = useDeferredValue(pickSearch);   // the letter shows at once, the list follows
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const pickList = useMemo(() => pickWith(pickQ), [products, pickQ, pickFilter, handledIds, includeDone]);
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
    // What is typed now, never a list still catching up.
    for (const p of (pickQ === pickSearch ? pickList : pickWith(pickSearch))) { if (n.size >= PICK_CAP) break; n.add(p.id); }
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

  const imgBox = { width:"100%", aspectRatio:"1", objectFit:"contain", background:"rgba(255,255,255,.05)", borderRadius:12, border:"1px solid rgba(255,255,255,.08)", cursor:"zoom-in", display:"block" };

  return (
    <div style={{ padding:"0 14px 30px" }}>
      <div style={{ display:"flex", alignItems:"center", gap:10, padding:"6px 0 12px" }}>
        <span style={{ fontSize:18, fontWeight:700, color:"#fff", letterSpacing:-.2 }}>AI Photo Studio</span>
        <span style={{ background:"rgba(255,255,255,.06)", border:"1px solid rgba(255,255,255,.12)", color:"rgba(255,255,255,.6)", fontSize:11.5, fontWeight:600, padding:"3px 10px", borderRadius:999 }}>{pending.length} to review</span>
      </div>
      {lookSheet}
      <div className="ais-ctl" style={{ display:"flex", alignItems:"center", gap:8, flexWrap:"wrap", marginBottom:10 }}>
        <span style={{ fontSize:12, color:"rgba(255,255,255,.6)" }}>Quality</span>
        <select value={quality} onChange={e => setQuality(e.target.value)} title="OpenAI image quality (cost rises with quality; Gemini ignores it)"
                style={{ background:"rgba(255,255,255,.06)", border:"1px solid rgba(255,255,255,.15)", borderRadius:8, color:"#fff", padding:"7px 9px", fontSize:13 }}>
          <option value="low">low (~$0.01)</option>
          <option value="medium">medium (~$0.04)</option>
          <option value="high">high (~$0.17)</option>
        </select>
        <select value={engine} onChange={e => setEngine(e.target.value)} disabled={house}
                title={house ? "House style always runs on Nano Banana Pro" : "Engine: Auto routes Footwear→Gemini, else OpenAI. Force one to compare."}
                style={{ background:"rgba(255,255,255,.06)", border:"1px solid rgba(255,255,255,.15)", borderRadius:8, color:"#fff", padding:"7px 9px", fontSize:13, opacity: house ? .45 : 1 }}>
          <option value="auto">Auto (by category)</option>
          <option value="gemini">Gemini (~$0.067)</option>
          <option value="openai">OpenAI</option>
        </select>
        {/* Style: classic white background vs the Marathon house-style scene
            (Style Kit references + Nano Banana Pro — manage refs in Style Kit). */}
        <div className="id-join" role="group" aria-label="Style" style={{ display:"flex" }}>
          {[["white", "White bg", "Classic white-background re-shoot"], ["house", "House style", "Marathon scene from the Style Kit references — Nano Banana Pro, ~$0.14/image"]].map(([val, label, hint]) => {
            const on = style === val;
            return (
              <button key={val} aria-pressed={on} onClick={() => setStyle(val)} title={hint}
                      style={{ background: on ? (val === "house" ? "rgba(167,139,250,.28)" : "rgba(74,127,255,.28)") : "rgba(255,255,255,.04)",
                               color: on ? (val === "house" ? "#C4B5FD" : "#9DBCFF") : "rgba(255,255,255,.5)",
                               border:"none", padding:"8px 12px", fontSize:12, fontWeight:700, cursor:"pointer" }}>
                {label}
              </button>
            );
          })}
        </div>
        {/* Photos are made ONLY for products Junid picked (3 Oct) — no "generate the next N" sweep. */}
        <button onClick={generateSelected} disabled={runBusy || !selectedIds.size}
                title={selectedIds.size ? "Generate the products you picked — one photo each" : "Pick the products to generate first"}
                style={{ background:"#4A7FFF", color:"#fff", border:"none", borderRadius:9, padding:"8px 14px", fontSize:12.5, fontWeight:700, cursor: runBusy ? "wait" : selectedIds.size ? "pointer" : "not-allowed", opacity: runBusy || !selectedIds.size ? .6 : 1 }}>
          {runBusy ? "Generating…" : selectedIds.size ? `Generate ${selectedIds.size} picked (${quality})` : "Pick products to generate"}
        </button>
        <button onClick={() => setPicking(v => !v)}
                style={{ background: picking ? "#4A7FFF" : "rgba(74,127,255,.14)", color: picking ? "#fff" : "#7AA7FF", border:"1px solid rgba(74,127,255,.4)", borderRadius:9, padding:"8px 14px", fontSize:12.5, fontWeight:700, cursor:"pointer" }}>
          {picking ? "Close picker" : "Choose products…"}
        </button>
        {pending.length > 0 && (
          <button className="id-chip id-chip--sm" onClick={approveAll} disabled={bulkBusy}
                  style={{ cursor: bulkBusy ? "wait" : "pointer", opacity: bulkBusy ? .6 : 1 }}>
            {bulkBusy ? "Approving…" : `Approve all (${pending.length})`}
          </button>
        )}
      </div>
      {runMsg && <div style={{ fontSize:11.5, color:"rgba(255,255,255,.6)", marginBottom:10 }}>{runMsg}</div>}
      {decidedCount > 0 && <div style={{ fontSize:11, color:"rgba(255,255,255,.35)", marginBottom:10 }}>{decidedCount} already decided (hidden).</div>}

      {/* PRODUCT PICKER — search, tap to select as many as you want, then generate exactly those. */}
      {picking && (
        <div style={{ background:"rgba(8,11,20,.95)", border:"1px solid rgba(74,127,255,.3)", borderRadius:12, padding:12, marginBottom:14 }}>
          {/* View chips — "Recent" (newest uploads across all categories, the
              default) vs "Browse categories" (the grouped dropdown below). */}
          <div style={{ display:"flex", gap:8, marginBottom:8 }}>
            {[["recent", "✦ Recent"], ["", "Browse categories"]].map(([val, label]) => {
              const active = (pickFilter === "recent") === (val === "recent");
              return (
                <button key={val || "browse"} onClick={() => setPickFilter(val)}
                        style={{ background: active ? "var(--sky-fill)" : "rgba(255,255,255,.05)",
                                 color: active ? "#9DBCFF" : "rgba(255,255,255,.55)",
                                 border:"1px solid " + (active ? "rgba(74,127,255,.55)" : "rgba(255,255,255,.12)"),
                                 borderRadius:999, padding:"7px 14px", fontSize:12, fontWeight:700, cursor:"pointer",
                                 transition:"background .15s ease, color .15s ease, border-color .15s ease" }}>
                  {label}
                </button>
              );
            })}
          </div>
          <input value={pickSearch} onChange={e => setPickSearch(e.target.value)} placeholder="Search products by name or barcode…"
                 style={{ width:"100%", boxSizing:"border-box", background:"rgba(255,255,255,.06)", border:"1px solid rgba(255,255,255,.15)", borderRadius:8, color:"#fff", padding:"9px 11px", fontSize:16, marginBottom:8 }}/>
          {/* Category filter — ONE grouped dropdown: every top-level AND every subcategory
              (Caps & Hats, T-Shirts, Sneakers…) directly pickable, grouped by top level. */}
          {pickFilter !== "recent" && (
          <select value={pickFilter} onChange={e => setPickFilter(e.target.value)} aria-label="Filter by category"
                  style={{ width:"100%", boxSizing:"border-box", background:"rgba(255,255,255,.06)", border:"1px solid rgba(255,255,255,.15)", borderRadius:8, color:"#fff", padding:"8px 9px", fontSize:12.5, marginBottom:8 }}>
            <option value="">All categories</option>
            {Object.entries(CATEGORY_TREE).map(([top, subs]) => (
              <optgroup key={top} label={top}>
                <option value={`cat:${top}`}>All {top} ({availBuckets.cat[top] || 0})</option>
                {subs.map(s => <option key={s} value={`sub:${s}`}>{s} ({availBuckets.sub[s] || 0})</option>)}
              </optgroup>
            ))}
          </select>
          )}
          {/* Re-run already-done products (e.g. redo earlier batches through the improved
              engine). Counts + list switch to include them when on. */}
          <label style={{ display:"flex", alignItems:"center", gap:8, marginBottom:8, cursor:"pointer", fontSize:12, color:"rgba(255,255,255,.75)" }}>
            <input type="checkbox" checked={includeDone} onChange={e => { setIncludeDone(e.target.checked); setSelectedIds(new Set()); }} style={{ width:15, height:15, accentColor:"#4A7FFF", cursor:"pointer" }}/>
            Include already-done products <span style={{ color:"rgba(255,255,255,.4)" }}>(re-generate)</span>
          </label>
          <div style={{ display:"flex", alignItems:"center", justifyContent:"space-between", marginBottom:8 }}>
            <span style={{ fontSize:11, color:"rgba(255,255,255,.4)" }}>
              {pickFilter === "recent"
                ? <>{pickList.length} upload{pickList.length===1?"":"s"} · last {RECENT_DAYS} days{pickList.length >= RECENT_CAP ? ` (newest ${RECENT_CAP})` : ""}{selectedIds.size ? ` · ${selectedIds.size} selected` : ""}</>
                : <>{pickList.length} product{pickList.length===1?"":"s"} {includeDone ? "available (incl. done)" : "not yet done"}{!includeDone && handledIds.size ? ` · ${handledIds.size} hidden` : ""}{selectedIds.size ? ` · ${selectedIds.size} selected` : ""}</>}
            </span>
            {pickList.length > 0 && (
              <button onClick={selectAllShown}
                      style={{ background:"rgba(74,127,255,.16)", color:"#7AA7FF", border:"1px solid rgba(74,127,255,.4)", borderRadius:7, padding:"4px 10px", fontSize:11.5, fontWeight:700, cursor:"pointer", whiteSpace:"nowrap" }}>
                + Select all {Math.min(pickList.length, PICK_CAP)}
              </button>
            )}
          </div>
          {/* RECENT — day-grouped grid of newest uploads, tap to select. */}
          {pickFilter === "recent" && (
            <div style={{ maxHeight:420, overflowY:"auto" }}>
              {recentGroups.map(g => (
                <div key={g.day}>
                  <div style={{ display:"flex", alignItems:"center", gap:8, margin:"10px 2px 7px" }}>
                    <span style={{ fontSize:11, fontWeight:800, letterSpacing:.4, textTransform:"uppercase", color:"rgba(157,188,255,.85)" }}>{recentDayLabel(g.day)}</span>
                    <span style={{ flex:1, height:1, background:"linear-gradient(90deg, rgba(74,127,255,.28), transparent)" }}/>
                    <span style={{ fontSize:10.5, color:"rgba(255,255,255,.35)" }}>{g.items.length}</span>
                  </div>
                  <div style={{ display:"grid", gridTemplateColumns:"repeat(auto-fill, minmax(92px, 1fr))", gap:8 }}>
                    {g.items.map(p => <RecentPickCard key={p.id} p={p} selected={selectedIds.has(p.id)} onToggle={() => toggleSel(p.id)}/>)}
                  </div>
                </div>
              ))}
              {pickList.length === 0 && (
                <div style={{ textAlign:"center", padding:"28px 10px 22px" }}>
                  <div style={{ fontSize:22, marginBottom:6, opacity:.5 }}>✦</div>
                  <div style={{ fontSize:13, fontWeight:700, color:"rgba(255,255,255,.75)" }}>No recent uploads</div>
                  <div style={{ fontSize:11.5, color:"rgba(255,255,255,.4)", marginTop:4 }}>
                    {pickSearch.trim() ? `Nothing in the last ${RECENT_DAYS} days matches that search.` : `Nothing uploaded in the last ${RECENT_DAYS} days${!includeDone ? " that isn't already done — tick “Include already-done” to see everything" : ""}.`}
                  </div>
                </div>
              )}
            </div>
          )}
          {pickFilter !== "recent" && (
          <div style={{ maxHeight:380, overflowY:"auto", display:"flex", flexDirection:"column", gap:6 }}>
            {pickList.slice(0, PICK_RENDER_CAP).map(p => {
              const on = selectedIds.has(p.id);
              return (
                <div key={p.id} onClick={() => toggleSel(p.id)}
                     style={{ display:"flex", alignItems:"center", gap:10, padding:"6px 8px", borderRadius:9, cursor:"pointer",
                              background: on ? "rgba(74,202,122,.16)" : "rgba(255,255,255,.03)", border:"1px solid "+(on ? "rgba(74,202,122,.5)" : "rgba(255,255,255,.07)") }}>
                  <PrimaryPhoto product={p} alt="" fallback={<span style={{ width:38, height:38, borderRadius:7, background:"rgba(255,255,255,.08)", flexShrink:0 }}/>}
                       style={{ width:38, height:38, borderRadius:7, objectFit:"cover", background:"rgba(255,255,255,.08)", flexShrink:0 }}/>
                  <span style={{ flex:1, minWidth:0, fontSize:12.5, color:"#fff", overflow:"hidden", textOverflow:"ellipsis", whiteSpace:"nowrap" }}>{p.name}</span>
                  <span style={{ fontSize:15, color: on ? "#4ACA7A" : "rgba(255,255,255,.25)" }}>{on ? "✓" : "+"}</span>
                </div>
              );
            })}
            {pickList.length === 0 && <div style={{ color:"#555", fontSize:12, padding:"12px 4px" }}>{(pickSearch.trim() || pickFilter) ? "No products match these filters (those products may have no source photo, or are already done)." : "All products already generated 🎉"}</div>}
          </div>
          )}
          {pickList.length > PICK_RENDER_CAP && pickFilter !== "recent" && (
            <div style={{ fontSize:10.5, color:"rgba(255,255,255,.4)", marginTop:6 }}>
              Showing first {PICK_RENDER_CAP} of {pickList.length} — narrow with a subcategory or search. “Select all” still grabs up to {PICK_CAP}.
            </div>
          )}
          <div style={{ fontSize:10.5, color:"rgba(255,255,255,.3)", marginTop:4 }}>Tip: each batch caps at 200; for a big run, select in groups.</div>
          <div style={{ display:"flex", gap:8, marginTop:10 }}>
            <button onClick={generateSelected} disabled={!selectedIds.size || runBusy}
                    style={{ flex:1, background:"#4A7FFF", color:"#fff", border:"none", borderRadius:9, padding:"10px 0", fontSize:12.5, fontWeight:800, cursor: (!selectedIds.size||runBusy) ? "not-allowed" : "pointer", opacity: (!selectedIds.size||runBusy) ? .5 : 1 }}>
              {runBusy ? "Generating…" : `Generate ${selectedIds.size || ""} selected (${quality})`}
            </button>
            {selectedIds.size > 0 && (
              <button onClick={() => setSelectedIds(new Set())}
                      style={{ background:"rgba(255,255,255,.06)", color:"rgba(255,255,255,.7)", border:"1px solid rgba(255,255,255,.15)", borderRadius:9, padding:"10px 14px", fontSize:12.5, fontWeight:700, cursor:"pointer" }}>Clear</button>
            )}
          </div>
        </div>
      )}

      {pending.length === 0 && !picking && (
        <div style={{ textAlign:"center", color:"#555", padding:"2.5rem 1rem", fontSize:"0.9rem" }}>
          No photo proposals to review. Pick products with “Choose products…” to re-shoot them on a white background — one photo each.
        </div>
      )}

      <div style={{ display:"flex", flexDirection:"column", gap:12 }}>
        {pending.map(row => {
          const busy = busyId === row.id;
          const regen = regenIds.has(row.id);
          const extras = galleryOf(row.id);
          return (
            <div key={row.id} className="prow" style={{ background:"rgba(255,255,255,.025)", border:"1px solid rgba(255,255,255,.08)", borderRadius:16, padding:14 }}>
              <div style={{ display:"flex", alignItems:"center", gap:8, marginBottom:12 }}>
                <span style={{ fontSize:14, fontWeight:600, color:"#fff", letterSpacing:-.1, overflow:"hidden", textOverflow:"ellipsis", whiteSpace:"nowrap", flex:1, minWidth:0 }}>{row.name || "(no name)"}</span>
                {row.style === "house" && (
                  <span title={`House style · ${row.template || "?"} template · ${row.refsUsed ?? 0} reference${row.refsUsed === 1 ? "" : "s"}`}
                        style={{ background:"rgba(167,139,250,.18)", border:"1px solid rgba(167,139,250,.45)", color:"#C4B5FD", fontSize:10, fontWeight:800, padding:"2px 8px", borderRadius:999, flexShrink:0 }}>
                    ⌗ HOUSE
                  </span>
                )}
                {row.qualityFlag === "blurred_bottom" && (
                  <span data-testid={`blurred-${row.id}`} style={{ background:"#F59E0B", color:"#000", fontSize:10, fontWeight:800, padding:"2px 8px", borderRadius:999, flexShrink:0 }}>Blurred bottom</span>
                )}
                {(row.houseStyle || row.style === "concrete") && (
                  <span data-testid={`house-${row.id}`} style={{ background: (row.houseStyle || row.style) === "concrete" ? "#E5E5E5" : "rgba(74,127,255,.25)", color: (row.houseStyle || row.style) === "concrete" ? "#000" : "#9DBCFF", fontSize:10, fontWeight:800, padding:"2px 8px", borderRadius:999, flexShrink:0 }}>
                    {(row.houseStyle || row.style) === "concrete" ? "Concrete" : "Marathon"}
                  </span>
                )}
                {row.engine && (
                  <span style={{ display:"inline-flex", alignItems:"center", gap:5, fontSize:11, fontWeight:600, color:"rgba(255,255,255,.45)", flexShrink:0 }}>
                    <span style={{ width:6, height:6, borderRadius:"50%", background: row.engine === "gemini" ? "#F59E0B" : row.engine === "nbpro" ? "#A78BFA" : "#7AA7FF" }}/>
                    {row.engine === "gemini" ? "Gemini" : row.engine === "nbpro" ? "NB Pro" : "OpenAI"}{Number(row.costUSD) > 0 ? ` · $${Number(row.costUSD).toFixed(3)}` : ""}
                  </span>
                )}
              </div>
              <div style={{ display:"flex", alignItems:"center", gap:8, marginBottom:12 }}>
                <div style={{ flex:1, minWidth:0 }}>
                  <div style={{ fontSize:9, fontWeight:700, color:"rgba(255,255,255,.3)", marginBottom:5, letterSpacing:1 }}>BEFORE</div>
                  <img src={row.originalUrl} alt="" onClick={() => setLightbox(row.originalUrl)} style={imgBox}/>
                </div>
                <span style={{ color:"rgba(255,255,255,.2)", fontSize:16, marginTop:18, flexShrink:0 }}>→</span>
                <div style={{ flex:1, minWidth:0 }}>
                  <div style={{ fontSize:9, fontWeight:700, color:"rgba(123,167,255,.7)", marginBottom:5, letterSpacing:1 }}>AFTER</div>
                  <img src={row.proposedUrl} alt="" onClick={() => setLightbox(row.proposedUrl)} style={imgBox}/>
                </div>
              </div>
              {/* Extras + keep on one quiet line: kept angles on the left, a ghost
                  "Keep angle" chip on the right. Tap a thumb to zoom; × to remove. */}
              <div style={{ display:"flex", alignItems:"center", gap:7, flexWrap:"wrap", marginBottom:12 }}>
                {extras.length > 0 && <span style={{ fontSize:9, fontWeight:700, color:"rgba(255,255,255,.35)", letterSpacing:1 }}>EXTRAS</span>}
                {extras.map((u) => (
                  <div key={u} style={{ position:"relative" }}>
                    <img src={u} alt="" onClick={() => setLightbox(u)} style={{ width:34, height:34, borderRadius:8, objectFit:"cover", background:"#fff", border:"1px solid rgba(255,255,255,.12)", cursor:"zoom-in", display:"block" }}/>
                    <button onClick={() => removeExtra(row, u)} aria-label="Remove extra angle"
                            style={{ position:"absolute", top:-5, right:-5, width:15, height:15, borderRadius:"50%", background:"rgba(10,12,20,.9)", color:"rgba(255,255,255,.7)", border:"1px solid rgba(255,255,255,.2)", fontSize:10, lineHeight:1, cursor:"pointer", display:"flex", alignItems:"center", justifyContent:"center", padding:0 }}>×</button>
                  </div>
                ))}
                <button onClick={() => keepExtra(row)} disabled={busy || regen} title="Save this photo as an extra angle (no extra cost)"
                        style={{ marginLeft:"auto", display:"inline-flex", alignItems:"center", gap:5, background:"transparent", border:"1px solid rgba(255,255,255,.14)", color:"rgba(255,255,255,.65)", borderRadius:999, padding:"5px 11px", fontSize:11, fontWeight:600, cursor:(busy||regen)?"wait":"pointer" }}>
                  <span style={{ fontSize:12 }}>＋</span> Keep angle
                </button>
                <button onClick={() => downloadPhoto(row)} disabled={dlIds.has(row.id)} title="Download the AI-generated photo to this device"
                        style={{ display:"inline-flex", alignItems:"center", gap:5, background:"transparent", border:"1px solid rgba(255,255,255,.14)", color:"rgba(255,255,255,.65)", borderRadius:999, padding:"5px 11px", fontSize:11, fontWeight:600, cursor: dlIds.has(row.id) ? "wait" : "pointer", opacity: dlIds.has(row.id) ? .55 : 1 }}>
                  <span style={{ fontSize:12 }}>⬇</span> {dlIds.has(row.id) ? "Saving…" : "Download"}
                </button>
              </div>
              <div style={{ display:"flex", flexWrap:"wrap", gap:8 }}>
                <button onClick={() => approve(row)} disabled={busy || regen}
                        style={{ flex:"1.4 1 100px", background:"rgba(74,202,122,.16)", border:"1px solid rgba(74,202,122,.35)", color:"#5FD894", borderRadius:11, padding:"11px 0", fontSize:13, fontWeight:700, cursor: (busy||regen) ? "wait" : "pointer", opacity: (busy||regen) ? .55 : 1 }}>
                  {busy ? "…" : "Approve"}
                </button>
                <button onClick={() => setRegenFor(row)} disabled={busy || regen}
                        title="Open regenerate options"
                        style={{ flex:1, display:"inline-flex", alignItems:"center", justifyContent:"center", gap:6, background:"rgba(255,255,255,.045)", border:"1px solid rgba(255,255,255,.1)", color:"rgba(255,255,255,.8)", borderRadius:11, padding:"11px 0", fontSize:13, fontWeight:600, cursor: (busy||regen) ? "wait" : "pointer", opacity: (busy||regen) ? .55 : 1 }}>
                  <span style={{ fontSize:13 }}>↻</span>{regen ? "…" : "Regenerate"}
                </button>
                <button onClick={() => reject(row)} disabled={busy || regen} title="Reject"
                        style={{ flexShrink:0, background:"transparent", border:"1px solid rgba(255,255,255,.1)", color:"rgba(255,120,120,.75)", borderRadius:11, padding:"11px 16px", fontSize:13, fontWeight:600, cursor: (busy||regen) ? "wait" : "pointer", opacity: (busy||regen) ? .55 : 1 }}>
                  Reject
                </button>
              </div>
            </div>
          );
        })}
      </div>

      {lightbox && (
        <div onClick={() => setLightbox(null)} style={{ position:"fixed", inset:0, background:"rgba(0,0,0,.9)", zIndex:9999, display:"flex", alignItems:"center", justifyContent:"center", padding:20 }}><SheetBack onClose={() => setLightbox(null)} />
          <img src={lightbox} alt="" style={{ maxWidth:"100%", maxHeight:"100%", objectFit:"contain", borderRadius:10 }}/>
        </div>
      )}
      {regenFor && (
        <RegenerateModal
          row={regenFor}
          quality={quality}
          house={house}
          product={products.find(p => p.id === regenFor.id)}
          extraCount={galleryOf(regenFor.id).length}
          onClose={() => setRegenFor(null)}
          onSubmit={async (opts) => { const r = regenFor; setRegenFor(null); if (opts.keepFirst) await keepExtra(r); regenerate(r, opts); }}
        />
      )}
    </div>
  );
}

// Regenerate popup — opens from a card's Regenerate button. Holds its OWN choices
// (AI + fixes + comment) in local state, so they reset every time it opens and
// nothing stays selected after a send. onSubmit closes it and fires the re-shoot.
// In house mode the engine picker is hidden (the function forces Nano Banana Pro)
// and sneakers get a box-photo slot: the product's real box shot is attached to
// every house generation so the AI reproduces the actual box, not a guess.
function RegenerateModal({ row, quality, house = false, product = null, extraCount = 0, onClose, onSubmit }) {
  const [engine, setEngine] = useState("gemini"); // default to Gemini for regenerates
  const [note, setNote] = useState("");
  const [keepFirst, setKeepFirst] = useState(true); // keep the current photo before re-shooting (no extra cost)
  // Box-photo slot state (house + sneaker only). boxUrl mirrors the product's
  // photoBoxUrl and updates optimistically after an upload. Mirror the backend's
  // clothing test EXACTLY (category === "Clothing" || productType === "clothing")
  // so we never show a box slot for something the function treats as clothing —
  // otherwise the uploaded box would be silently ignored in house generation.
  const isSneaker = !((product?.category || row.category) === "Clothing" || (product?.productType || row.productType) === "clothing");
  const [boxUrl, setBoxUrl] = useState(product?.photoBoxUrl || null);
  const [boxBusy, setBoxBusy] = useState(false);
  const [boxErr, setBoxErr] = useState(null);
  const boxFileRef = useRef(null);
  const handleBoxFile = async (e) => {
    const file = e.target.files[0];
    e.target.value = "";
    if (!file || !product?.id) return;
    setBoxBusy(true); setBoxErr(null);
    try { setBoxUrl(await uploadBoxPhoto(product.id, file)); }
    catch (err) { setBoxErr(String(err?.message || err)); }
    finally { setBoxBusy(false); }
  };
  // The SHARED toggle — this modal used to carry a byte-equivalent copy with
  // the 240 cap hardcoded. Two copies of one rule is how the two surfaces
  // start disagreeing, which is the whole reason aiStudioCore exists.
  const toggle = (instr) => setNote(n => toggleFix(n, instr));
  const lbl = { fontSize:11, fontWeight:700, color:"rgba(255,255,255,.5)", marginBottom:7, letterSpacing:.4 };
  const ENGINES = PHOTO_ENGINES;  // shared — the local copy had already drifted
  return (
    <div onClick={onClose} style={{ position:"fixed", inset:0, background:"rgba(4,6,12,.72)", zIndex:10000, display:"flex", alignItems:"center", justifyContent:"center", padding:16 }}><SheetBack onClose={onClose} can={!boxBusy} />
      <div onClick={e => e.stopPropagation()} style={{ width:"100%", maxWidth:440, maxHeight:"90vh", overflowY:"auto", background:"linear-gradient(180deg, rgba(18,22,38,.98), rgba(10,13,24,.98))", border:"1px solid rgba(74,127,255,.28)", borderRadius:18, boxShadow:"0 12px 24px -4px rgba(0,0,0,.45)", padding:18 }}>
        <div style={{ display:"flex", alignItems:"center", gap:11, marginBottom:16 }}>
          <img src={row.proposedUrl} alt="" style={{ width:54, height:54, borderRadius:11, objectFit:"cover", border:"1px solid rgba(255,255,255,.12)", background:"#fff", flexShrink:0 }}/>
          <div style={{ flex:1, minWidth:0 }}>
            <div style={{ fontSize:10.5, fontWeight:800, letterSpacing:1, color:"#7AA7FF" }}>✦ REGENERATE</div>
            <div style={{ fontSize:14.5, fontWeight:700, color:"#fff", overflow:"hidden", textOverflow:"ellipsis", whiteSpace:"nowrap" }}>{row.name || "(no name)"}</div>
          </div>
          <button onClick={onClose} aria-label="Close" style={{ background:"rgba(255,255,255,.06)", border:"1px solid rgba(255,255,255,.12)", color:"rgba(255,255,255,.6)", borderRadius:8, width:30, height:30, fontSize:17, cursor:"pointer", lineHeight:1, flexShrink:0 }}>×</button>
        </div>

        {!house && (<>
        <div style={lbl}>CHOOSE AI</div>
        <div style={{ display:"flex", flexWrap:"wrap", gap:7, marginBottom:16 }}>
          {ENGINES.map(([val, lab, hint]) => {
            const sel = engine === val;
            return (
              <button key={val} type="button" onClick={() => setEngine(val)}
                      style={{ flex:1, background: sel ? "linear-gradient(180deg,rgba(74,127,255,.32),rgba(74,127,255,.15))" : "rgba(255,255,255,.04)",
                               border:"1px solid "+(sel ? "rgba(74,127,255,.6)" : "rgba(255,255,255,.1)"), borderRadius:12, padding:"10px 6px", cursor:"pointer" }}>
                <div style={{ fontSize:12.5, fontWeight:800, color: sel ? "#fff" : "rgba(255,255,255,.75)" }}>{lab}</div>
                <div style={{ fontSize:9.5, color: sel ? "#9DBBFF" : "rgba(255,255,255,.4)", marginTop:2 }}>{hint}</div>
              </button>
            );
          })}
        </div>
        </>)}
        {house && (
          <div style={{ background:"rgba(167,139,250,.1)", border:"1px solid rgba(167,139,250,.35)", borderRadius:12, padding:"10px 12px", marginBottom:16 }}>
            <div style={{ fontSize:11.5, fontWeight:800, color:"#C4B5FD" }}>⌗ HOUSE STYLE · Nano Banana Pro</div>
            <div style={{ fontSize:10.5, color:"rgba(255,255,255,.55)", marginTop:3 }}>
              Re-shot in the Marathon scene using the Style Kit references (~$0.14/image).
            </div>
          </div>
        )}
        {house && isSneaker && (
          <>
            <div style={lbl}>BOX PHOTO <span style={{ fontWeight:500, color:"rgba(255,255,255,.3)" }}>attached automatically</span></div>
            <div style={{ display:"flex", alignItems:"center", gap:10, marginBottom:16, padding:"10px 12px", borderRadius:12,
                          background:"rgba(255,255,255,.04)", border:"1px solid rgba(255,255,255,.12)" }}>
              {boxUrl
                ? <img src={boxUrl} alt="Box" style={{ width:46, height:46, borderRadius:9, objectFit:"cover", background:"#fff", border:"1px solid rgba(255,255,255,.12)", flexShrink:0 }}/>
                : <span style={{ width:46, height:46, borderRadius:9, border:"1px dashed rgba(255,255,255,.25)", color:"rgba(255,255,255,.3)", fontSize:17, display:"flex", alignItems:"center", justifyContent:"center", flexShrink:0 }}>▣</span>}
              <span style={{ flex:1, minWidth:0, fontSize:11, color:"rgba(255,255,255,.55)", lineHeight:1.4 }}>
                {boxErr ? <span style={{ color:"#FF8A8A" }}>{boxErr}</span>
                        : boxUrl ? "This box shot is sent with the re-shoot so the AI reproduces the real box."
                                 : "No box photo yet — the AI will render this model's retail box from its knowledge. Add a real shot for an exact match."}
              </span>
              <input ref={boxFileRef} type="file" accept="image/*" onChange={handleBoxFile} style={{ display:"none" }}/>
              <button type="button" onClick={() => boxFileRef.current?.click()} disabled={boxBusy || !product?.id}
                      style={{ background:"rgba(167,139,250,.16)", color:"#C4B5FD", border:"1px solid rgba(167,139,250,.45)", borderRadius:9, padding:"7px 12px", fontSize:11.5, fontWeight:700, cursor: boxBusy ? "wait" : "pointer", flexShrink:0, opacity: boxBusy ? .6 : 1 }}>
                {boxBusy ? "Uploading…" : boxUrl ? "Replace" : "＋ Add box photo"}
              </button>
            </div>
          </>
        )}

        <div style={lbl}>WHAT NEEDS FIXING? <span style={{ fontWeight:500, color:"rgba(255,255,255,.3)" }}>tap any</span></div>
        <div style={{ display:"flex", flexWrap:"wrap", gap:6, marginBottom:16 }}>
          {FIX_PRESETS.map(([label, instr]) => {
            const on = note.includes(instr);
            // Without this the chip renders enabled once the note is full, and
            // the tap silently does nothing — a dead button, not a full box.
            const fits = fixFits(note, instr);
            return (
              <button key={label} type="button" onClick={() => toggle(instr)} disabled={!fits}
                      title={fits ? undefined : `No room left — the instruction is capped at ${NOTE_MAX} characters.`}
                      style={{ background: on ? "var(--sky-fill)" : "rgba(255,255,255,.05)", color: on ? "#cdddff" : "rgba(255,255,255,.7)",
                               border:"1px solid "+(on ? "rgba(74,127,255,.6)" : "rgba(255,255,255,.13)"), borderRadius:999, padding:"6px 12px", fontSize:11.5, fontWeight:700,
                               cursor: fits ? "pointer" : "not-allowed", opacity: fits ? 1 : .4 }}>
                {on ? "✓ " : ""}{label}
              </button>
            );
          })}
        </div>

        <div style={lbl}>COMMENT <span style={{ fontWeight:500, color:"rgba(255,255,255,.3)" }}>optional</span></div>
        <textarea value={note} onChange={e => setNote(e.target.value.slice(0, NOTE_MAX))} maxLength={NOTE_MAX} rows={2}
                  placeholder="Tell the AI exactly what to change…"
                  style={{ width:"100%", boxSizing:"border-box", background:"rgba(255,255,255,.06)", border:"1px solid "+(note.trim() ? "rgba(74,127,255,.5)" : "rgba(255,255,255,.14)"), borderRadius:10, color:"#fff", padding:"10px 12px", fontSize:12.5, resize:"vertical", fontFamily:"inherit" }}/>

        {/* Keep the current photo as an extra angle before re-shooting — so a good
            angle you already paid for isn't lost. No extra generation cost. */}
        <label style={{ display:"flex", alignItems:"flex-start", gap:9, marginTop:16, padding:"11px 12px", borderRadius:11, cursor:"pointer",
                        background: keepFirst ? "rgba(74,202,122,.1)" : "rgba(255,255,255,.04)", border:"1px solid "+(keepFirst ? "rgba(74,202,122,.4)" : "rgba(255,255,255,.12)") }}>
          <input type="checkbox" checked={keepFirst} onChange={e => setKeepFirst(e.target.checked)} style={{ width:16, height:16, accentColor:"#4ACA7A", cursor:"pointer", marginTop:1 }}/>
          <span style={{ fontSize:12.5, color:"#fff", lineHeight:1.35 }}>
            Keep the current photo as an extra angle first
            <span style={{ display:"block", fontSize:10.5, color:"rgba(255,255,255,.5)", marginTop:2 }}>
              Saves it onto the product (no extra cost) so this re-shoot can't lose it{extraCount ? ` · ${extraCount} already kept` : ""}.
            </span>
          </span>
        </label>
        <div style={{ display:"flex", gap:9, marginTop:14 }}>
          <button type="button" onClick={onClose}
                  style={{ background:"rgba(255,255,255,.06)", border:"1px solid rgba(255,255,255,.14)", color:"rgba(255,255,255,.7)", borderRadius:11, padding:"11px 16px", fontSize:13, fontWeight:700, cursor:"pointer" }}>Cancel</button>
          <button type="button" onClick={() => onSubmit({ engine: house ? "auto" : engine, note, keepFirst })}
                  style={{ flex:1, background: house ? "var(--sky-fill)" : "var(--sky-fill)", border:"none", color:"#fff", borderRadius:11, padding:"11px 0", fontSize:13.5, fontWeight:800, cursor:"pointer", boxShadow: house ? "0 6px 18px rgba(124,92,224,.4)" : "0 6px 18px rgba(61,107,255,.4)" }}>
            {house ? "⌗ Regenerate in house style" : `✦ Regenerate at ${quality}`}
          </button>
        </div>
      </div>
    </div>
  );
}

// ─── STYLE KIT — HOUSE-STYLE REFERENCE MANAGER + CATALOGUE ────────────────────
// Super-admin panel (inside AI Studio) for the reference images + locked prompts
// that drive house-style generations. Since 20 Nov 2026 (Junid) it is a
// CATALOGUE: one kit per catalogue category (Sneakers, Clothing, Caps, Beanies,
// Sunglasses, Perfumes, Bags, Belts, Jerseys, Slides, Tracksuits, Accessories …),
// sub-categories Junid makes himself (Caps > Trucker), and one-tap assignment of
// any category or product to a kit. Which kit a product uses is decided by ONE
// shared module — functions/lib/style-kit-catalogue.mjs — imported here, by the
// Shopify / AI Studio publisher and by the New Arrivals / Black Friday generator.
// Everything lives at /aiAssistant/styleKit/{kit} = { label?, parent?, prompt?, refs }
// (+ _routes/categories, _routes/products) and Storage aiStudio/styleKit/{kit}/{refId}.jpg;
// every generator re-reads it per call — changes apply to the NEXT generation.
// Cosmetic garment-type labels for CLOTHING refs — organisation only, so the
// spread across types is visible at a glance. The generator ignores them and
// sends the first enabled clothing refs regardless of label.
const STYLE_KIT_KINDS = ["cap", "tee", "jeans", "jacket", "tracksuit", "other"];
const STYLE_KIT_MAX_SENT = SK_MAX_REFS_SENT; // the generators' "first 6 sent" (lib/style-kit-catalogue.mjs)

function StyleKitPanel({ products = [] }) {
  const { user } = usePermissions();
  const [kit, setKit] = useState({});
  useEffect(() => {
    const unsub = onValue(ref(database, "aiAssistant/styleKit"), snap => setKit(snap.val() || {}));
    return () => unsub();
  }, []);
  const { registry: taxonomy } = useTaxonomy();
  const [template, setTemplate] = useKept("StyleKit.template", "sneaker");
  const [uploadKind, setUploadKind] = useState("other");
  const [uploading, setUploading] = useState(false);
  const [msg, setMsg] = useState(null);
  const fileRef = useRef(null);
  // Prompt draft: null = showing the saved (or default) text; a string = edited.
  const [draft, setDraft] = useState(null);
  const [savingPrompt, setSavingPrompt] = useState(false);
  const [showCats, setShowCats] = useKept("StyleKit.showCats", false);
  const [prodQ, setProdQ] = useKept("StyleKit.prodQ", "");
  useOnChange(() => { setDraft(null); setMsg(null); setProdQ(""); }, [template]);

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
  });
  const kitChip = (d, depth = 0) => {
    const on = sel === d.key;
    const live = liveOf(d.key);
    return (
      <Fragment key={d.key}>
        <button onClick={() => setTemplate(d.key)} title={live ? `${live} enabled photos` : `No photos yet — its products use ${fallbackFor(d.key)}`}
                style={{ ...chip(on, "#A78BFA"), ...(depth ? { padding: "5px 11px", fontSize: 11.5 } : {}), opacity: live || on ? 1 : .92 }}>
          {depth ? "› " : ""}{d.label} <span style={{ opacity:.65, fontWeight:600 }}>· {live} live · {coverTotal(d.key)} products</span>
        </button>
        {children(d.key).map(c => kitChip(c, depth + 1))}
      </Fragment>
    );
  };

  return (
    <div style={{ padding:"0 14px 30px" }}>
      <div style={{ display:"flex", alignItems:"center", gap:10, padding:"6px 0 4px", flexWrap:"wrap" }}>
                <span style={{ background:"rgba(255,255,255,.06)", border:"1px solid rgba(255,255,255,.2)", color:"rgba(255,255,255,.8)", fontSize:11.5, fontWeight:600, padding:"3px 10px", borderRadius:999 }}>
          drives ⌗ House style
        </span>
      </div>
      <details className="id-more"><summary>One kit per catalogue category. How it works</summary>
        One kit per catalogue category. Every Generate — Photo Studio, Shopify, New Arrivals, Regenerate — uses the
        kit for the product's category: its own kit first, then the parent kit, then the house-style default. A kit with no
        enabled photos is skipped. Each generation sends the product photo (+ box photo for sneakers) plus the first {STYLE_KIT_MAX_SENT} enabled
        references, then checks the result against the original photo.
      </details>

      {/* The Catalogue: every kit, its sub-categories, what it covers */}
      <div style={{ fontSize:11, fontWeight:800, letterSpacing:.6, textTransform:"uppercase", color:"rgba(196,181,253,.85)", margin:"4px 2px 8px" }}>Catalogue</div>
      <div style={{ display:"flex", gap:8, flexWrap:"wrap", marginBottom:10 }}>
        {topKits.map(d => kitChip(d))}
      </div>
      <div style={{ display:"flex", gap:8, flexWrap:"wrap", marginBottom:14 }}>
        <button onClick={addSubKit} style={{ ...chip(false), padding:"6px 12px", fontSize:11.5 }}>＋ Sub-category under {selDef.label}</button>
        <button onClick={() => setShowCats(v => !v)} style={{ ...chip(showCats), padding:"6px 12px", fontSize:11.5 }}>{showCats ? "Hide" : "Show"} categories → kits</button>
        {selDef.custom && <button onClick={deleteSubKit} style={{ ...chip(false), padding:"6px 12px", fontSize:11.5, color:"rgba(255,140,140,.9)" }}>Delete {selDef.label}</button>}
      </div>

      {showCats && (
        <div style={{ background:"rgba(8,11,20,.95)", border:"1px solid rgba(255,255,255,.1)", borderRadius:12, padding:"8px 10px", marginBottom:14 }}>
          <div style={{ fontSize:10.5, color:"rgba(255,255,255,.4)", margin:"2px 2px 8px" }}>
            Every category in the product catalogue and the kit it uses. Pick a kit to move a whole category.
          </div>
          {catRows.map(c => (
            <div key={c.key} style={{ display:"flex", alignItems:"center", gap:8, padding:"5px 2px", borderTop:"1px solid rgba(255,255,255,.05)" }}>
              <span style={{ flex:1, fontSize:12, color:"rgba(255,255,255,.8)" }}>{c.label} <span style={{ color:"rgba(255,255,255,.35)" }}>· {c.n}</span></span>
              <select value={kit._routes?.categories?.[c.key] && defs[kit._routes.categories[c.key]] ? kit._routes.categories[c.key] : ""} onChange={e => assignCategory(c.key, e.target.value)}
                      style={{ background:"rgba(255,255,255,.06)", border:"1px solid rgba(255,255,255,.14)", borderRadius:8, color:"rgba(255,255,255,.8)", padding:"4px 6px", fontSize:11.5, maxWidth:190 }}>
                <option value="">{SK_CATEGORY_KIT[c.key] ? `automatic (${defs[SK_CATEGORY_KIT[c.key]]?.label || SK_CATEGORY_KIT[c.key]})` : "house-style default"}</option>
                {kitOptions.map(o => <option key={o.key} value={o.key}>{o.label}</option>)}
              </select>
            </div>
          ))}
        </div>
      )}

      {/* The selected kit */}
      <div style={{ display:"flex", alignItems:"baseline", gap:8, margin:"6px 2px 8px", flexWrap:"wrap" }}>
        <span style={{ fontSize:15, fontWeight:800, color:"#fff" }}>{selDef.parent ? `${defs[selDef.parent]?.label} › ` : ""}{selDef.label}</span>
        <span style={{ fontSize:11.5, color:"rgba(255,255,255,.45)" }}>covers {coverTotal(sel)} product{coverTotal(sel) === 1 ? "" : "s"}</span>
      </div>

      {/* Upload row */}
      <div style={{ background:"rgba(8,11,20,.95)", border:"1px solid rgba(167,139,250,.3)", borderRadius:12, padding:12, marginBottom:14 }}>
        {sel === "clothing" && (
          <div style={{ display:"flex", alignItems:"center", gap:6, flexWrap:"wrap", marginBottom:10 }}>
            <span style={{ fontSize:11, fontWeight:700, color:"rgba(255,255,255,.45)", marginRight:2 }}>LABEL UPLOADS AS</span>
            {STYLE_KIT_KINDS.map(k => (
              <button key={k} onClick={() => setUploadKind(k)} style={{ ...chip(uploadKind === k, "#A78BFA"), padding:"5px 11px", fontSize:11 }}>
                {k}
              </button>
            ))}
            <span style={{ fontSize:10, color:"rgba(255,255,255,.35)", width:"100%", marginTop:2 }}>
              Labels only organise this grid — the generator uses all enabled clothing refs regardless.
            </span>
          </div>
        )}
        <div style={{ display:"flex", alignItems:"center", gap:10, flexWrap:"wrap" }}>
          <input ref={fileRef} type="file" accept="image/*" multiple onChange={handleFiles} style={{ display:"none" }}/>
          <button onClick={() => fileRef.current?.click()} disabled={uploading}
                  style={{ background:"var(--sky-fill)", color:"#fff", border:"none", borderRadius:9, padding:"9px 16px", fontSize:12.5, fontWeight:800, cursor: uploading ? "wait" : "pointer", opacity: uploading ? .6 : 1 }}>
            {uploading ? "Uploading…" : "＋ Add reference photos"}
          </button>
          <span style={{ fontSize:11, color:"rgba(255,255,255,.4)" }}>
            {enabled.length} enabled · first {Math.min(enabled.length, STYLE_KIT_MAX_SENT)} sent per generation
          </span>
        </div>
        {enabled.length === 0 && (
          <div style={{ marginTop:8, fontSize:11.5, color:"#FFC46B" }}>
            {skBaseKits.includes(sel)
              ? "⚠ No enabled references — house-style runs for this kit will fail until you add some."
              : `No photos yet — its products use ${fallbackFor(sel)} until you add some.`}
          </div>
        )}
      </div>
      {msg && <div style={{ fontSize:11.5, color:"rgba(255,255,255,.6)", marginBottom:10 }}>{msg}</div>}

      {/* Reference grid (clothing: grouped by garment-type label) */}
      {groups.map(g => (
        <div key={g.kind || "all"} style={{ marginBottom:6 }}>
          {g.kind && (
            <div style={{ display:"flex", alignItems:"center", gap:8, margin:"10px 2px 7px" }}>
              <span style={{ fontSize:11, fontWeight:800, letterSpacing:.6, textTransform:"uppercase", color:"rgba(196,181,253,.85)" }}>{g.kind}</span>
              <span style={{ flex:1, height:1, background:"linear-gradient(90deg, rgba(167,139,250,.28), transparent)" }}/>
              <span style={{ fontSize:10.5, color:"rgba(255,255,255,.35)" }}>{g.items.length}</span>
            </div>
          )}
          <div style={{ display:"grid", gridTemplateColumns:"repeat(auto-fill, minmax(130px, 1fr))", gap:10 }}>
            {g.items.map(r => {
              const on = r.enabled !== false;
              const sent = sentIds.has(r.id);
              return (
                <div key={r.id} style={{ borderRadius:12, overflow:"hidden", background:"rgba(255,255,255,.04)",
                                          border:"1px solid " + (sent ? "rgba(167,139,250,.55)" : "rgba(255,255,255,.09)") }}>
                  <div style={{ position:"relative" }}>
                    <img src={r.url} alt="" loading="lazy" decoding="async"
                         style={{ width:"100%", aspectRatio:"1", objectFit:"cover", display:"block", opacity: on ? 1 : .35, transition:"opacity .15s ease" }}/>
                    {sent && (
                      <span style={{ position:"absolute", top:6, left:6, background:"rgba(124,92,224,.85)", color:"#fff", fontSize:9, fontWeight:800, letterSpacing:.6, padding:"2px 7px", borderRadius:999 }}>SENT</span>
                    )}
                    {!on && (
                      <span style={{ position:"absolute", top:6, left:6, background:"rgba(10,12,20,.8)", color:"rgba(255,255,255,.6)", fontSize:9, fontWeight:800, letterSpacing:.6, padding:"2px 7px", borderRadius:999 }}>OFF</span>
                    )}
                    <button onClick={() => deleteRef(r)} aria-label="Delete reference" title="Delete reference"
                            style={{ position:"absolute", top:5, right:5, width:20, height:20, borderRadius:"50%", background:"rgba(10,12,20,.85)", color:"rgba(255,140,140,.9)", border:"1px solid rgba(255,255,255,.2)", fontSize:12, lineHeight:1, cursor:"pointer", display:"flex", alignItems:"center", justifyContent:"center", padding:0 }}>×</button>
                  </div>
                  <div style={{ display:"flex", alignItems:"center", gap:6, padding:"7px 8px 4px" }}>
                    <button onClick={() => toggleRef(r)}
                            style={{ flex:1, background: on ? "rgba(74,202,122,.14)" : "rgba(255,255,255,.05)", color: on ? "#5FD894" : "rgba(255,255,255,.5)",
                                     border:"1px solid " + (on ? "rgba(74,202,122,.4)" : "rgba(255,255,255,.13)"), borderRadius:8, padding:"5px 0", fontSize:10.5, fontWeight:800, cursor:"pointer" }}>
                      {on ? "✓ Enabled" : "Off"}
                    </button>
                    {sel === "clothing" && (
                      <select value={r.kind || "other"} onChange={e => setRefKind(r, e.target.value)} title="Garment-type label (organisation only)"
                              style={{ background:"rgba(255,255,255,.06)", border:"1px solid rgba(255,255,255,.14)", borderRadius:8, color:"rgba(255,255,255,.75)", padding:"4px 5px", fontSize:10.5, maxWidth:86 }}>
                        {STYLE_KIT_KINDS.map(k => <option key={k} value={k}>{k}</option>)}
                      </select>
                    )}
                  </div>
                  <div style={{ padding:"0 8px 7px" }}>
                    <select value="" onChange={e => moveRef(r, e.target.value)} title="Move this photo to another kit"
                            style={{ width:"100%", background:"rgba(255,255,255,.04)", border:"1px solid rgba(255,255,255,.1)", borderRadius:8, color:"rgba(255,255,255,.55)", padding:"3px 5px", fontSize:10.5 }}>
                      <option value="">Move to kit…</option>
                      {kitOptions.filter(o => o.key !== sel).map(o => <option key={o.key} value={o.key}>{o.label}</option>)}
                    </select>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      ))}
      {refsArr.length === 0 && (
        <div className="sky-small" style={{ textAlign:"center", color:"#555", padding:"2rem 1rem", fontSize:"0.9rem" }}>
          No {selDef.label} references yet — add the photos that define the Marathon look for this kit.
        </div>
      )}

      {/* Products assigned to this kit (one tap) */}
      <div className="sky-small" style={{ display:"flex", alignItems:"center", gap:8, margin:"18px 0 8px" }}>
        <span style={{ fontSize:13.5, fontWeight:800, color:"#fff" }}>Products assigned to {selDef.label}</span>
        <span style={{ fontSize:11, color:"rgba(255,255,255,.4)" }}>{assignedHere.length} by hand · the rest come from their category</span>
      </div>
      {assignedHere.length > 0 && (
        <div style={{ display:"flex", gap:6, flexWrap:"wrap", marginBottom:8 }}>
          {assignedHere.map(p => (
            <span key={p.id} style={{ ...chip(true, "#A78BFA"), cursor:"default", padding:"4px 6px 4px 11px", fontSize:11, display:"inline-flex", alignItems:"center", gap:6 }}>
              {p.name || p.id}
              <button onClick={() => assignProduct(p.id, null)} aria-label="Unassign" style={{ background:"transparent", border:"none", color:"rgba(255,160,160,.9)", cursor:"pointer", fontSize:13, padding:"0 4px" }}>×</button>
            </span>
          ))}
        </div>
      )}
      <input value={prodQ} onChange={e => setProdQ(e.target.value)} placeholder={`Find a product to put in ${selDef.label}…`}
             style={{ width:"100%", boxSizing:"border-box", background:"rgba(255,255,255,.05)", border:"1px solid rgba(255,255,255,.13)", borderRadius:10, color:"#fff", padding:"9px 12px", fontSize:16 }}/>
      {prodHits.map(p => {
        const here = productRoutes[p.id] === sel;
        const now = skCoveringKit(p, p.id, kit);
        return (
          <div key={p.id} style={{ display:"flex", alignItems:"center", gap:8, padding:"6px 2px", borderBottom:"1px solid rgba(255,255,255,.05)" }}>
            {p.photoUrl ? <PrimaryPhoto product={p} alt="" style={{ width:34, height:34, borderRadius:7, objectFit:"cover" }}/> : <span style={{ width:34 }}/>}
            <span style={{ flex:1, fontSize:12, color:"rgba(255,255,255,.8)" }}>{p.name || p.id} <span style={{ color:"rgba(255,255,255,.35)" }}>· now {defs[now]?.label || now}</span></span>
            <button onClick={() => assignProduct(p.id, here ? null : sel)} style={{ ...chip(here, "#A78BFA"), padding:"5px 12px", fontSize:11 }}>
              {here ? "✓ In this kit" : `Put in ${selDef.label}`}
            </button>
          </div>
        );
      })}

      {/* Locked prompt editor */}
      <div style={{ display:"flex", alignItems:"center", gap:8, margin:"18px 0 8px" }}>
        <span style={{ fontSize:13.5, fontWeight:800, color:"#fff" }}>Locked prompt · {selDef.label}</span>
        <span style={{ background: isCustomPrompt ? "rgba(167,139,250,.16)" : "rgba(255,255,255,.06)", border:"1px solid " + (isCustomPrompt ? "rgba(167,139,250,.45)" : "rgba(255,255,255,.13)"),
                       color: isCustomPrompt ? "#C4B5FD" : "rgba(255,255,255,.5)", fontSize:10.5, fontWeight:700, padding:"2px 9px", borderRadius:999 }}>
          {isCustomPrompt ? "custom" : "built-in default"}
        </span>
      </div>
      <textarea value={shownPrompt} onChange={e => setDraft(e.target.value)} rows={9} spellCheck={false}
                style={{ width:"100%", boxSizing:"border-box", background:"rgba(255,255,255,.05)", border:"1px solid " + (promptDirty ? "rgba(167,139,250,.55)" : "rgba(255,255,255,.13)"),
                         borderRadius:12, color:"rgba(255,255,255,.85)", padding:"12px 13px", fontSize:12, lineHeight:1.55, resize:"vertical", fontFamily:"inherit" }}/>
      <div style={{ display:"flex", gap:8, marginTop:8 }}>
        <button onClick={savePrompt} disabled={savingPrompt || !promptDirty}
                style={{ background: promptDirty ? "var(--sky-fill)" : "rgba(255,255,255,.06)", color: promptDirty ? "#fff" : "rgba(255,255,255,.4)",
                         border: promptDirty ? "none" : "1px solid rgba(255,255,255,.12)", borderRadius:9, padding:"9px 18px", fontSize:12.5, fontWeight:800, cursor: (savingPrompt || !promptDirty) ? "default" : "pointer" }}>
          {savingPrompt ? "Saving…" : "Save prompt"}
        </button>
        {(isCustomPrompt || draft !== null) && (
          <button onClick={resetPrompt} disabled={savingPrompt}
                  style={{ background:"transparent", border:"1px solid rgba(255,255,255,.14)", color:"rgba(255,255,255,.6)", borderRadius:9, padding:"9px 14px", fontSize:12, fontWeight:700, cursor:"pointer" }}>
            Reset to default
          </button>
        )}
      </div>
      <div className="sky-small" style={{ fontSize:10.5, color:"rgba(255,255,255,.35)", marginTop:8, lineHeight:1.5 }}>
        The prompt locks scene rules (product identity, layout, no reference-product leakage); the reference photos are
        the authority on the exact backdrop, angle, lighting and framing — never on the product. Product name + any
        regenerate fix-note are added automatically per product.
      </div>
    </div>
  );
}

const NAME_HIGH_CONFIDENCE = 0.85;
const confColor = (c) => (c >= NAME_HIGH_CONFIDENCE ? "#4ACA7A" : c >= 0.6 ? "#F59E0B" : "#FF6B6B");

function AdminReviewNamesTab({ products }) {
  const proposals = useNameProposals();
  const [edits, setEdits]   = useState({});     // id → edited name (overrides the suggestion)
  const [busyId, setBusyId] = useState(null);
  const [bulkBusy, setBulkBusy] = useState(false);
  const [runN, setRunN]     = useState(20);
  const [runBusy, setRunBusy] = useState(false);
  const [runMsg, setRunMsg] = useState(null);

  // Pending rows (undecided), highest-confidence first.
  const pending = useMemo(() => Object.entries(proposals || {})
    .filter(([, v]) => v && v.status !== "approved" && v.status !== "rejected")
    .map(([id, v]) => ({ id, ...v }))
    .sort((a, b) => (b.confidence || 0) - (a.confidence || 0)), [proposals]);
  const decidedCount = useMemo(() => Object.values(proposals || {}).filter(v => v && (v.status === "approved" || v.status === "rejected")).length, [proposals]);
  const highCount = pending.filter(r => (r.confidence || 0) >= NAME_HIGH_CONFIDENCE).length;

  const finalName = (row) => (edits[row.id] ?? row.suggested ?? "").trim();

  const approve = async (row) => {
    const name = finalName(row);
    if (!name) return false;
    setBusyId(row.id);
    try {
      // row.current is the outgoing name the proposal was raised against.
      await updateProductName(row.id, name, { id: row.id, name: row.current });
      await update(ref(database, `aiAssistant/nameProposals/${row.id}`), { status: "approved", appliedName: name, decidedAt: serverNowMs() });
      return true;
    } catch (e) { setRunMsg(`Approve failed for “${row.current || row.id}”: ${e?.message || e}`); return false; }
    finally { setBusyId(null); }
  };
  const reject = async (row) => {
    setBusyId(row.id);
    try { await update(ref(database, `aiAssistant/nameProposals/${row.id}`), { status: "rejected", decidedAt: serverNowMs() }); }
    catch (e) { setRunMsg(`Reject failed for “${row.current || row.id}”: ${e?.message || e}`); }
    finally { setBusyId(null); }
  };
  const approveAllHigh = async () => {
    setBulkBusy(true);
    let okN = 0, failN = 0;
    try { for (const r of pending.filter(r => (r.confidence || 0) >= NAME_HIGH_CONFIDENCE)) { (await approve(r)) ? okN++ : failN++; } }
    finally { setBulkBusy(false); setRunMsg(`Approved ${okN}${failN ? `, ${failN} failed (see above)` : ""}.`); }
  };
  const approveAll = async () => {
    if (!pending.length) return;
    if (!window.confirm(`Approve ALL ${pending.length} suggestions? This renames those products to the suggested names.`)) return;
    setBulkBusy(true);
    let okN = 0, failN = 0;
    try { for (const r of pending) { (await approve(r)) ? okN++ : failN++; } }
    finally { setBulkBusy(false); setRunMsg(`Approved ${okN}${failN ? `, ${failN} failed (see above)` : ""}.`); }
  };
  const runAI = async () => {
    setRunBusy(true); setRunMsg(`Running AI on the next ${runN} products…`);
    try {
      const res = await httpsCallable(functions, "cleanProductNames")({ limit: Number(runN) || 20 });
      const d = res?.data || {};
      setRunMsg(`Done — ${d.processed} suggested, ${d.failed} failed (≈ $${Number(d.totalCostUSD || 0).toFixed(4)}).`);
    } catch (e) {
      const m = String(e?.message || e);
      setRunMsg(`Couldn't run: ${m}${m.toLowerCase().includes("not-found") || m.toLowerCase().includes("internal") ? " — is cleanProductNames deployed?" : ""}`);
    } finally { setRunBusy(false); }
  };

  return (
    <div style={{ padding:"0 14px 30px" }}>
      <div style={{ display:"flex", alignItems:"center", gap:10, padding:"6px 0 12px" }}>
                <span style={{ background:"rgba(74,202,122,.15)", border:"1px solid rgba(74,202,122,.35)", color:"#4ACA7A", fontSize:12, fontWeight:700, padding:"3px 10px", borderRadius:12 }}>{pending.length} to review</span>
      </div>

      {/* Generate suggestions (calls the cleanProductNames function once deployed). */}
      <div className="ain-ctl" style={{ display:"flex", alignItems:"center", gap:8, flexWrap:"wrap", marginBottom:10 }}>
        <span style={{ fontSize:12, color:"rgba(255,255,255,.6)" }}>Run AI on next</span>
        <input type="number" min={1} max={500} value={runN} onChange={e => setRunN(e.target.value)}
               style={{ width:64, background:"rgba(255,255,255,.06)", border:"1px solid rgba(255,255,255,.15)", borderRadius:8, color:"#fff", padding:"7px 9px", fontSize:13 }}/>
        <button onClick={runAI} disabled={runBusy}
                style={{ background:"#4A7FFF", color:"#fff", border:"none", borderRadius:9, padding:"8px 14px", fontSize:12.5, fontWeight:700, cursor: runBusy ? "wait" : "pointer", opacity: runBusy ? .6 : 1 }}>
          {runBusy ? "Running…" : "Generate suggestions"}
        </button>
        {highCount > 0 && (
          <button className="id-chip id-chip--sm" onClick={approveAllHigh} disabled={bulkBusy}
                  style={{ cursor: bulkBusy ? "wait" : "pointer", opacity: bulkBusy ? .6 : 1 }}>
            {bulkBusy ? "Approving…" : `Approve ${highCount} sure (85%+)`}
          </button>
        )}
        {pending.length > 0 && (
          <button className="id-chip id-chip--sm" onClick={approveAll} disabled={bulkBusy}
                  style={{ cursor: bulkBusy ? "wait" : "pointer", opacity: bulkBusy ? .6 : 1 }}>
            {bulkBusy ? "Approving…" : `Approve all (${pending.length})`}
          </button>
        )}
      </div>
      {runMsg && <div style={{ fontSize:11.5, color:"rgba(255,255,255,.6)", marginBottom:10 }}>{runMsg}</div>}
      {decidedCount > 0 && <div style={{ fontSize:11, color:"rgba(255,255,255,.35)", marginBottom:10 }}>{decidedCount} already decided (hidden).</div>}

      {pending.length === 0 && (
        <div style={{ textAlign:"center", color:"#555", padding:"2.5rem 1rem", fontSize:"0.9rem" }}>
          No name suggestions to review. Use “Generate suggestions” to run the AI over products that don’t have a proposal yet.
        </div>
      )}

      <NearRows items={pending} keyOf={(row) => row.id} estimate={180} render={(row) => {
          const busy = busyId === row.id;
          const pct = Math.round((row.confidence || 0) * 100);
          const changed = (row.suggested || "") !== (row.current || "");
          return (
            <div className="prow" style={{ marginBottom:10, display:"flex", gap:11, background:"rgba(8,11,20,.9)", border:"1px solid rgba(255,255,255,.08)", borderRadius:14, padding:11 }}>
              <ProductPhoto productId={row.id} url={row.photoUrl} size={64} radius={10}/>
              <div style={{ flex:1, minWidth:0 }}>
                <div style={{ display:"flex", alignItems:"center", gap:8, marginBottom:6 }}>
                  <span style={{ fontSize:10, fontWeight:800, color: confColor(row.confidence || 0), background:"rgba(255,255,255,.05)", border:`1px solid ${confColor(row.confidence || 0)}55`, borderRadius:10, padding:"2px 8px" }}>{pct}% sure</span>
                  {!changed && <span style={{ fontSize:10, color:"rgba(255,255,255,.35)" }}>no change suggested</span>}
                </div>
                <div style={{ fontSize:11, color:"rgba(255,255,255,.4)", textDecoration: changed ? "line-through" : "none", marginBottom:4 }}>{row.current || "(no name)"}</div>
                <textarea rows={2}
                  value={edits[row.id] ?? row.suggested ?? ""}
                  onChange={e => setEdits(s => ({ ...s, [row.id]: e.target.value.replace(/\n/g, " ") }))}
                  style={{ resize:"none", fontFamily:"inherit", lineHeight:1.3, width:"100%", boxSizing:"border-box", background:"rgba(255,255,255,.06)", border:"1px solid rgba(74,127,255,.35)", borderRadius:8, color:"#fff", padding:"8px 10px", fontSize:13.5, fontWeight:600, marginBottom:8 }}
                  aria-label="Suggested name (editable)"
                />
                <div style={{ display:"flex", gap:8 }}>
                  <button onClick={() => approve(row)} disabled={busy || !finalName(row)}
                          style={{ flex:1, background:"rgba(0,150,70,.22)", border:"1px solid rgba(0,180,80,.4)", color:"#4ACA7A", borderRadius:9, padding:"9px 0", fontSize:12.5, fontWeight:700, cursor: busy ? "wait" : "pointer", opacity: busy ? .6 : 1 }}>
                    {busy ? "…" : "Approve"}
                  </button>
                  <button onClick={() => reject(row)} disabled={busy}
                          style={{ flex:1, background:"rgba(150,30,30,.18)", border:"1px solid rgba(200,60,60,.35)", color:"#FF6B6B", borderRadius:9, padding:"9px 0", fontSize:12.5, fontWeight:700, cursor: busy ? "wait" : "pointer", opacity: busy ? .6 : 1 }}>
                    Reject
                  </button>
                </div>
              </div>
            </div>
          );
        }} />
    </div>
  );
}

// ─── AI STUDIO ────────────────────────────────────────────────────────────────
// Super-admin-only home for every AI tool: Photo Studio (Gemini/OpenAI),
// Name Cleanup (Claude), Reorder Planner (Claude) and the pickup-board voice
// engine (OpenAI/ElevenLabs TTS). Pure relocation + shell: the four tool
// components mount here UNCHANGED — zero behavior changes inside them.
// Laptop-first per the redesign reference: left sidebar (wordmark, icon+label
// nav, electric-blue active state), stat-card row, frosted cards on black;
// below 980px the sidebar gives way to a chip row (tablet).
// Access: the role tile renders only for isSuperAdmin AND the view mount
// re-checks isSuperAdmin (route guard) — plus every money callable is
// assertAdmin server-side, so a spoofed client still can't run anything.

// Tool nav icons take currentColor so active/inactive tinting is pure CSS.
const AI_TOOL_ICON = {
  // Spend — a banknote. Distinct from every other tool icon here (the repo has a
  // guard that home tiles keep distinct icons; the same courtesy applies inside
  // the studio, where four look-alike glyphs would make the rail unreadable).
  spend: (
    <svg viewBox="0 0 24 24" width="17" height="17" stroke="currentColor" fill="none" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
      <rect x="2" y="6" width="20" height="12" rx="2"/><circle cx="12" cy="12" r="2.5"/><path d="M6 12h.01M18 12h.01"/>
    </svg>
  ),
  photos: (
    <svg viewBox="0 0 24 24" width="17" height="17" stroke="currentColor" fill="none" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
      <path d="M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2z"/><circle cx="12" cy="13" r="4"/>
    </svg>
  ),
  names: (
    <svg viewBox="0 0 24 24" width="17" height="17" stroke="currentColor" fill="none" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
      <polyline points="4 7 4 4 20 4 20 7"/><line x1="9" y1="20" x2="15" y2="20"/><line x1="12" y1="4" x2="12" y2="20"/>
    </svg>
  ),
  reorder: (
    <svg viewBox="0 0 24 24" width="17" height="17" stroke="currentColor" fill="none" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
      <polyline points="23 4 23 10 17 10"/><polyline points="1 20 1 14 7 14"/><path d="M3.51 9a9 9 0 0 1 14.85-3.36L23 10"/><path d="M1 14l4.64 4.36A9 9 0 0 0 20.49 15"/>
    </svg>
  ),
  stylekit: (
    <svg viewBox="0 0 24 24" width="17" height="17" stroke="currentColor" fill="none" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
      <rect x="3" y="3" width="18" height="18" rx="2"/><line x1="3" y1="9" x2="21" y2="9"/><line x1="3" y1="15" x2="21" y2="15"/><line x1="9" y1="3" x2="9" y2="21"/><line x1="15" y1="3" x2="15" y2="21"/>
    </svg>
  ),
};
// `photoPerm: true` = a tool a `photo_generation` holder may also see. Exactly
// one tool carries it. Everything else is super-admin only, so granting photo
// generation opens the Photo Studio and nothing beside it — including Spend,
// which is the owner's own view of the bill and not a staff surface.
const AI_TOOLS = [
  { id: "photos",   label: "Photo Studio", desc: "White-bg + house-style shots", photoPerm: true },
  { id: "stylekit", label: "Style Kit",    desc: "House-style references" },
  { id: "names",    label: "Name Cleanup", desc: "Tidy product names" },
  { id: "reorder",  label: "Reorder",      desc: "Plan + slow movers" },
  { id: "spend",    label: "Spend",        desc: "What AI is costing, and who spent it" },
];

// Tolerant epoch-ms parse for status timestamps that may be ISO strings or ms.
const aiTsMs = (v) => (typeof v === "number" ? v : Date.parse(v) || 0);

function AiStatCard({ label, value, sub, tint, icon }) {
  return (
    <div className="ais-tile" style={{ background:"rgba(255,255,255,.03)", border:"1px solid rgba(255,255,255,.08)", borderRadius:16, padding:"14px 16px", minWidth:0 }}>
      <div className="ais-tile__h" style={{ display:"flex", alignItems:"center", justifyContent:"space-between", marginBottom:10 }}>
        <span style={{ fontSize:12, fontWeight:600, color:"rgba(255,255,255,.55)" }}>{label}</span>
        <span style={{ width:30, height:30, borderRadius:9, background:`${tint}22`, border:`1px solid ${tint}55`, color:tint, display:"flex", alignItems:"center", justifyContent:"center" }}>{icon}</span>
      </div>
      <div className="ais-tile__n" style={{ fontSize:24, fontWeight:800, letterSpacing:-.4, color:"#fff", overflow:"hidden", textOverflow:"ellipsis", whiteSpace:"nowrap" }}>{value}</div>
      {sub && <div style={{ fontSize:11.5, color:"rgba(255,255,255,.4)", marginTop:3 }}>{sub}</div>}
    </div>
  );
}

export function AiStudioView({ products, onExit }) {
  const { user, isSuperAdmin } = usePermissions();
  const [tool, setTool] = usePersistedTab("aistudio", "photos");
  // The tool list this viewer may use. A `photo_generation` holder gets the one
  // tool their permission buys; the super-admin gets all of them.
  const tools = useMemo(() => (isSuperAdmin ? AI_TOOLS : AI_TOOLS.filter((t) => t.photoPerm)), [isSuperAdmin]);
  // usePersistedTab restores whatever was last open — including, for an account
  // that used to be super-admin or that simply has a stale localStorage entry, a
  // tool this viewer is no longer allowed. Fall back to the first tool they DO
  // have rather than rendering a body the gate above already refused.
  const activeId = tools.some((t) => t.id === tool) ? tool : tools[0].id;
  const narrow = useIsNarrow(980);

  // Stat-row data — live, same sources the tools themselves use.
  const nameProposals  = useNameProposals();
  const photoProposals = usePhotoProposals();
  const pendingPhotos = useMemo(() => Object.values(photoProposals || {}).filter(v => v && v.status !== "approved" && v.status !== "rejected").length, [photoProposals]);
  const pendingNames  = useMemo(() => Object.values(nameProposals  || {}).filter(v => v && v.status !== "approved" && v.status !== "rejected").length, [nameProposals]);
  const [reorderStatus, setReorderStatus] = useState(null);
  useEffect(() => {
    const unsub = onValue(ref(database, "insights/reorderPlan/status"),
      snap => setReorderStatus(snap.val()),
      err  => console.warn("reorderPlan/status read error:", err.message));
    return () => unsub();
  }, []);
  const reorderValue = useMemo(() => {
    if (reorderStatus?.state === "running") return "Running…";
    const t = aiTsMs(reorderStatus?.finishedAt) || aiTsMs(reorderStatus?.startedAt);
    return t ? new Date(t).toLocaleDateString("en-ZA", { day:"numeric", month:"short" }) : "Never run";
  }, [reorderStatus]);

  // Same name → photo lookup InsightsView builds for InsightReorderTab.
  const productPhotoMap = useMemo(() => {
    const normKey = s => s.trim().replace(/\s+/g, ' ').toLowerCase().replace(/\s*-\s*/g, '-');
    const map = {}, byId = {};
    (products || []).forEach(p => {
      if (!p.name) return;
      const entry = { id: p.id, photoUrl: p.photoUrl || null, photo: p.photo || "", photoUpdatedAt: p.photoUpdatedAt, thumbAt: p.thumbAt };
      map[p.name] = entry;
      map[normKey(p.name)] = entry;
      if (p.id) byId[p.id] = entry;
    });
    map[PHOTO_MAP_BY_ID] = byId;
    return map;
  }, [products]);

  const badgeOf = (id) => id === "photos" ? pendingPhotos : id === "names" ? pendingNames : 0;

  const navItem = (t) => {
    const on = activeId === t.id;
    const badge = badgeOf(t.id);
    return (
      <button key={t.id} onClick={() => setTool(t.id)}
              style={{ display:"flex", alignItems:"center", gap:11, width:"100%", textAlign:"left", boxSizing:"border-box",
                       background: on ? "var(--sky-fill)" : "transparent",
                       border:"1px solid " + (on ? "rgba(74,127,255,.45)" : "transparent"),
                       color: on ? "#9DBCFF" : "rgba(255,255,255,.6)",
                       borderRadius:11, padding:"11px 13px", fontSize:13.5, fontWeight:600, cursor:"pointer",
                       transition:"background .15s ease, color .15s ease, border-color .15s ease" }}>
        {AI_TOOL_ICON[t.id]}
        <span style={{ flex:1 }}>{t.label}</span>
        {badge > 0 && <span style={{ background:"rgba(74,127,255,.25)", color:"#9DBCFF", fontSize:11, fontWeight:800, borderRadius:999, padding:"1px 8px" }}>{badge}</span>}
      </button>
    );
  };

  const switchViewBtn = (
    <button className="one-back" onClick={onExit}
            style={{ display:"flex", alignItems:"center", gap:8, background:"rgba(255,255,255,.05)", border:"1px solid rgba(255,255,255,.12)",
                     color:"rgba(255,255,255,.7)", borderRadius:10, padding:"9px 14px", fontSize:12.5, fontWeight:600, cursor:"pointer", whiteSpace:"nowrap" }}>
      ⇄ Switch View
    </button>
  );

  const sidebar = (
    <aside style={{ width:224, flexShrink:0, position:"sticky", top:"env(safe-area-inset-top, 0px)", height:"100vh", boxSizing:"border-box",
                    display:"flex", flexDirection:"column", gap:4, padding:"24px 14px 18px",
                    background:"rgba(255,255,255,.015)", borderRight:"1px solid rgba(255,255,255,.07)" }}>
      <div data-legacy-header="" style={{ padding:"0 10px 20px" }}>
        <div style={{ fontSize:22, fontWeight:800, fontStyle:"italic", letterSpacing:-.6, color:"#fff" }}>marathon</div>
        <div style={{ fontSize:10.5, fontWeight:700, letterSpacing:5, color:"#4A7FFF", marginTop:1 }}>CLUB</div>
      </div>
      {tools.map(navItem)}
      <div style={{ flex:1 }}/>
      {switchViewBtn}
      <div style={{ display:"flex", alignItems:"center", gap:10, marginTop:10, padding:"10px 12px", background:"rgba(255,255,255,.04)", border:"1px solid rgba(255,255,255,.08)", borderRadius:12 }}>
        <span style={{ width:30, height:30, borderRadius:"50%", flexShrink:0, background:"rgba(74,127,255,.2)", border:"1px solid rgba(74,127,255,.5)", color:"#9DBCFF", fontSize:13, fontWeight:800, display:"flex", alignItems:"center", justifyContent:"center" }}>
          {(user?.email || "?")[0].toUpperCase()}
        </span>
        <span style={{ minWidth:0 }}>
          <span style={{ display:"block", fontSize:12, fontWeight:700, color:"#fff", overflow:"hidden", textOverflow:"ellipsis", whiteSpace:"nowrap" }}>{(user?.email || "").split("@")[0]}</span>
          <span style={{ display:"block", fontSize:10.5, color:"rgba(255,255,255,.4)" }}>{isSuperAdmin ? "Super admin" : "Photo generation"}</span>
        </span>
      </div>
    </aside>
  );

  const chips = (
    <div style={{ marginTop:14 }}>
      <ChipTabs sections label="AI tools" max={2} value={activeId} onChange={setTool} items={tools.map((t) => ({ id:t.id, label:t.label, count: badgeOf(t.id) > 0 ? badgeOf(t.id) : undefined }))} />
    </div>
  );

  const activeTool = tools.find(t => t.id === activeId) || tools[0];
  // Dispatch on activeId, never on the raw persisted `tool`: the fallback above
  // is what keeps a stale tab from mounting a super-admin tool for someone who
  // only holds photo_generation.
  const toolBody =
    activeId === "names"    ? <AdminReviewNamesTab products={products} /> :
    activeId === "reorder"  ? <InsightReorderTab productPhotoMap={productPhotoMap} /> :
    activeId === "stylekit" ? <StyleKitPanel products={products} /> :
    activeId === "spend"    ? <AiSpendTab /> :
                              <AdminReviewPhotosTab products={products} />;

  return (
    <div style={{ minHeight:"100vh", background:"#000", color:"#fff", fontFamily:FONT, display:"flex" }}>
      {!narrow && sidebar}
      <div style={{ flex:1, minWidth:0 }}>
        <div style={{ maxWidth:1160, margin:"0 auto", padding: narrow ? "4px var(--id-edge) 50px" : "30px 30px 60px", boxSizing:"border-box" }}>
          <div style={{ display:"flex", alignItems:"center", justifyContent:"space-between", gap:12 }}>
            <div>
              <div className="b2-dup" style={{ display:"flex", alignItems:"center", gap:10 }}>
                <span style={{ color:"#4A7FFF" }}>{RoleIcons.ai_studio}</span>
                <span style={{ fontSize:25, fontWeight:800, letterSpacing:-.5 }}>AI Studio</span>
              </div>
              <div style={{ fontSize:13, color:"rgba(255,255,255,.5)", marginTop:4 }}>{isSuperAdmin ? "Every AI tool in one place — super admin only." : "Regenerate product photos. Every image is logged with its cost."}</div>
            </div>
            {narrow && switchViewBtn}
          </div>

          <div className="ais-tiles" style={{ display:"grid", gridTemplateColumns:"repeat(auto-fit, minmax(175px, 1fr))", gap:12, marginTop:20 }}>
            <AiStatCard label="Photos to review" value={pendingPhotos} sub="awaiting approve / reject" tint="#4A7FFF" icon={AI_TOOL_ICON.photos}/>
            <AiStatCard label="Names to review"  value={pendingNames}  sub="awaiting approve / reject" tint="#4A7FFF" icon={AI_TOOL_ICON.names}/>
            <AiStatCard label="Reorder plan"     value={reorderValue}  sub={reorderStatus?.state === "running" ? "analysis in progress" : "last analysis run"} tint="#4ACA7A" icon={AI_TOOL_ICON.reorder}/>
          </div>

          {narrow && chips}

          <section className="ais-tool" style={{ background:"rgba(255,255,255,.03)", border:"1px solid rgba(255,255,255,.08)", borderRadius:18, marginTop:18, overflow:"hidden" }}>
            <div className="ais-tool__h" style={{ display:"flex", alignItems:"center", gap:9, padding:"14px 16px 0" }}>
              <span style={{ color:"#4A7FFF" }}>{AI_TOOL_ICON[activeTool.id]}</span>
              <span style={{ fontSize:14.5, fontWeight:800 }}>{activeTool.label}</span>
              <span style={{ fontSize:11.5, color:"rgba(255,255,255,.35)" }}>· {activeTool.desc}</span>
            </div>
            <div style={{ padding:"6px 2px 14px" }}>
              {toolBody}
            </div>
          </section>
        </div>
      </div>
    </div>
  );
}
export default AiStudioView;
