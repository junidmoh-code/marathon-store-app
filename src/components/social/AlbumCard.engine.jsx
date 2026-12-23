// ─── ENGINE of AlbumCard.jsx ───
// Moved out of AlbumCard.jsx word for word by scripts/diag/newapp/lift.mjs (S145-REDESIGN).
// Made by the lifter: do not edit. The old screen and the new app both run THIS code. The text
// between "@lift" and "@end" is the original; src/engine/lift.test.js proves nothing changed.
// useAlbumEngine: every picture the generator made, and the price of a fit
import { useEffect, useMemo, useState } from "react";
import { loadAlbum } from "./socialStore";
import { albumList, isFit, resolveFit } from "./socialAlbum";

/*@lift core1*/

const FILTERS = [
  { key: "all", label: "Everything" },
  { key: "fits", label: "Full fits" },
  { key: "reels", label: "Reels" },
];/*@end core1*/

export {
  FILTERS,
};

export function useAlbumEngine({ products = [], onNotice }) {/*@lift useAlbumEngine*/
  const [raw, setRaw] = useState(null);
  const [busy, setBusy] = useState(true);
  // Held locally as well as pushed to the parent: the notice banner lives
  // inside Queue, so a notice raised from this tab has nowhere to appear.
  const [error, setError] = useState(null);
  const [filter, setFilter] = useState("all");
  const [openId, setOpenId] = useState(null);

  useEffect(() => {
    let alive = true;
    (async () => {
      const res = await loadAlbum();
      if (!alive) return;
      if (!res.ok) {
        // `kind`, not `tone` — that is the shape every other notice in this
        // screen uses, and the banner colours off notice.kind === "err".
        const text = res.message || "Could not read the album. If the /social_library rule has not been added in the Firebase console yet, that is why.";
        setError(text);
        onNotice?.({ kind: "err", text });
      }
      setRaw(res.raw || {});
      setBusy(false);
    })();
    return () => { alive = false; };
  }, [onNotice]);

  // One lookup for the whole grid rather than a scan per tile.
  const lookup = useMemo(() => {
    const byId = new Map();
    for (const p of products) {
      if (p && p.id) byId.set(p.id, { name: p.name, price: Number(p.retailPrice), available: true });
    }
    return (pid) => byId.get(pid) || null;
  }, [products]);

  const all = useMemo(() => albumList(raw), [raw]);
  const shown = useMemo(() => {
    if (filter === "fits") return all.filter(isFit);
    if (filter === "reels") return all.filter((e) => e.format === "reel" || e.videoPath);
    return all;
  }, [all, filter]);

  const open = useMemo(() => all.find((e) => e.id === openId) || null, [all, openId]);
  const fit = useMemo(() => (open ? resolveFit(open, lookup) : null), [open, lookup]);

  const copy = async (text, what) => {
    try {
      await navigator.clipboard.writeText(text);
      onNotice?.({ kind: "ok", text: `${what} copied.` });
    } catch {
      onNotice?.({ kind: "err", text: "Could not copy — long-press the image instead." });
    }
  };/*@end useAlbumEngine*/
  return {
    raw, setRaw, busy, setBusy, error, setError, filter, setFilter, openId, setOpenId, lookup, all, shown, open, fit, copy,
  };
}
