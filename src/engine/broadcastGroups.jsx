// ─── ENGINE: Group Broadcast: groups, caption, media, send and history (BroadcastGroupsView; sendBroadcast is a real send) ───
// Moved out of App.jsx word for word by scripts/diag/newapp/lift.mjs (S145-REDESIGN,
// 23 Dec 2026). The old screens and the new app both run THIS code. The text
// between "@lift" and "@end" is the original; lift.test.js proves nothing changed.
import { useState, useEffect, useRef, useMemo } from "react";
import { ref, push } from "firebase/database";
import { httpsCallable } from "firebase/functions";
import { database, functionsUS } from "../firebase";
import { serverNowIso } from "../utils/serverTime";
import { uploadBroadcastMedia } from "../broadcastStorage";
import {
  useGroupBroadcastHistory, MAX_PHOTOS, MAX_VIDEOS,
} from "./core";

export function useBroadcastGroupsEngine({ authUser, onExit }) {/*@lift useBroadcastGroupsEngine*/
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
  }/*@end useBroadcastGroupsEngine*/
  return {
    groups, setGroups, loadError, setLoadError, selectedIds, setSelectedIds, caption, setCaption, media, setMedia, showConfirm, setShowConfirm, sending,
    setSending, sendError, setSendError, sendSuccess, setSendSuccess, fileInputRef, history, fetchGroups, selectedGroups, totalRecipients, photoCount,
    videoCount, hasGroups, hasCaption, hasDoneMedia, anyMediaPending, canSend, toggleGroup, handleAddMedia, removeMedia, handleConfirmSend, closeModal,
  };
}
