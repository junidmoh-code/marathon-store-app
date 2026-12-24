// ─── TV ADS (P30-network: you.screens) ───────────────────────────────────────
// Today's screen: src/components/TvAdSettingsCard.jsx (role tv_ad), with its two sections
// TvBackgroundsSection.jsx and TvPromoSection.jsx (lines C268, C269, C270). Open to whoever today's
// route opens it for (tvAdRouteOpen: the owner, or a person with stockRole admin): the card "tv_ad".
//
// The TVs themselves are not touched: this only changes /settings/tvAd, the backgrounds of the TV
// chosen and /settings/tvPromo, through the three hooks lifted word for word out of today's card
// (useTvAdEngine, useDivisionBackgroundsEngine, useTvPromoEngine, run by the host). The two-tap
// removes ask first, as today, with the same number of taps.
import React from "react";
import { WEEK_DAYS, photoShowsOn, photosForDay, pickTvBackground, useTvBackgrounds as useTvBackgroundsRead } from "../../utils/tvBackgrounds";
import { serverNowMs } from "../../utils/serverTime";
import { useTvAd, useTvBackgrounds, useTvChoice, useTvPromo } from "../hosts/P30-network.jsx";
import { Alert, Group, Page, Row, Segmented, SkeletonRows, SwitchRow, Warn, showToast } from "../kit";
import { Lines, mayWrite, NOT_TESTED, only, PickRow, useAllAnswered, withNote, writeGate } from "./P30-network-bits.jsx";
import { openOldApp } from "../registry";

const TITLE = "TV Ads";
const DIVISION_LABEL = { marathon: "Marathon", concrete: "Concrete" };
const BUILT_IN = { marathon: "the built-in sneaker room", concrete: "the Concrete background" };

/** Minutes and seconds, saved when the field is left (today's onBlur). */
function MinSec({ label, min, sec, setMin, setSec, commit, act, off, note }) {
  const box = (value, set, unit, max) => (
    <label className="nx-field nx-fld">
      <span className="nx-fld__l">{unit === "min" ? withNote(label, note) : ""}</span>
      <input type="number" inputMode="numeric" min="0" max={max} className="nx-num" aria-label={`${act} ${unit === "min" ? "minutes" : "seconds"}`} data-act={`${act}-${unit}`}
        value={value} disabled={off} onChange={(e) => set(e.target.value)} onBlur={off ? undefined : commit} style={{ textAlign: "right" }} />
      <span className="nx-fld__p">{unit}</span>
    </label>
  );
  return <>{box(min, setMin, "min")}{box(sec, setSec, "sec", "59")}</>;
}

function Ad() {
  const A = useTvAd(), G = { sw: writeGate("tv.ad.switch"), up: writeGate("tv.ad.upload"), rm: writeGate("tv.ad.remove"), every: writeGate("tv.ad.interval"), long: writeGate("tv.ad.duration") };   // one switch per write
  if (!A?.loaded) return <SkeletonRows n={4} photo={29} />;
  const s = A.settings;
  return (
    <>
      <Group header="TV Ad">
        <SwitchRow title="Show on TV" sub={withNote(s.enabled ? "The overlay will pop up on the queue screen." : "Off: the TV never shows the overlay.", G.sw.note)} on={s.enabled} disabled={G.sw.off} onChange={only("tv.ad.switch", A.toggleEnabled)} />
      </Group>
      <Group header="Ad Creative" footer={<>{s.updatedAt ? `Last changed ${new Date(s.updatedAt).toLocaleString()}${s.updatedBy ? ` by ${s.updatedBy}` : ""}` : "Never changed."}{A.error && <Warn text={A.error} />}</>}>
        {s.mediaUrl ? (
          <div className="nx-row" style={{ paddingBlock: 10 }}>
            {s.mediaType === "video"
              ? <video src={s.mediaUrl} muted loop autoPlay playsInline style={{ width: "100%", height: 220, objectFit: "contain", background: "#000", borderRadius: 8 }} />
              : <img src={s.mediaUrl} alt="Current TV ad" style={{ width: "100%", height: 220, objectFit: "contain", background: "#000", borderRadius: 8 }} />}{/* a fixed height: the picture arriving moves nothing */}
          </div>
        ) : <Row title="No ad uploaded yet." />}
        <PickRow icon="photos" title={withNote(A.uploading ? "Uploading…" : "Upload Image or Video", G.up.note)} act="upload-ad" accept="image/*,video/*" disabled={G.up.off || A.uploading} onChange={only("tv.ad.upload", A.onFile)} />
        {s.mediaUrl && <Row red title={A.removing ? "Removing…" : "Remove Ad"} value={G.rm.note} disabled={G.rm.off || A.removing} data-act="remove-ad" onClick={only("tv.ad.remove", A.removeAd)} />}
      </Group>
      <Group header="Every">
        <MinSec label="Interval" act="interval" min={A.intervalMinInput} sec={A.intervalSecInput} setMin={A.setIntervalMinInput} setSec={A.setIntervalSecInput} commit={only("tv.ad.interval", A.commitInterval)} off={G.every.off} note={G.every.note} />
      </Group>
      <Group header="For">
        <MinSec label="Duration" act="duration" min={A.durationMinInput} sec={A.durationSecInput} setMin={A.setDurationMinInput} setSec={A.setDurationSecInput} commit={only("tv.ad.duration", A.commitDuration)} off={G.long.off} note={G.long.note} />
      </Group>
      <Alert open={A.confirmRemove} title="Remove the Ad?" message="The TV stops showing it, and the switch goes off."
        buttons={[{ text: "Cancel", onClick: () => A.setConfirmRemove(false) }, { text: "Remove", red: true, bold: true, disabled: G.rm.off, onClick: only("tv.ad.remove", A.removeAd) }]} />
    </>
  );
}

// Map C269 while "tv-backgrounds" is off: the photos of the TV chosen, read only. The same read as today's
// card (utils/tvBackgrounds useTvBackgrounds, one division's node, as the TV itself reads it), but without
// the engine, so nothing is saved: no thumbnails made, no button that writes.
function BackgroundsLook({ division }) {
  const cfg = useTvBackgroundsRead(division);
  // "On TV Now" on the same server clock and tick as today's card: every 5 s while photos rotate, else every minute.
  const [nowMs, setNowMs] = React.useState(() => serverNowMs());
  const rotating = cfg?.mode === "rotate" && (cfg?.photos.length || 0) > 1;
  React.useEffect(() => { const t = setInterval(() => setNowMs(serverNowMs()), rotating ? 5000 : 60_000); return () => clearInterval(t); }, [rotating]);
  if (!cfg) return <Group><Row title="Loading backgrounds…" /></Group>;
  if (cfg.readFailed) return <Group><Warn text="The backgrounds could not be read." /></Group>;
  if (cfg.photos.length === 0) return <Group footer={`No photos yet: the ${DIVISION_LABEL[division]} TV shows ${BUILT_IN[division]}.`} />;
  const onScreen = pickTvBackground(cfg, nowMs), def = cfg.photos.find((x) => x.id === cfg.defaultId) || cfg.photos[0];
  return (
    <Group header={`${cfg.photos.length} Photo${cfg.photos.length === 1 ? "" : "s"} · ${cfg.mode === "rotate" ? "Rotate Photos" : "Default Photo"}`}>
      {cfg.photos.map((p) => (
        <div key={p.id} className="nx-row" style={{ display: "grid", gap: 6, paddingBlock: 10 }}>
          <img src={p.thumbUrl || p.url} alt={p.name || "TV background"} loading="lazy" style={{ width: "100%", aspectRatio: "16 / 9", objectFit: "cover", display: "block", borderRadius: 8 }} />
          <span className="nx-t-sub">{[onScreen?.id === p.id && "On TV Now", def?.id === p.id && "Default", WEEK_DAYS.filter((d) => photoShowsOn(p, d.day)).length === 7 ? "Every day" : WEEK_DAYS.filter((d) => photoShowsOn(p, d.day)).map((d) => d.label.slice(0, 3)).join(" ")].filter(Boolean).join(" · ")}</span>
        </div>
      ))}
    </Group>
  );
}

function Backgrounds() {
  const C = useTvChoice(), B = useTvBackgrounds(), G = { up: writeGate("tv.bg.upload"), day: writeGate("tv.bg.days"), move: writeGate("tv.bg.move"), def: writeGate("tv.bg.default"), rm: writeGate("tv.bg.remove"), mode: writeGate("tv.bg.mode"), rot: writeGate("tv.bg.rotate") };   // one switch per write
  if (!C) return null;
  const division = C.division;
  const pick = (d) => { if (C.busy && d !== division) { showToast({ bad: true, text: "Wait for the upload to finish." }); return; } C.setDivision(d); };
  const which = <Segmented label="Which TV" options={[["marathon", "Marathon"], ["concrete", "Concrete"]]} value={division} onChange={pick} />;
  // Opening today's backgrounds saves missing thumbnails with no tap, so it is not opened here until its job may write.
  if (!mayWrite("tv-backgrounds")) return (
    <>
      <Group header="TV Background" footer="Opening the backgrounds makes and saves the small pictures they are missing, so changing them waits for its same-writes test. Here the photos are only shown.">
        <div className="nx-row">{which}</div>
        <Row title="Change Backgrounds" value={NOT_TESTED} data-testid="not-tested" />
        <Row button title="Open in the Current App" data-act="open-current-app" onClick={() => openOldApp("you.screens")} />
      </Group>
      <BackgroundsLook key={division} division={division} />
    </>
  );
  if (B?.engineReady !== true) return <Group header="TV Background"><div className="nx-row">{which}</div><Row title="Loading backgrounds…" /></Group>;
  const { cfg, shown, dayFilter, today, onScreen, defaultPhoto, confirmId, uploading, dayLabel, dayTagged } = B;
  const asking = cfg.photos.find((p) => p.id === confirmId);
  return (
    <>
      <Group header="TV Background" footer={cfg.photos.length === 0
        ? `No photos yet: the ${DIVISION_LABEL[division]} TV shows ${BUILT_IN[division]}.`
        : cfg.mode === "rotate" && cfg.photos.length > 1
          ? `${cfg.photos.length} photos. Today the TV rotates ${photosForDay(cfg, today).length} of them.`
          : `${cfg.photos.length} photo${cfg.photos.length === 1 ? "" : "s"}. One photo, always on.`}>
        <div className="nx-row">{which}</div>
      </Group>

      {cfg.photos.length > 0 && (
        <Group header="Show the Photos For" footer={dayFilter === null ? null : shown.length === 0
          ? `Nothing on ${dayLabel}: the TV shows ${BUILT_IN[division]}.`
          : dayTagged
            ? `${dayLabel}: ${dayTagged} photo${dayTagged === 1 ? "" : "s"} picked for ${dayLabel}; the every-day photos rest that day.`
            : `No photos picked for ${dayLabel} only, so the every-day photos show.`}>
          <div className="nx-row" role="group" aria-label="Day" style={{ flexWrap: "wrap", gap: 12, paddingBlock: 12 }}>
            {[[null, "All"], ...WEEK_DAYS.map((d) => [d.day, d.label])].map(([value, label]) => (
              <button key={label} type="button" className={`nx-cap ${dayFilter === value ? "" : "nx-cap--grey"}`} aria-pressed={dayFilter === value} data-act="day-filter"
                onClick={() => B.setDayFilter(value)}>{value === today && value !== null ? `${label} (today)` : label}</button>
            ))}
          </div>
        </Group>
      )}

      {shown.map((p) => {
        const isDefault = p.id === defaultPhoto?.id, live = onScreen?.id === p.id, idx = cfg.photos.findIndex((x) => x.id === p.id);
        return (
          <Group key={p.id} header={`${live ? "On TV Now · " : ""}${isDefault ? "Default · " : ""}${p.name || "Photo"}`}>
            <div className="nx-row" style={{ paddingBlock: 10 }}>
              <img src={p.thumbUrl || p.url} alt={p.name || "TV background"} loading="lazy" style={{ width: "100%", aspectRatio: "16 / 9", objectFit: "cover", display: "block", borderRadius: 8 }} />
            </div>
            <div className="nx-row" role="group" aria-label="Days this photo shows" style={{ display: "grid", gridTemplateColumns: "repeat(4, minmax(0, 1fr))", gap: 4, paddingBlock: 10 }}>
              {WEEK_DAYS.map((d) => {
                const on = photoShowsOn(p, d.day);
                return <button key={d.day} type="button" className={`nx-cap ${on ? "" : "nx-cap--grey"}`} style={{ minWidth: 0, padding: 0 }} aria-pressed={on} disabled={G.day.off} data-act="photo-day"
                  aria-label={on ? `Shows on ${d.label}` : `Hidden on ${d.label}`} onClick={only("tv.bg.days", () => B.tapDay(p, d.day))}>{d.label.slice(0, 2)}</button>;
              })}
            </div>
            {dayFilter === null && <Row button title="Move Earlier" value={G.move.note} disabled={G.move.off || idx <= 0} data-act="move-earlier" onClick={only("tv.bg.move", () => B.move(p, -1))} />}
            {dayFilter === null && <Row button title="Move Later" value={G.move.note} disabled={G.move.off || idx >= cfg.photos.length - 1} data-act="move-later" onClick={only("tv.bg.move", () => B.move(p, 1))} />}
            <Row button={!isDefault} title={isDefault ? "Default" : "Make Default"} check={isDefault || undefined} value={isDefault ? null : G.def.note} disabled={G.def.off || isDefault} data-act="make-default" onClick={only("tv.bg.default", () => B.save({ defaultId: p.id }))} />
            <Row red title="Remove Photo" value={G.rm.note} disabled={G.rm.off} data-act="remove-photo" onClick={only("tv.bg.remove", () => B.removePhoto(p))} />
          </Group>
        );
      })}

      <Group footer={<>Landscape photos work best: the TV fills its 16:9 screen with each one. Add as many as you like. Tap the days under a photo to show it only on those days; on a day with none picked, the every-day photos show.{B.error && <Warn text={B.error} />}</>}>
        <PickRow icon="photos" title={withNote(uploading || `Add ${DIVISION_LABEL[division]} Photos`, G.up.note)} act="add-backgrounds" accept="image/*" multiple disabled={G.up.off || !!uploading} onChange={only("tv.bg.upload", B.onFiles)} />
      </Group>

      {cfg.photos.length > 0 && (
        <Group header="On the TV" footer={cfg.mode === "rotate" && cfg.photos.length < 2 ? "Add a second photo and they will start rotating." : null}>
          <div className="nx-row"><Segmented label="Mode" options={[["default", "Default Photo"], ["rotate", "Rotate Photos"]]} value={cfg.mode} onChange={only("tv.bg.mode", (mode) => B.save({ mode }))} /></div>{G.mode.note && <Lines><span data-testid="not-tested">{G.mode.note}</span></Lines>}
          {cfg.mode === "rotate" && <MinSec label="Change photo every" act="rotate" min={B.minInput} sec={B.secInput} setMin={B.setMinInput} setSec={B.setSecInput} commit={only("tv.bg.rotate", B.commitRotate)} off={G.rot.off} note={G.rot.note} />}
        </Group>
      )}
      <Alert open={!!asking} title="Remove This Photo?" message="It leaves this TV's photos."
        buttons={[{ text: "Cancel", onClick: () => B.setConfirmId("") }, { text: "Remove", red: true, bold: true, disabled: G.rm.off, onClick: only("tv.bg.remove", () => B.removePhoto(asking)) }]} />
    </>
  );
}

function Promo() {
  const P = useTvPromo(), G = { sw: writeGate("tv.promo.switch"), style: writeGate("tv.promo.style"), photo: writeGate("tv.promo.photo") };   // one switch per write
  if (P?.engineReady !== true) return <Group header="TV Promo Banner"><Row title="Loading promo banner…" /></Group>;
  const { cfg, showing, uploading } = P;
  return (
    <Group header="TV Promo Banner" footer={<>{cfg.style === "photo" ? "Fills the strip under the fifth row. A wide banner (about 1920 × 300) fits edge to edge; a transparent PNG keeps its see-through parts." : null}{P.error && <Warn text={P.error} />}</>}>
      <SwitchRow title="TV Promo Banner" on={cfg.enabled} disabled={G.sw.off} onChange={only("tv.promo.switch", () => P.save({ enabled: !cfg.enabled }))}
        sub={withNote(!cfg.enabled ? "Off: the TV shows its normal footer."
          : showing === "photo" ? "Showing your photo across the bottom of the TV."
          : showing === "tape" ? "Showing the Black Friday tape (it takes itself down on 27 Nov)."
          : "On, but nothing to show: the tape ends on Black Friday. Upload a photo to use instead.", G.sw.note)} />
      <div className="nx-row"><Segmented label="Banner" options={[["tape", "Black Friday Tape"], ["photo", "My Photo"]]} value={cfg.style} onChange={only("tv.promo.style", (style) => P.save({ style }))} /></div>{G.style.note && <Lines><span data-testid="not-tested">{G.style.note}</span></Lines>}
      {cfg.style === "photo" && (cfg.photoUrl
        ? <div className="nx-row" style={{ paddingBlock: 10 }}><img src={cfg.photoUrl} alt={cfg.name || "Promo banner"} style={{ width: "100%", height: 160, objectFit: "contain", borderRadius: 8 }} /></div>
        : <Lines>No photo yet: until you add one, the tape shows.</Lines>)}
      {cfg.style === "photo" && <PickRow icon="photos" title={withNote(uploading ? "Uploading…" : cfg.photoUrl ? "Replace Photo" : "Add Photo", G.photo.note)} act="promo-photo" accept="image/*" disabled={G.photo.off || uploading} onChange={only("tv.promo.photo", P.onFile)} />}
    </Group>
  );
}

export function TvScreens() {
  // Drawn once the ad, the TV chosen, its backgrounds (only while they may be opened at all) and the banner have answered:
  // each part loading on its own pushed the parts under it about. The skeleton is the ad's own.
  const A = useTvAd(), C = useTvChoice(), B = useTvBackgrounds(), P = useTvPromo();
  const answered = useAllAnswered(!!A?.loaded && !!C && (!mayWrite("tv-backgrounds") || B?.engineReady === true) && P?.engineReady === true);
  if (!answered) return <Page title={TITLE}><SkeletonRows n={4} photo={29} /></Page>;
  return <Page title={TITLE}><Ad /><Backgrounds /><Promo /></Page>;
}
