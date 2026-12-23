// Photo Replacement (S145-REDESIGN, P22). Today: #photo-replacement (PhotoReplacementScreen), anyone signed in.
// The queue, the saves and the counts are the old screen's (PhotoReplacementScreen.engine.jsx); this file only draws.
import React, { useEffect } from "react";
import { PrimaryPhoto } from "../../components/shared/PrimaryPhoto.jsx";
import { productCreatedAtMs } from "../../utils/photoReplacement";
import { UP_NEXT_PAGE } from "../../components/photoReplacement/PhotoReplacementScreen.engine.jsx";
import { Button, Group, Page, SkeletonRows, State, Warn, showToast } from "../kit";
import { CurrentAppRow } from "../parts";
import { ProductPic } from "./shared";
import { useReplace } from "../hosts/P22-photos.jsx";
import { NOT_TESTED, Untested, anyOff, gate, mayWrite } from "./P22-photos-live";
import { upNextHeader } from "./P22-photos-more";

// How a line of text is put together (the old screen's when() and sizesText(), text only).
const when = (ms) => { if (!ms) return null; try { return new Date(ms).toLocaleString("en-ZA", { timeZone: "Africa/Johannesburg", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }); } catch { return null; } };
const sizesText = (p) => { const s = Array.isArray(p?.sizes) ? p.sizes.filter((x) => x !== null && x !== undefined && x !== "") : []; if (!s.length) return null; const shown = s.slice(0, 14).map(String).join(" · "); return s.length > 14 ? `${shown} … (+${s.length - 14})` : shown; };

export function PhotoReplacement() {
  const E = useReplace();
  useEffect(() => { if (E?.flash) showToast({ icon: "check", text: E.flash.replace(/^✓ /, "") }, 1800); }, [E?.flash]);
  if (!E) return <Page title="Photo Replacement"><SkeletonRows n={4} photo={56} /></Page>;
  const p = E.current, off = anyOff("replace.keep", "replace.photo"), busy = !!E.busy;
  const added = p && `Added by ${E.creatorName || (p.createdBy?.uid ? "a staff member" : "unknown")}${when(productCreatedAtMs(p)) ? ` · ${when(productCreatedAtMs(p))}` : ""}${E.photoByName ? ` · photo by ${E.photoByName}` : ""}`;
  const open = (r) => { E.targetRef.current = p.id; r.current?.click(); };
  return (
    <Page title="Photo Replacement" context={<div className="nx-t-sub nx-l2" data-testid="pr-counts">{E.queue.length} to go · {E.totalDone} done · you today {E.mineToday}</div>}>
      {!p ? <State icon="check" title="All Caught Up" text="New products appear here by themselves." />
        : <>
          <div style={{ padding: "0 var(--m-side)" }} data-testid="pr-current">
            <div className="nx-ph" style={{ width: "100%", height: "auto", aspectRatio: "1 / 1", maxHeight: "56vh", borderRadius: 14, position: "relative" }}>
              <PrimaryPhoto key={p.id} product={p} size="full" alt={p.name || ""} style={{ width: "100%", height: "100%", objectFit: "contain" }}
                fallback={<span className="nx-l2 nx-t-h">No photo yet</span>} />
              {busy && <span role="status" className="nx-t-h" style={{ position: "absolute", inset: 0, display: "grid", placeItems: "center", textAlign: "center", padding: 20, background: "var(--m-bg)", opacity: .8 }}>{E.busy === "replace" ? "Saving the full-resolution photo…" : "Saving…"}</span>}
            </div>
          </div>
          <Group footer={E.error ? <Warn text={E.error} /> : off ? <Warn text={`${NOT_TESTED}. Saving a photo stays off here until this screen's same-writes test passes.`} /> : null}>
            <div className="nx-row nx-row--2" style={{ alignItems: "flex-start", paddingBlock: 12 }}>
              <span className="nx-row__t">
                <span className="nx-t-fn nx-amber" style={{ fontWeight: 600 }}>{E.reason === "no-photo" ? "No Photo" : "New Product"}</span>
                <span className="nx-t-h" data-testid="pr-name">{p.name || p.id}</span>
                {sizesText(p) && <span className="nx-t-fn nx-l2">Sizes: {sizesText(p)}</span>}
                <span className="nx-t-fn nx-l2" data-testid="pr-added">{added}</span>
              </span>
            </div>
          </Group>
          <div style={{ display: "grid", gap: 10, padding: "0 var(--m-side) 8px" }}>
            {E.canKeep && <Button kind="tint" data-act="keep" data-testid="pr-keep" disabled={busy || !mayWrite("replace.keep")} busy={E.busy === "keep"} onClick={gate("replace.keep", E.onKeep)}>Use This One</Button>}
            {E.canKeep && <Untested job="replace.keep" />}
            <Button data-act="camera" data-testid="pr-camera" disabled={busy || !mayWrite("replace.photo")} busy={E.busy === "replace"} onClick={gate("replace.photo", () => open(E.cameraRef))}>{E.canKeep ? "Replace" : E.reason === "no-photo" ? "Take Photo" : "Take New Photo"}</Button>
            <Untested job="replace.photo" />
            <div style={{ display: "grid", gap: 10 }}>
              <Button kind="grey" data-act="library" data-testid="pr-library" disabled={busy || !mayWrite("replace.photo")} onClick={gate("replace.photo", () => open(E.libraryRef))}>Choose from Library</Button>
              <Untested job="replace.photo" />
              <Button kind="grey" data-act="skip" data-testid="pr-skip" disabled={busy || E.queue.length < 2} onClick={E.skip}>Skip for Now</Button>
            </div>
          </div>
          <CurrentAppRow screen="products.photos.replace" may={[!off]} />
          {/* capture="environment": the phone opens its back camera, as today. */}
          <input ref={E.cameraRef} data-testid="pr-camera-input" type="file" accept="image/*" capture="environment" hidden onChange={gate("replace.photo", E.onFile)} />
          <input ref={E.libraryRef} data-testid="pr-library-input" type="file" accept="image/*" hidden onChange={gate("replace.photo", E.onFile)} />
        </>}
      {E.upNext.length > 0 && (
        <Group header={upNextHeader(E.upNextTotal)}>
          {E.upNext.map((x) => (
            <button key={x.id} type="button" className="nx-row" data-testid="pr-upnext-row" disabled={busy} style={{ "--nx-ph": "44px" }}
              onClick={(e) => { E.setPickedId(x.id); E.setError(null); e.currentTarget.closest(".nx-scroll")?.scrollTo?.({ top: 0, behavior: "smooth" }); }}>
              <ProductPic product={x} size={44} radius={8} />
              <span className="nx-row__t"><span className="nx-clip">{x.name || x.id}</span></span>
            </button>
          ))}
          {E.moreToMount && <button ref={E.sentinelRef} type="button" className="nx-row nx-row--button" data-testid="pr-upnext-more" onClick={() => E.setShown((n) => n + UP_NEXT_PAGE)}><span className="nx-row__t"><span>Show More ({E.upNextTotal - E.upNext.length} left)</span></span></button>}
        </Group>
      )}
    </Page>
  );
}
