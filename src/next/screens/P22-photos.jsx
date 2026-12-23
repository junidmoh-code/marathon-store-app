// AI Studio, Photo Studio (S145-REDESIGN, P22). Today: AI Studio > Photo Studio (AdminReviewPhotosTab, RegenerateModal and the
// photo stages sheet), open to the owner and to a photo_generation holder (the ai_studio card).
// Every read, call and save is the old code's, lifted word for word (src/engine/aiPhotos.jsx, aiRegenerate.jsx, StageAsk.engine.jsx).
// PAID: Generate and Regenerate call generateProductPhotos, as today, only after the stage sheet's Generate.
import React, { useMemo, useState } from "react";
import { CATEGORY_TREE } from "../../utils/productCategory";
import { FIX_PRESETS, NOTE_MAX, fixFits } from "../../components/shopify/aiStudioCore";
import { LOOKS, LOOK_LABEL, PLATE_LABEL } from "../../utils/genLook";
import { TILE_ORDER, STAGE_LABEL, PHOTOROOM_STAGES, PHOTOROOM_MODES, MODE_TRIAL, TRIAL_MONTHLY_LIMIT, STAGE_GEMINI, setMode } from "../../../functions/lib/photo-stages.mjs";
import { useStageSheetEngine } from "../../components/shared/StageAsk.engine.jsx";
import { useRegenerateEngine } from "../../engine/aiRegenerate";
import { useRoot } from "../engine";
import { useNav } from "../nav";
import { SCREENS } from "../registry";
import { CheckRow, CurrentAppRow, PickerRow, TextArea } from "../parts";
import { Button, Group, IconButton, NavRow, Page, Row, Search, Segmented, Sheet, SkeletonRows, State, SwitchRow, Warn, Icon, Photo } from "../kit";
import { Photos, ProductPic, useGrow } from "./shared";
import { useReview } from "../hosts/P22-photos.jsx";
import { NOT_TESTED, Untested, anyOff, gate, mayWrite, untested } from "./P22-photos-live";
import { StudioLine, QUALITY_HINT, ENGINE_HINT, StyleHint, houseTag } from "./P22-photos-more";
import { StudioStats } from "./P22-photos-studio-stats";
const OFF = (job) => !mayWrite(job);
const offNote = <div style={{ padding: "0 var(--m-side) 10px" }}><Warn text={`${NOT_TESTED}. Generate, approve, reject and keep stay off here until this screen's same-writes test passes.`} /></div>;
import { serverNowMs } from "../../utils/serverTime";
import { RECENT_DAYS, RECENT_CAP, saDay } from "../../engine/core";

// Words only: the old drawing's option texts and its day label (RECENT_MONTHS / recentDayLabel are not exported).
const QUALITY = [{ value: "low", label: "Low", sub: "about $0.01" }, { value: "medium", label: "Medium", sub: "about $0.04" }, { value: "high", label: "High", sub: "about $0.17" }];
const ENGINE = [{ value: "auto", label: "Auto (by category)" }, { value: "gemini", label: "Gemini", sub: "about $0.067" }, { value: "openai", label: "OpenAI" }];
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const dayLabel = (day, today, yesterday) => (day === today ? "Today" : day === yesterday ? "Yesterday" : `${Number(day.slice(8, 10))} ${MONTHS[Number(day.slice(5, 7)) - 1]}`);
const TILE_LABEL = { ironing: "Photoroom Ironing", ghost: "Photoroom Ghost", gemini: "Gemini" };
const engineName = (e) => (e === "gemini" ? "Gemini" : e === "nbpro" ? "NB Pro" : "OpenAI");

export function PhotoStudio() {
  const app = useRoot(), E = useReview();
  const [zoom, setZoom] = useState(null);
  const byId = useMemo(() => new Map((app?.products || []).map((p) => [p.id, p])), [app?.products]);
  const [n, end] = useGrow(E?.pending.length || 0);
  if (!E) return <Page title="AI Studio"><SkeletonRows n={4} photo={120} /></Page>;
  const owner = app?.isSuperAdmin === true;
  const can = (k) => SCREENS[k] && app?.access?.canOpen(k);
  const genText = E.runBusy ? "Generating…" : E.selectedIds.size ? `Generate ${E.selectedIds.size} Picked (${E.quality})` : "Pick Products to Generate";
  const footer = (
    <div className="nx-foot">
      <Button data-act="generate" busy={E.runBusy} disabled={!E.selectedIds.size || OFF("photos.generate")} onClick={gate("photos.generate", E.generateSelected)}>{genText}</Button>
      <Untested job="photos.generate" />
    </div>
  );
  return (
    <Page title="AI Studio" footer={footer} context={<StudioLine n={E.pending.length} owner={owner} />}>
      {anyOff("photos.generate", "photos.approve", "photos.reject", "photos.keep-angle") && offNote}
      <CurrentAppRow screen="products.photos" may={["photos.generate", "photos.approve", "photos.reject", "photos.keep-angle", "photos.approve-all", "photos.regenerate", "photos.remove-extra", "photos.box-photo"].map(mayWrite)} />
      {owner && <Group>
        {can("products.settings.stylekit") && <NavRow to="products.settings.stylekit" icon="grid" />}
        {can("products.names") && <NavRow to="products.names" icon="sparkle" />}
        {can("you.insights.report") && <NavRow to="you.insights.report" params={{ report: "reorder" }} title="Reorder" icon="chart" />}
        {can("products.settings.spend") && <NavRow to="products.settings.spend" icon="coins" />}
      </Group>}
      <StudioStats photos={E.pending.length} />
      <Group footer={E.runMsg || null}>
        <Row title="Choose Products" icon="photos" chevron data-act="choose" onClick={() => E.setPicking(true)} value={E.selectedIds.size ? `${E.selectedIds.size} picked` : ""} />
        <PickerRow label="Quality" title="Quality" value={E.quality} onChange={E.setQuality} options={QUALITY} hint={QUALITY_HINT} />
        <PickerRow label="Engine" title="Engine" value={E.engine} onChange={E.setEngine} options={ENGINE} disabled={E.house} hint={E.house ? "House style always runs on Nano Banana Pro" : ENGINE_HINT} />
        <div style={{ padding: "8px var(--m-side)" }}>
          <Segmented label="Style" options={[["white", "White Background"], ["house", "House Style"]]} value={E.style} onChange={E.setStyle} />
        </div>
        <StyleHint house={E.house} />
        {E.pending.length > 0 && <Row title={E.bulkBusy ? "Approving…" : `Approve All (${E.pending.length})`} button sub={untested("photos.approve-all")} disabled={E.bulkBusy || OFF("photos.approve-all")} data-act="approve-all" onClick={gate("photos.approve-all", E.approveAll)} />}
      </Group>
      {E.decidedCount > 0 && <div className="nx-t-fn nx-l3" style={{ padding: "0 var(--m-side) 8px" }}>{E.decidedCount} already decided (hidden).</div>}
      {E.pending.length === 0
        ? <State icon="photos" title="No Photos to Review" text="Pick products with Choose Products to re-shoot them on a white background, one photo each." />
        : E.pending.slice(0, n).map((row) => <Proposal key={row.id} row={row} E={E} onZoom={setZoom} />)}
      {end}
      <Picker E={E} byId={byId} />
      <RegenerateSheet E={E} byId={byId} />
      <StageSheet req={E.lookSheet} />
      <Photos photos={zoom ? [zoom] : null} onClose={() => setZoom(null)} />
    </Page>
  );
}

/** One photo to review: before and after, extras, keep, download, approve, regenerate, reject. */
function Proposal({ row, E, onZoom }) {
  const busy = E.busyId === row.id, regen = E.regenIds.has(row.id), off = busy || regen, extras = E.galleryOf(row.id), dl = E.dlIds.has(row.id);
  const house = row.houseStyle || row.style;
  const tags = [row.style === "house" && houseTag(row), row.qualityFlag === "blurred_bottom" && "Blurred bottom", (row.houseStyle || row.style === "concrete") && (house === "concrete" ? "Concrete" : "Marathon"),
    row.engine && `${engineName(row.engine)}${Number(row.costUSD) > 0 ? ` · $${Number(row.costUSD).toFixed(3)}` : ""}`].filter(Boolean).join(" · ");
  const big = { width: "100%", height: "auto", aspectRatio: "1 / 1", borderRadius: 12 };
  return (
    <Group header={row.name || "(no name)"} footer={tags || null}>
      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8, padding: "10px var(--m-side)" }}>
        {[["Before", row.originalUrl], ["After", row.proposedUrl]].map(([w, u]) => (
          <button key={w} type="button" className="nx-live" aria-label={`${w}: show larger`} onClick={() => onZoom(u)} style={{ display: "grid", gap: 4, textAlign: "left" }}>
            <span className={w === "After" ? "nx-t-c1 nx-amber" : "nx-t-c1 nx-l2"}>{w}</span>
            <span className="nx-ph" style={big}><img src={u} alt="" style={{ width: "100%", height: "100%", objectFit: "contain" }} /></span>
          </button>
        ))}
      </div>
      {extras.length > 0 && (
        <div style={{ display: "flex", flexWrap: "wrap", gap: 4, padding: "0 var(--m-side) 8px", alignItems: "center" }}>
          <span className="nx-t-c1 nx-l2" style={{ width: "100%" }}>Extras</span>
          {extras.map((u) => (
            <span key={u} style={{ display: "flex", alignItems: "center" }}>
              <button type="button" className="nx-live" aria-label="Show extra angle" onClick={() => onZoom(u)} style={{ width: 44, height: 44 }}><Photo src={u} size={40} radius={8} /></button>
              <IconButton icon="close" size={16} label="Remove extra angle" disabled={OFF("photos.remove-extra")} onClick={gate("photos.remove-extra", () => E.removeExtra(row, u))} /><Untested job="photos.remove-extra" />
            </span>
          ))}
        </div>
      )}
      <div style={{ display: "flex", gap: 8, padding: "0 var(--m-side) 10px", flexWrap: "wrap" }}>
        <button type="button" className="nx-cap nx-cap--grey" data-act="keep-angle" disabled={off || OFF("photos.keep-angle")} onClick={gate("photos.keep-angle", () => E.keepExtra(row))}>Keep Angle</button><Untested job="photos.keep-angle" />
        <button type="button" className="nx-cap nx-cap--grey" data-act="download" disabled={dl} onClick={() => E.downloadPhoto(row)}>{dl ? "Saving…" : "Download"}</button>
      </div>
      <div style={{ display: "grid", gap: 8, padding: "0 var(--m-side) 12px" }}>
        <Button kind="tint" data-act="approve" busy={busy} disabled={off || OFF("photos.approve")} onClick={gate("photos.approve", () => E.approve(row))}>Approve</Button>
        <Untested job="photos.approve" />
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8 }}>
          <div><Button kind="grey" data-act="regenerate" busy={regen} disabled={off || OFF("photos.regenerate")} onClick={gate("photos.regenerate", () => E.setRegenFor(row))}>Regenerate</Button><Untested job="photos.regenerate" /></div>
          <div><Button kind="plain" data-act="reject" disabled={off || OFF("photos.reject")} onClick={gate("photos.reject", () => E.reject(row))}><span className="nx-red">Reject</span></Button><Untested job="photos.reject" /></div>
        </div>
      </div>
    </Group>
  );
}

/** The product picker: Recent uploads by day, or a category; search; select; generate exactly those. */
function Picker({ E }) {
  const recent = E.pickFilter === "recent";
  const shown = recent ? [] : E.pickList.slice(0, E.PICK_RENDER_CAP);
  const cats = [{ value: "", label: "All categories" }, ...Object.entries(CATEGORY_TREE).flatMap(([top, subs]) => [
    { value: `cat:${top}`, label: `All ${top} (${E.availBuckets.cat[top] || 0})` },
    ...subs.map((s) => ({ value: `sub:${s}`, label: `${s} (${E.availBuckets.sub[s] || 0})`, sub: top })),
  ])];
  const count = recent
    ? `${E.pickList.length} upload${E.pickList.length === 1 ? "" : "s"} · last ${RECENT_DAYS} days${E.pickList.length >= RECENT_CAP ? ` (newest ${RECENT_CAP})` : ""}`
    : `${E.pickList.length} product${E.pickList.length === 1 ? "" : "s"} ${E.includeDone ? "available (incl. done)" : "not yet done"}${!E.includeDone && E.handledIds.size ? ` · ${E.handledIds.size} hidden` : ""}`;
  const footer = (
    <div style={{ display: "grid", gridTemplateColumns: E.selectedIds.size ? "1fr auto" : "1fr", gap: 8 }}>
      <div><Button data-act="generate-selected" busy={E.runBusy} disabled={!E.selectedIds.size || OFF("photos.generate")} onClick={gate("photos.generate", E.generateSelected)}>{E.runBusy ? "Generating…" : `Generate ${E.selectedIds.size || ""} Selected (${E.quality})`}</Button><Untested job="photos.generate" /></div>
      {E.selectedIds.size > 0 && <Button kind="grey" onClick={() => E.setSelectedIds(new Set())}>Clear</Button>}
    </div>
  );
  return (
    <Sheet open={E.picking} onClose={() => E.setPicking(false)} title="Choose Products" detent="large" footer={footer}>
      <Segmented label="View" options={[["recent", "Recent"], ["", "Browse Categories"]]} value={recent ? "recent" : ""} onChange={(v) => E.setPickFilter(v)} />
      <Search value={E.pickSearch} onChange={E.setPickSearch} placeholder="Search products by name or barcode" />
      <Group footer={`${count}${E.selectedIds.size ? ` · ${E.selectedIds.size} selected` : ""}. Each batch caps at 200; for a big run, select in groups.`}>
        {!recent && <PickerRow label="Category" title="Category" value={E.pickFilter} onChange={E.setPickFilter} options={cats} search />}
        <SwitchRow title="Include Already-Done Products" sub="re-generate" on={E.includeDone} onChange={(v) => { E.setIncludeDone(v); E.setSelectedIds(new Set()); }} />
        {E.pickList.length > 0 && <Row title={`Select All ${Math.min(E.pickList.length, E.PICK_CAP)}`} button onClick={E.selectAllShown} />}
      </Group>
      {recent && (E.pickList.length === 0
        ? <State icon="sparkle" title="No Recent Uploads" text={E.pickSearch.trim() ? `Nothing in the last ${RECENT_DAYS} days matches that search.` : `Nothing uploaded in the last ${RECENT_DAYS} days${!E.includeDone ? " that isn't already done. Switch on Include Already-Done to see everything" : ""}.`} />
        : E.recentGroups.map((g) => <RecentDay key={g.day} g={g} E={E} />))}
      {!recent && (shown.length === 0
        ? <State icon="search" title={(E.pickSearch.trim() || E.pickFilter) ? "No Results" : "All Done"} text={(E.pickSearch.trim() || E.pickFilter) ? "No products match these filters (those products may have no source photo, or are already done)." : "All products already generated."} />
        : <Group footer={E.pickList.length > E.PICK_RENDER_CAP ? `Showing first ${E.PICK_RENDER_CAP} of ${E.pickList.length}. Narrow with a subcategory or search. Select All still takes up to ${E.PICK_CAP}.` : null}>
          {shown.map((p) => <CheckRow key={p.id} title={p.name} on={E.selectedIds.has(p.id)} onChange={() => E.toggleSel(p.id)} />)}
        </Group>)}
    </Sheet>
  );
}
function RecentDay({ g, E }) {
  const now = serverNowMs();
  return (
    <Group header={`${dayLabel(g.day, saDay(now), saDay(now - 864e5))} · ${g.items.length}`}>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, 92px)", justifyContent: "space-between", gap: 8, padding: "10px var(--m-side)" }}>
        {g.items.map((p) => {
          const on = E.selectedIds.has(p.id);
          return (
            <button key={p.id} type="button" className="nx-live" aria-pressed={on} aria-label={p.name} onClick={() => E.toggleSel(p.id)} style={{ display: "grid", gap: 4, textAlign: "left", minWidth: 0 }}>
              <span style={{ position: "relative", display: "block" }}>
                <ProductPic product={p} size={92} radius={10} />
                <Icon name="check" size={22} className="nx-amber" style={{ position: "absolute", top: 4, right: 4, visibility: on ? "visible" : "hidden" }} />
              </span>
              <span className="nx-t-c1 nx-clip">{p.name}</span>
            </button>
          );
        })}
      </div>
    </Group>
  );
}

/** Regenerate options for one photo (RegenerateModal): mounted only while it is open, so its choices start afresh each time. */
function RegenerateSheet({ E, byId }) {
  const row = E.regenFor;
  return (
    <Sheet open={!!row} onClose={() => E.setRegenFor(null)} title="Regenerate" detent="large" label="Regenerate options">
      {row && <RegenerateBody key={row.id} row={row} E={E} product={byId.get(row.id)} />}
    </Sheet>
  );
}
function RegenerateBody({ row, E, product }) {
  const onClose = () => E.setRegenFor(null);
  // What today's screen hands the popup (App.jsx, AdminReviewPhotosTab's drawing): close, keep first if asked, then regenerate.
  const onSubmit = async (opts) => { const r = E.regenFor; E.setRegenFor(null); if (opts.keepFirst) await E.keepExtra(r); E.regenerate(r, opts); };
  const R = useRegenerateEngine({ row, quality: E.quality, house: E.house, product, extraCount: E.galleryOf(row.id).length, onClose, onSubmit });
  return (
    <>
      <Group>
        <Row icon={null} title={row.name || "(no name)"} right={<Photo src={row.proposedUrl} size={54} radius={10} />} />
      </Group>
      {!E.house
        ? <Group header="Choose AI">{R.ENGINES.map(([v, label, hint]) => <Row key={v} title={label} sub={hint} check={R.engine === v} onClick={() => R.setEngine(v)} />)}</Group>
        : <Group footer="Re-shot in the Marathon scene using the Style Kit references (about $0.14 an image)."><Row title="House Style · Nano Banana Pro" /></Group>}
      {E.house && R.isSneaker && (
        <Group header="Box Photo" footer={R.boxErr ? <Warn text={R.boxErr} /> : R.boxUrl ? "This box shot is sent with the re-shoot so the AI reproduces the real box." : "No box photo yet: the AI will render this model's retail box from its knowledge. Add a real shot for an exact match."}>
          <Row title={R.boxBusy ? "Uploading…" : R.boxUrl ? "Replace Box Photo" : "Add Box Photo"} button sub={untested("photos.box-photo")} disabled={R.boxBusy || !product?.id || OFF("photos.box-photo")} right={<Photo src={R.boxUrl} size={44} icon="box" radius={8} />} onClick={gate("photos.box-photo", () => R.boxFileRef.current?.click())} />
          <input ref={R.boxFileRef} type="file" accept="image/*" hidden onChange={gate("photos.box-photo", R.handleBoxFile)} />
        </Group>
      )}
      <Group header="What Needs Fixing?">
        <div style={{ display: "flex", flexWrap: "wrap", gap: 8, padding: "10px var(--m-side)" }}>
          {FIX_PRESETS.map(([label, instr]) => {
            const on = R.note.includes(instr), fits = fixFits(R.note, instr);
            return <button key={label} type="button" className={on ? "nx-cap nx-cap--tint" : "nx-cap nx-cap--grey"} aria-pressed={on} disabled={!fits} title={fits ? undefined : `No room left: the instruction is capped at ${NOTE_MAX} characters.`} onClick={() => R.toggle(instr)}>{label}</button>;
          })}
        </div>
      </Group>
      <Group>
        <TextArea label="Comment" placeholder="Tell the AI exactly what to change" value={R.note} onChange={(t) => R.setNote(t.slice(0, NOTE_MAX))} max={NOTE_MAX} rows={2} />
        <CheckRow title="Keep the current photo as an extra angle first" sub={`Saves it onto the product (no extra cost) so this re-shoot can't lose it${R.extraCount ? ` · ${R.extraCount} already kept` : ""}.`} on={R.keepFirst} onChange={R.setKeepFirst} />
      </Group>
      <div style={{ padding: "4px var(--m-side) 16px" }}>
        <Button data-act="regenerate-go" disabled={OFF("photos.regenerate")} onClick={gate("photos.regenerate", () => onSubmit({ engine: E.house ? "auto" : R.engine, note: R.note, keepFirst: R.keepFirst }))}>{E.house ? "Regenerate in House Style" : `Regenerate at ${E.quality}`}</Button>
        <Untested job="photos.regenerate" />
      </div>
    </>
  );
}

/** The photo stages sheet (StageAsk): drawn here from the request the old hook made; its logic is StageAsk.engine.jsx. */
/** `job`: the write switch key its Generate asks (Photo Studio: photos.generate; New Arrivals passes arrivals.generate). */
export function StageSheet({ req, job = "photos.generate" }) {
  return (
    <Sheet open={!!req} onClose={() => req?.props.onDone(null)} title="Photo Stages" detent="content" label="Photo stages">
      {req && <StageBody key={req.key} {...req.props} job={job} />}
    </Sheet>
  );
}
function StageBody(props) {
  const S = useStageSheetEngine(props), nav = useNav(), app = useRoot();
  const { name, need, concrete, photoroom, count: batch = 1, onDone, job } = props;
  const openStyles = () => { onDone(null); if (SCREENS["products.settings.styles"] && app?.access?.canOpen("products.settings.styles")) nav.push("products.settings.styles", { house: "concrete" }); };
  return (
    <>
      {name && <div className="nx-t-sub nx-l2 nx-clip" style={{ padding: "0 var(--m-side) 8px" }}>{name}</div>}
      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: 8, padding: "0 var(--m-side)" }}>
        {TILE_ORDER.map((stage) => {
          const pr = PHOTOROOM_STAGES.includes(stage), locked = pr && (!photoroom || S.connected !== true), n = S.numbers[stage] || null;
          const hint = !pr ? null : !photoroom ? "New Arrivals items only" : S.connected === undefined ? "Checking…" : S.connected ? null : "Not connected";
          return (
            <button key={stage} type="button" className="nx-btn nx-btn--grey" data-act={`stage-${stage}`} aria-pressed={!!n} disabled={locked}
              aria-label={`${STAGE_LABEL[stage]}${n ? `, step ${n}` : ", off"}${hint ? `, ${hint}` : ""}`}
              onClick={() => { if (photoroom) S.change((c) => S.tapTile(c, stage)); }}
              style={{ height: 92, display: "grid", placeItems: "center", gap: 2, padding: 6, whiteSpace: "normal" }}>
              <span className={n ? "nx-t-t3 nx-amber" : "nx-t-t3 nx-l3"}>{n || "–"}</span>
              <span className="nx-t-fn" style={{ fontWeight: 600 }}>{TILE_LABEL[stage]}</span>
              {hint && <span className="nx-t-c1 nx-yellow">{hint}</span>}
            </button>
          );
        })}
      </div>
      {photoroom && S.connected === false && <div className="nx-note nx-t-fn nx-l2" data-why="photoroom">Photoroom tiles cannot be chosen: no Photoroom key is connected.</div>}
      <Group header={`${TILE_LABEL[STAGE_GEMINI]}: House Style`}
        footer={S.noPlates ? "Concrete has no approved plate yet. Upload Concrete references first on House Styles." : S.needBlock || null}>
        <div style={{ padding: "8px var(--m-side)" }}>
          <Segmented label="House style" options={LOOKS.filter((l) => concrete || l === "marathon").map((l) => [l, LOOK_LABEL[l]])} value={S.style}
            onChange={(l) => { if (!(l === "concrete" && (S.concreteBlocked || S.checkingPlates))) S.setStyle(l); }} />
          {/* Today the blocked choice is greyed; until Segmented can grey one option, say why in words beside it. */}
          {concrete && (S.checkingPlates || S.concreteBlocked) && <div className="nx-t-fn nx-l2" data-why="concrete">{S.checkingPlates ? "Concrete: checking its plates…" : "Concrete cannot be chosen: no approved plate for this product yet."}</div>}
        </div>
        {(S.noPlates || (S.needBlock && need !== "footwear" && PLATE_LABEL[need])) && <Row title="Open House Styles" button onClick={openStyles} />}
      </Group>
      {S.connected === true && (
        <Group header="Photoroom" footer={S.usage ? `This month: ${[S.modes?.trial || S.usage.trial > 0 ? `${S.usage.trial.toLocaleString("en-ZA")} of ${(S.usage.trialLimit || TRIAL_MONTHLY_LIMIT).toLocaleString("en-ZA")} free` : null, S.modes?.live || S.usage.live > 0 ? `${S.usage.live.toLocaleString("en-ZA")} paid` : null].filter(Boolean).join(" · ")}` : null}>
          {S.modes?.trial && S.modes?.live && <div style={{ padding: "8px var(--m-side)" }}>
            <Segmented label="Photoroom key" options={PHOTOROOM_MODES.map((m) => [m, m === MODE_TRIAL ? "Free Key" : "Paid Key"])} value={S.mode} onChange={(m) => { if (S.modes?.[m]) S.change((c) => setMode(c, m)); }} />
          </div>}
        </Group>
      )}
      <Group footer={S.trialRun && S.watermarkStays ? <Warn text="Photoroom's free key prints its watermark on the photo. Put Gemini after it and Gemini removes it." /> : null}>
        <Row title={S.count ? S.summary : "Tap a tile to turn it on"} />
      </Group>
      <div style={{ padding: "4px var(--m-side) 16px" }}>
        <Button data-act="stage-go" disabled={!S.canGo || OFF(job)} onClick={gate(job, S.go)}>{S.waiting ? "Checking Photoroom…" : batch > 1 ? `Generate ${batch}` : "Generate"}</Button>
        <Untested job={job} />
      </div>
    </>
  );
}
