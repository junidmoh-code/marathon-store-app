// BroadcastGroupsView and everything only it uses, fetched when it is opened (utils/lazyScreen.jsx). Moved out of App.jsx by scripts/split/split-app.mjs.
import { SheetBack } from "../components/sky/innerBack.js";
import { useState, useEffect, useRef, useMemo } from "react";
import { ref, onValue, push } from "firebase/database";
import { httpsCallable } from "../utils/callable.js";
import { database, functionsUS } from "../firebase";
import { serverNowMs, serverNowIso } from "../utils/serverTime";
import { uploadBroadcastMedia } from "../broadcastStorage";
import { BLUE_L, bBlue } from "./shared.jsx";
import { FONT, BG, CARD, BLUE, BORDER, RADIUS, GLOW, useAuthReady, tsMs } from "./base.jsx";

const BORDER_BRIGHT = "1px solid rgba(60,110,255,.6)";

// Phase 3 (Group Broadcast). Distinct from useBroadcastHistory above, which
// tracks per-customer template sends. This one reads /broadcastHistory and
// powers the Recent Broadcasts list in BroadcastGroupsView. Returns up to 10
// most recent records sorted by timestamp desc.
function useGroupBroadcastHistory() {
  const authReady = useAuthReady();
  const [items, setItems] = useState([]);
  useEffect(() => {
    if (!authReady) return;
    const unsub = onValue(ref(database, "broadcastHistory"), snap => {
      const data = snap.val();
      if (!data) { setItems([]); return; }
      setItems(Object.entries(data)
        .map(([id, v]) => ({ id, ...(v || {}) }))
        .sort((a, b) => tsMs(b.timestamp) - tsMs(a.timestamp))
        .slice(0, 10));
    });
    return () => unsub();
  }, [authReady]);
  return items;
}

// ─────────────────────────────────────────────────────────────────────────────
// Group Broadcast (Phase 3)
// ─────────────────────────────────────────────────────────────────────────────
// Admin-only screen for sending caption + media broadcasts to selected
// WhatsApp groups via the broadcast service VM. Access is gated in
// RoleSelector (the card only renders when isAdmin === true) and in the
// App view cascade (BROADCAST_GROUPS branch checks isAdmin).
//
// Flow:
//   1. Fetch groups on mount via getBroadcastGroups Cloud Function (us-central1).
//   2. Multi-select groups, write caption, optionally attach up to 5 media
//      (uploaded in parallel via uploadBroadcastMedia → Firebase Storage).
//   3. Send button opens a confirmation modal showing recipient count.
//   4. On confirm, calls sendBroadcast Cloud Function → on success, pushes
//      history record to /broadcastHistory and resets the form.
//   5. Recent Broadcasts section reads /broadcastHistory (top 10).

const MAX_PHOTOS = 50;
const MAX_VIDEOS = 50;

export function BroadcastGroupsView({ authUser, onExit }) {
  const [groups,      setGroups]      = useState(null);     // null = loading
  const [loadError,   setLoadError]   = useState(null);
  const [selectedIds, setSelectedIds] = useState(() => new Set());
  const [caption,     setCaption]     = useState("");
  const [media,       setMedia]       = useState([]);
  const [showConfirm, setShowConfirm] = useState(false);
  const [sending,     setSending]     = useState(false);
  const [sendError,   setSendError]   = useState(null);
  const [sendSuccess, setSendSuccess] = useState(null);
  const fileInputRef = useRef(null);
  const history      = useGroupBroadcastHistory();

  async function fetchGroups() {
    setGroups(null);
    setLoadError(null);
    try {
      const callable = httpsCallable(functionsUS, "getBroadcastGroups");
      const result   = await callable({});
      const list     = result.data?.groups || [];
      list.sort((a, b) => {
        if (a.isAdmin !== b.isAdmin) return a.isAdmin ? -1 : 1;
        return String(a.name || "").localeCompare(String(b.name || ""));
      });
      setGroups(list);
    } catch (err) {
      console.error("getBroadcastGroups failed:", err);
      setLoadError(err.message || "Failed to load groups.");
      setGroups([]);
    }
  }
  useEffect(() => { fetchGroups(); }, []);

  const selectedGroups = useMemo(
    () => (groups || []).filter(g => selectedIds.has(g.id)),
    [groups, selectedIds]
  );
  const totalRecipients = useMemo(
    () => selectedGroups.reduce((sum, g) => sum + (g.participantCount || 0), 0),
    [selectedGroups]
  );

  const photoCount = media.filter(m => m.kind === "image").length;
  const videoCount = media.filter(m => m.kind === "video").length;

  const hasGroups       = selectedIds.size > 0;
  const hasCaption      = caption.trim().length > 0;
  const hasDoneMedia    = media.some(m => m.status === "done");
  const anyMediaPending = media.some(m => m.status === "uploading");
  const canSend         = hasGroups && (hasCaption || hasDoneMedia) && !anyMediaPending && !sending;

  function toggleGroup(id) {
    setSelectedIds(prev => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id); else next.add(id);
      return next;
    });
  }

  function handleAddMedia(e) {
    const files = Array.from(e.target.files || []);
    if (e.target) e.target.value = "";
    let photosRoom = MAX_PHOTOS - photoCount;
    let videosRoom = MAX_VIDEOS - videoCount;
    const items = [];
    for (const file of files) {
      const kind = file.type.startsWith("video") ? "video" : "image";
      if (kind === "image" && photosRoom > 0) {
        items.push({ id: crypto.randomUUID(), file, previewUrl: URL.createObjectURL(file), kind, name: file.name, status: "uploading" });
        photosRoom--;
      } else if (kind === "video" && videosRoom > 0) {
        items.push({ id: crypto.randomUUID(), file, previewUrl: URL.createObjectURL(file), kind, name: file.name, status: "uploading" });
        videosRoom--;
      }
      // Files past their per-type limit are silently dropped — counts are visible in the UI so the user can see why.
    }
    if (items.length === 0) return;
    setMedia(prev => [...prev, ...items]);
    items.forEach(item => {
      uploadBroadcastMedia(item.file)
        .then(({ url, path }) => {
          setMedia(prev => prev.map(m => m.id === item.id ? { ...m, status:"done", url, path } : m));
        })
        .catch(err => {
          console.error("Broadcast media upload failed:", item.file?.name, "| type:", item.file?.type || "(empty)", "| size:", item.file?.size, "| err:", err);
          setMedia(prev => prev.map(m => m.id === item.id ? { ...m, status:"error", error: err.message || String(err) } : m));
        });
    });
  }

  function removeMedia(id) {
    setMedia(prev => {
      const item = prev.find(m => m.id === id);
      if (item?.previewUrl) URL.revokeObjectURL(item.previewUrl);
      return prev.filter(m => m.id !== id);
    });
  }

  async function handleConfirmSend() {
    setSending(true);
    setSendError(null);
    setSendSuccess(null);
    const t0 = performance.now();
    try {
      const mediaUrls = media.filter(m => m.status === "done").map(m => m.url);
      const groupIds  = [...selectedIds];
      const callable  = httpsCallable(functionsUS, "sendBroadcast");
      const result    = await callable({ groupIds, caption: caption.trim(), mediaUrls });
      const durationMs  = Math.round(performance.now() - t0);
      const broadcastId = result.data?.broadcastId ?? null;

      push(ref(database, "broadcastHistory"), {
        timestamp:       serverNowIso(),
        userEmail:       authUser?.email || null,
        groupCount:      groupIds.length,
        totalRecipients,
        captionPreview:  caption.trim().slice(0, 80),
        mediaCount:      mediaUrls.length,
        status:          "ok",
        broadcastId,
        durationMs,
      }).catch(err => console.warn("Failed to save broadcast history:", err));

      setSendSuccess({ broadcastId, durationMs });
      media.forEach(m => m.previewUrl && URL.revokeObjectURL(m.previewUrl));
      setSelectedIds(new Set());
      setCaption("");
      setMedia([]);
    } catch (err) {
      console.error("sendBroadcast failed:", err);
      setSendError(err.message || "Send failed.");
    } finally {
      setSending(false);
    }
  }

  function closeModal() {
    if (sending) return;
    setShowConfirm(false);
    setSendError(null);
    setSendSuccess(null);
  }

  return (
    <div style={{ minHeight:"100vh", background:BG, color:"#fff", fontFamily:FONT, paddingBottom:"3rem" }}>
      <BroadcastTopBar onExit={onExit} onRefresh={fetchGroups} refreshing={groups === null} />

      <div style={{ maxWidth:430, margin:"0 auto", padding:"1rem", display:"flex", flexDirection:"column", gap:"1rem" }}>

        <BroadcastSection title="Groups" trailing={hasGroups ? `${selectedIds.size} selected` : null}>
          {groups === null && !loadError && <div style={{ color:"#555", fontSize:"0.85rem", padding:"0.5rem 0" }}>Loading groups…</div>}
          {loadError && <BroadcastErrorBlock onRetry={fetchGroups}>{loadError}</BroadcastErrorBlock>}
          {groups && groups.length === 0 && !loadError && (
            <div style={{ color:"#666", fontSize:"0.85rem", padding:"0.5rem 0" }}>No groups returned by the broadcast service.</div>
          )}
          {groups && groups.map(g => (
            <BroadcastGroupRow key={g.id} group={g} selected={selectedIds.has(g.id)} onToggle={() => toggleGroup(g.id)} />
          ))}
        </BroadcastSection>

        <BroadcastSection title="Caption" trailing={`${caption.length}/1024`}>
          <textarea
            value={caption}
            onChange={e => setCaption(e.target.value.slice(0, 1024))}
            placeholder="Write your broadcast message…"
            rows={4}
            style={{ width:"100%", background:"transparent", color:"#fff", border:"1px solid var(--id-line)", outline:"none", padding:"0.25rem 0", fontSize:"0.95rem", fontFamily:FONT, resize:"vertical" }}
          />
        </BroadcastSection>

        <BroadcastSection
          title="Media"
          trailing={(photoCount < MAX_PHOTOS || videoCount < MAX_VIDEOS) ? (
            <button onClick={() => fileInputRef.current?.click()} style={{ ...bBlue, padding:"0.35rem 0.75rem" }}>+ Add</button>
          ) : null}
        >
          <input ref={fileInputRef} type="file" multiple accept="image/jpeg,image/png,image/webp,video/mp4,video/quicktime,video/3gpp,video/webm,.jpg,.jpeg,.png,.webp,.mp4,.mov,.3gp,.webm" onChange={handleAddMedia} style={{ display:"none" }} />
          <div style={{ fontSize:"0.75rem", color:"#9CA3AF", marginBottom: media.length > 0 ? "0.55rem" : "0.4rem" }}>
            Photos: <span style={{ color: photoCount >= MAX_PHOTOS ? "#F87171" : "#fff", fontWeight:600 }}>{photoCount}/{MAX_PHOTOS}</span>
            <span style={{ color:"#444", padding:"0 8px" }}>·</span>
            Videos: <span style={{ color: videoCount >= MAX_VIDEOS ? "#F87171" : "#fff", fontWeight:600 }}>{videoCount}/{MAX_VIDEOS}</span>
          </div>
          {media.length === 0 && (
            <div style={{ color:"#666", fontSize:"0.85rem" }}>Optional. Up to {MAX_PHOTOS} photos (JPG/PNG/WEBP, 16 MB each) and {MAX_VIDEOS} videos (MP4/MOV, 200 MB each).</div>
          )}
          {media.length > 0 && (
            <div style={{ display:"flex", flexWrap:"wrap", gap:"0.5rem" }}>
              {media.map(m => <BroadcastMediaThumb key={m.id} item={m} onRemove={() => removeMedia(m.id)} />)}
            </div>
          )}
        </BroadcastSection>

        {(hasGroups || hasCaption || hasDoneMedia) && (
          <BroadcastSection>
            <div style={{ color:"#9CA3AF", fontSize:"0.85rem", marginBottom:"0.75rem", lineHeight:1.4 }}>
              {hasGroups
                ? <>Sending to <span style={{ color:BLUE_L, fontWeight:600 }}>{selectedIds.size}</span> group{selectedIds.size === 1 ? "" : "s"} · ~<span style={{ color:BLUE_L, fontWeight:600 }}>{totalRecipients.toLocaleString()}</span> recipient{totalRecipients === 1 ? "" : "s"}</>
                : "Select at least one group to send."}
            </div>
            <button
              onClick={() => setShowConfirm(true)}
              disabled={!canSend}
              style={{
                width:"100%", padding:"0.9rem",
                background: canSend ? BLUE : "rgba(60,110,255,.15)",
                color: canSend ? "#fff" : "rgba(255,255,255,.4)",
                border:"none", borderRadius:RADIUS, fontSize:"1rem", fontWeight:600,
                cursor: canSend ? "pointer" : "default",
              }}>
              {anyMediaPending ? "Uploading media…" : "Send Broadcast"}
            </button>
          </BroadcastSection>
        )}

        <BroadcastSection title="Recent Broadcasts">
          {history.length === 0 && <div style={{ color:"#666", fontSize:"0.85rem" }}>No broadcasts yet.</div>}
          {history.map(item => <BroadcastHistoryRow key={item.id} item={item} />)}
        </BroadcastSection>
      </div>

      {showConfirm && (
        <BroadcastConfirmModal
          selectedGroups={selectedGroups}
          totalRecipients={totalRecipients}
          caption={caption.trim()}
          donePhotoCount={media.filter(m => m.status === "done" && m.kind === "image").length}
          doneVideoCount={media.filter(m => m.status === "done" && m.kind === "video").length}
          sending={sending}
          sendError={sendError}
          sendSuccess={sendSuccess}
          onCancel={closeModal}
          onConfirm={handleConfirmSend}
        />
      )}
    </div>
  );
}
export default BroadcastGroupsView;

function BroadcastTopBar({ onExit, onRefresh, refreshing }) {
  return (
    <div style={{ position:"relative", zIndex:10, background:"transparent", padding:"0 18px 10px", display:"flex", alignItems:"center", justifyContent:"space-between" }}>
      <button className="b2-dup" onClick={onExit} style={{ background:"transparent", border:"none", color:BLUE, cursor:"pointer", fontSize:"0.9rem", fontWeight:600, padding:"4px 8px", display:"flex", alignItems:"center", gap:6 }}>
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><polyline points="15 18 9 12 15 6"/></svg>
        Exit
      </button>
      <div className="b2-dup" style={{ fontSize:"0.95rem", fontWeight:600, color:"#fff" }}>Group Broadcast</div>
      <button className="id-chip" aria-label="Refresh groups" onClick={onRefresh} disabled={refreshing} style={{ cursor: refreshing ? "default" : "pointer", opacity: refreshing ? 0.4 : 1 }}>
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" style={{ animation: refreshing ? "bcastSpin 1s linear infinite" : "none" }}>
          <polyline points="23 4 23 10 17 10"/><polyline points="1 20 1 14 7 14"/><path d="M3.51 9a9 9 0 0114.85-3.36L23 10M1 14l4.64 4.36A9 9 0 0020.49 15"/>
        </svg>
        Refresh groups
      </button>
    </div>
  );
}

function BroadcastSection({ title, trailing, children }) {
  return (
    <div style={{ background:CARD, border:BORDER, borderRadius:RADIUS, padding:"0.9rem", boxShadow:GLOW }}>
      {title && (
        <div style={{ display:"flex", alignItems:"center", justifyContent:"space-between", marginBottom:"0.6rem", gap:8 }}>
          <div style={{ fontSize:"0.7rem", fontWeight:800, color:BLUE, letterSpacing:"2px", textTransform:"uppercase" }}>{title}</div>
          {trailing != null && <div style={{ fontSize:"0.75rem", color:"#666" }}>{trailing}</div>}
        </div>
      )}
      {children}
    </div>
  );
}

function BroadcastErrorBlock({ children, onRetry }) {
  return (
    <div style={{ background:"rgba(248,113,113,.08)", border:"1px solid rgba(248,113,113,.3)", borderRadius:10, padding:"0.7rem", color:"#F87171", fontSize:"0.85rem", display:"flex", alignItems:"center", justifyContent:"space-between", gap:10 }}>
      <div>{children}</div>
      {onRetry && (
        <button onClick={onRetry} style={{ background:"transparent", border:"1px solid rgba(248,113,113,.3)", color:"#F87171", borderRadius:10, padding:"0.35rem 0.75rem", fontWeight:600, fontSize:"0.8rem", cursor:"pointer" }}>Retry</button>
      )}
    </div>
  );
}

function BroadcastGroupRow({ group, selected, onToggle }) {
  return (
    <div onClick={onToggle} style={{ display:"flex", alignItems:"center", gap:10, padding:"0.6rem 0", borderBottom:"1px solid rgba(255,255,255,.04)", cursor:"pointer" }}>
      <div style={{ width:22, height:22, borderRadius:6, background: selected ? BLUE : "transparent", border: selected ? `1px solid ${BLUE}` : "1px solid rgba(255,255,255,.18)", display:"flex", alignItems:"center", justifyContent:"center", flexShrink:0 }}>
        {selected && <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#fff" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round"><polyline points="20 6 9 17 4 12"/></svg>}
      </div>
      <div style={{ flex:1, minWidth:0 }}>
        <div style={{ fontSize:"0.9rem", color:"#fff", whiteSpace:"nowrap", overflow:"hidden", textOverflow:"ellipsis" }}>{group.name || group.id}</div>
        <div style={{ fontSize:"0.75rem", color:"#666", display:"flex", alignItems:"center", gap:6, marginTop:2 }}>
          <span>{(group.participantCount || 0).toLocaleString()} {group.participantCount === 1 ? "person" : "people"}</span>
          {group.isAdmin && <span style={{ background:"rgba(60,110,255,.15)", color:BLUE_L, padding:"1px 7px", borderRadius:999, fontSize:"0.7rem", fontWeight:600 }}>admin</span>}
        </div>
      </div>
    </div>
  );
}

function BroadcastMediaThumb({ item, onRemove }) {
  return (
    <div style={{ position:"relative", width:72, height:72, borderRadius:10, overflow:"hidden", background:"rgba(255,255,255,.05)", border:BORDER, flexShrink:0 }}>
      {item.kind === "image"
        ? <img src={item.previewUrl} alt="" style={{ width:"100%", height:"100%", objectFit:"cover" }} />
        : <div style={{ width:"100%", height:"100%", display:"flex", alignItems:"center", justifyContent:"center" }}>
            <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke={BLUE} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><polygon points="23 7 16 12 23 17 23 7"/><rect x="1" y="5" width="15" height="14" rx="2"/></svg>
          </div>}
      {item.status === "uploading" && (
        <div style={{ position:"absolute", inset:0, background:"rgba(0,0,0,.55)", display:"flex", alignItems:"center", justifyContent:"center", color:BLUE_L, fontSize:"0.7rem", fontWeight:600 }}>Uploading…</div>
      )}
      {item.status === "error" && (
        <div
          onClick={() => item.error && alert(item.error)}
          title={item.error || ""}
          style={{ position:"absolute", inset:0, background:"rgba(150,20,20,.7)", display:"flex", flexDirection:"column", alignItems:"center", justifyContent:"center", color:"#fff", textAlign:"center", padding:4, cursor: item.error ? "pointer" : "default" }}>
          <div style={{ fontSize:"0.7rem", fontWeight:600 }}>Failed</div>
          {item.error && (
            <div style={{ fontSize:"0.55rem", marginTop:2, opacity:0.9, lineHeight:1.15, display:"-webkit-box", WebkitLineClamp:2, WebkitBoxOrient:"vertical", overflow:"hidden", padding:"0 2px" }}>
              {item.error}
            </div>
          )}
        </div>
      )}
      <button onClick={onRemove} style={{ position:"absolute", top:3, right:3, width:20, height:20, borderRadius:999, background:"rgba(0,0,0,.7)", border:"none", color:"#fff", cursor:"pointer", display:"flex", alignItems:"center", justifyContent:"center", padding:0 }}>
        <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>
      </button>
    </div>
  );
}

function BroadcastHistoryRow({ item }) {
  const when = item.timestamp ? new Date(item.timestamp) : null;
  const rel  = when ? bcastRelTime(when) : "";
  const errored = item.status && item.status !== "ok";
  return (
    <div style={{ padding:"0.6rem 0", borderBottom:"1px solid rgba(255,255,255,.04)" }}>
      <div style={{ display:"flex", alignItems:"center", justifyContent:"space-between", gap:8 }}>
        <div style={{ fontSize:"0.8rem", color:"#888" }}>{rel}</div>
        {errored && <span style={{ color:"#F87171", fontSize:"0.7rem", fontWeight:600 }}>FAILED</span>}
      </div>
      <div style={{ fontSize:"0.78rem", color:"#9CA3AF", marginTop:2 }}>
        {(item.groupCount || 0)} group{item.groupCount === 1 ? "" : "s"} · ~{(item.totalRecipients || 0).toLocaleString()} recipient{item.totalRecipients === 1 ? "" : "s"} · {(item.mediaCount || 0)} media
      </div>
      {item.captionPreview && (
        <div style={{ fontSize:"0.82rem", color:"#fff", marginTop:4, fontStyle:"italic" }}>"{item.captionPreview}"</div>
      )}
    </div>
  );
}

function bcastRelTime(date) {
  const diff = Math.floor((serverNowMs() - date.getTime()) / 1000);
  if (diff < 60)     return "just now";
  if (diff < 3600)   { const m = Math.floor(diff / 60);    return `${m} min${m === 1 ? "" : "s"} ago`; }
  if (diff < 86400)  { const h = Math.floor(diff / 3600);  return `${h} hr${h === 1 ? "" : "s"} ago`; }
  if (diff < 604800) { const d = Math.floor(diff / 86400); return `${d} day${d === 1 ? "" : "s"} ago`; }
  return date.toLocaleDateString();
}

function BroadcastConfirmModal({ selectedGroups, totalRecipients, caption, donePhotoCount, doneVideoCount, sending, sendError, sendSuccess, onCancel, onConfirm }) {
  const success = !!sendSuccess;
  return (
    <div style={{ position:"fixed", inset:0, zIndex:10000, background:"rgba(0,0,0,.7)", display:"flex", alignItems:"center", justifyContent:"center", padding:"1rem" }}><SheetBack onClose={onCancel} can={!sending} />
      <div style={{ width:"100%", maxWidth:400, background:CARD, border:BORDER_BRIGHT, borderRadius:RADIUS, padding:"1.25rem", boxShadow:GLOW, fontFamily:FONT }}>
        <h2 style={{ margin:0, fontSize:"1.1rem", color:"#fff", fontWeight:600 }}>
          {success ? "Broadcast sent" : "Confirm broadcast"}
        </h2>

        {!success && (
          <>
            <div style={{ marginTop:"0.85rem", fontSize:"0.85rem", color:"#9CA3AF", lineHeight:1.4 }}>
              Sending to <span style={{ color:BLUE_L, fontWeight:600 }}>{selectedGroups.length}</span> group{selectedGroups.length === 1 ? "" : "s"}, ~<span style={{ color:BLUE_L, fontWeight:600 }}>{totalRecipients.toLocaleString()}</span> recipient{totalRecipients === 1 ? "" : "s"}:
            </div>
            <ul style={{ margin:"0.5rem 0 0", padding:"0 0 0 1rem", color:"#bbb", fontSize:"0.82rem", maxHeight:150, overflowY:"auto" }}>
              {selectedGroups.map(g => (
                <li key={g.id}>{g.name || g.id} ({(g.participantCount || 0).toLocaleString()})</li>
              ))}
            </ul>

            {caption && (
              <div style={{ marginTop:"0.85rem" }}>
                <div style={{ fontSize:"0.7rem", color:"#666", letterSpacing:"1.5px", textTransform:"uppercase", fontWeight:600 }}>Caption</div>
                <div style={{ marginTop:4, fontSize:"0.85rem", color:"#ddd", lineHeight:1.4, maxHeight:120, overflow:"auto", whiteSpace:"pre-wrap" }}>{caption}</div>
              </div>
            )}

            {(donePhotoCount > 0 || doneVideoCount > 0) && (
              <div style={{ marginTop:"0.6rem", fontSize:"0.8rem", color:"#9CA3AF" }}>
                Media: {donePhotoCount} photo{donePhotoCount === 1 ? "" : "s"}, {doneVideoCount} video{doneVideoCount === 1 ? "" : "s"}
              </div>
            )}

            {sendError && (
              <div style={{ marginTop:"0.85rem", color:"#F87171", fontSize:"0.85rem", background:"rgba(248,113,113,.08)", border:"1px solid rgba(248,113,113,.3)", borderRadius:10, padding:"0.6rem" }}>
                {sendError}
              </div>
            )}

            <div style={{ marginTop:"1rem", display:"flex", gap:"0.6rem" }}>
              <button onClick={onCancel} disabled={sending} style={{ flex:1, padding:"0.7rem", background:"transparent", border:"1px solid rgba(255,255,255,.18)", color:"#9CA3AF", borderRadius:RADIUS, fontSize:"0.9rem", fontWeight:600, cursor: sending ? "default" : "pointer", opacity: sending ? 0.5 : 1 }}>
                Cancel
              </button>
              <button onClick={onConfirm} disabled={sending} style={{ flex:1.4, padding:"0.7rem", background: sending ? "rgba(60,110,255,.4)" : BLUE, border:"none", color:"#fff", borderRadius:RADIUS, fontSize:"0.9rem", fontWeight:600, cursor: sending ? "default" : "pointer" }}>
                {sending ? "Sending…" : (sendError ? "Retry" : "Confirm & Send")}
              </button>
            </div>
          </>
        )}

        {success && (
          <>
            <div style={{ marginTop:"0.85rem", color:"#4ADE80", fontSize:"0.9rem" }}>
              Broadcast queued successfully.
            </div>
            <div style={{ marginTop:"0.6rem", fontSize:"0.78rem", color:"#666", lineHeight:1.5 }}>
              {sendSuccess.broadcastId && <div>Broadcast ID: <code style={{ color:"#9CA3AF" }}>{sendSuccess.broadcastId}</code></div>}
              {sendSuccess.durationMs != null && <div>Took {(sendSuccess.durationMs / 1000).toFixed(1)} s</div>}
            </div>
            <button onClick={onCancel} style={{ marginTop:"1rem", width:"100%", padding:"0.7rem", background:BLUE, border:"none", color:"#fff", borderRadius:RADIUS, fontSize:"0.9rem", fontWeight:600, cursor:"pointer" }}>
              Done
            </button>
          </>
        )}
      </div>
    </div>
  );
}

// One-time global keyframe for the refresh-icon spin animation.
if (typeof document !== "undefined" && !document.getElementById("__bcast_spin")) {
  const s = document.createElement("style");
  s.id = "__bcast_spin";
  s.textContent = "@keyframes bcastSpin{from{transform:rotate(0deg)}to{transform:rotate(360deg)}}";
  document.head.appendChild(s);
}
