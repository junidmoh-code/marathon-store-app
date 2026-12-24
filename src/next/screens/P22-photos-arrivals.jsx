// ─── NEW ARRIVALS (S145-REDESIGN, P22, lines C307-C310) ───
// Today: NewArrivalsScreen (components/newArrivals/NewArrivalsScreen.jsx), #new-arrivals. The list per tab
// and group, prices, approve, skip and its undo, love, use this one, the method, feedback, generate, the pause
// switches and Post all approved are the old code, lifted word for word (useNewArrivalsEngine); this file
// only draws it, with the kit. Reads and writes go only through today's `newArrivalsApi`.
//
// WRITES (Junid, 22:55): every button that writes is OFF with "Not tested yet" until its same-writes test AND
// review pass (src/next/writes.js). Twice over: the handler starts with mayWrite(job), and the api handed
// to the engine refuses a write whose job has not passed.
// OPENING WRITES TOO: the list callable (newArrivalsList → listLive) may repair index entries on the server.
// So while "arrivals.open" has not passed, the engine is not mounted at all and the screen offers today's
// screen instead ("Open in the Current App"), as before.
import React, { useEffect, useMemo, useState } from "react";
import { Button, Cover, Group, IconButton, Page, Photo, Row, Segmented, Shelf, SkeletonRows, State, ToastView } from "../kit";
import { Field, useNewRowsTap } from "../parts";
import { useNav, useScreen } from "../nav";
import { openOldApp } from "../registry";
import { writeSwitch } from "../writes";
import { newArrivalsApi } from "../../components/newArrivals/newArrivalsApi";
import { useNewArrivalsEngine, PAUSE_SWITCHES } from "../../components/newArrivals/NewArrivalsScreen.engine.jsx";
import { STAGE_SHORT } from "../../../functions/lib/photo-stages.mjs";
import { hasBoxTools } from "../../../functions/lib/box-kinds.mjs";
import { StageSheet } from "./P22-photos.jsx";
import {
  TABS, GROUPS, REJECT_CHIPS, priceText, sizesText, statusLine, destinationLines, actionsFor, whenText, shopifyNameLine, needsStockPrice, PRICE_TABS,
  priceField, changedPrices, generationsOf, costText, totalCostText, spentText, canPick, currentGenId, stockText, isGroupTab, groupLabel, genCode,
  canLove, isLoved, canHow, THOUGHTS_LABEL, HOW_NONE_TEXT, methodMadeText, METHOD_TABS, METHOD_CHOICES, effectiveChoice, madeTag, howLabel,
  isGenerating, uploadedText, receiveText, planLine, sourceUrlOf, stageStripOf, failedStagesOf, viewerPhotosOf,
} from "../../components/newArrivals/newArrivalsView";

// Passed same-writes tests and reviews, by name (none yet).
export const PASSED = {};
export const mayWrite = writeSwitch(PASSED);
export const NOT_TESTED = "Not tested yet";
const off = (job) => (mayWrite(job) ? undefined : NOT_TESTED);
/** A handler that does nothing unless its job has passed. */
const guard = (job, fn) => (...a) => { if (!mayWrite(job) || !fn) return undefined; return fn(...a); };

// Today's api, with every write refusing until its job has passed (reads untouched).
const WRITE_JOBS = {
  approve: "arrivals.approve", useCurrent: "arrivals.usecurrent", unapprove: "arrivals.unapprove", skip: "arrivals.skip", restore: "arrivals.undo",
  reject: "arrivals.reject", select: "arrivals.pick", love: "arrivals.love", method: "arrivals.method", savePrices: "arrivals.prices",
  pause: "arrivals.pause", generate: "arrivals.generate", boxFind: "arrivals.box",
};
const refused = () => Promise.reject(Object.assign(new Error(NOT_TESTED), { code: "failed-precondition" }));
export function gatedApi(api) {
  const out = { ...api };
  for (const [name, job] of Object.entries(WRITE_JOBS)) if (typeof api[name] === "function") out[name] = (...a) => (mayWrite(job) ? api[name](...a) : refused());
  // Post all: the preview is a dry run (nothing sent), the real one posts to the groups.
  if (typeof api.postAll === "function") out.postAll = (o = {}) => (mayWrite(o.dryRun === false ? "arrivals.post" : "arrivals.preview") ? api.postAll(o) : refused());
  return out;
}

export function NewArrivals({ api = newArrivalsApi, initialTab = "new", storage }) {
  const nav = useNav(), scr = useScreen();
  if (!mayWrite("arrivals.open")) {
    return (
      <Page title="New Arrivals">
        <State icon="photos" title="Opens in the Current App for Now"
          text={`Opening New Arrivals asks the server for the list, and that can save small repairs. ${NOT_TESTED}: until that is proven to save exactly what today's screen saves, New Arrivals opens in the current app.`}
          action={{ text: "Open in the Current App", onClick: () => openOldApp("products.arrivals", "#new-arrivals") }}
          second={scr?.canBack ? { text: "Back", onClick: () => nav.pop() } : undefined} />
      </Page>
    );
  }
  return <Arrivals api={api} initialTab={initialTab} storage={storage} />;
}

function Arrivals({ api: raw, initialTab, storage }) {
  const nav = useNav();
  const api = useMemo(() => gatedApi(raw), [raw]);
  const E = useNewArrivalsEngine({ api, onExit: () => nav.pop(), initialTab, ...(storage !== undefined ? { storage } : {}) });
  const { tab, group, data, live, toasts, undo, list, lookSheet, onStepGroup, refreshing, refreshNow, loadingMore, loadMore, h, plan, planBusy, onPreview, onPostAll, onUndo, undoOne, pauseBusy, onPause, items, stats } = E;
  const showNew = useNewRowsTap(list.newCount, list.showNew);
  const [viewer, setViewer] = useState(null);   // { photos: [{ url, label }], start, title }

  const under = (
    <>
      <Segmented label="Which list" value={tab} onChange={E.setTab} options={TABS.map((t) => [t.key, t.label, Number.isFinite(data.tabCounts[t.key]) ? data.tabCounts[t.key] : undefined])} />
      {isGroupTab(tab) && (
        <Segmented label="Which group" value={group} onChange={(k) => { const i = GROUPS.findIndex((g) => g.key === k), j = GROUPS.findIndex((g) => g.key === group); if (i !== j) onStepGroup(i > j ? 1 : -1); }}
          options={GROUPS.map((g) => [g.key, g.label, g.key === group ? (data.groupCounts ? data.groupCounts[group] : data.items ? data.total : undefined) : data.groupCounts?.[g.key]])} />
      )}
    </>
  );
  const last = toasts[toasts.length - 1];
  const toast = undo ? { text: undo.text, icon: "info", action: { text: "Undo", onClick: guard("arrivals.undo", onUndo) } } : last ? { text: last.text, icon: "info" } : null;

  return (
    <>
      <Page title="New Arrivals" under={under} trail={<Button kind="plain" data-act="refresh" disabled={refreshing} onClick={refreshNow}>Refresh</Button>}
        footer={list.newCount > 0 ? <div className="nx-foot"><Button kind="tint" data-act="show-new" onClick={showNew}>{list.newCount} New, Tap to Show</Button></div> : undefined}>
        <Group footer={spentText(stats) || undefined}>
          {data.pause && PAUSE_SWITCHES.map((sw) => {
            const paused = data.pause[sw.key] === true;
            return data.canPause
              ? <Row key={sw.key} title={`${sw.label}: ${paused ? "Paused" : "On"}`} sub={off("arrivals.pause")} button role="switch" aria-checked={!paused} aria-label={`${sw.label}: ${paused ? "resume" : "pause"}`}
                value={paused ? "Switch On" : "Pause"} data-act={`pause-${sw.key}`} disabled={pauseBusy === sw.key || !mayWrite("arrivals.pause")} onClick={guard("arrivals.pause", () => onPause(sw.key, !paused))} />
              : <Row key={sw.key} title={sw.label} value={paused ? "Paused" : "On"} />;
          })}
        </Group>
        {tab === "new" && data.windowDays && (
          <p className="nx-t-fn nx-l2 nx-note" data-testid="window-line">
            Uploaded in the last {data.windowDays} days{data.receiveWindowDays ? `, or received at Central in the last ${data.receiveWindowDays} days` : ""} (plus older items with a photo waiting for you), in stock, newest first{data.noStockPrice ? ` · ${data.noStockPrice[group] || 0} with no stock price` : ""}.
          </p>
        )}
        {tab === "approved" && (
          <Group header="Post All Approved" footer={data.postAll?.block || (plan ? `${plan.dryRun ? "Preview, nothing sent:" : "Sent to the Mac mini:"} ${plan.photos} photo(s) in ${plan.posts?.length || 0} post(s). Footwear first, then clothing.` : undefined)}>
            <Row title="Post All Approved" sub={off("arrivals.post")} button data-act="post-all" disabled={!!data.postAll?.block || planBusy || !data.canPause || !mayWrite("arrivals.post")} onClick={guard("arrivals.post", onPostAll)} />
            <Row title="Preview Posts" sub={off("arrivals.preview")} button data-act="post-preview" disabled={planBusy || !mayWrite("arrivals.preview")} onClick={guard("arrivals.preview", onPreview)} />
            {plan && (plan.posts || []).map((p, i) => <Row key={i} title={planLine(p)} />)}
            {plan && (plan.skipped || []).length > 0 && <Row title={`Not in the plan: ${plan.skipped.length}`} sub={[...new Set(plan.skipped.map((x) => x.why))].join(", ")} />}
          </Group>
        )}
        {items === null ? <SkeletonRows n={4} photo={84} />
          : list.rows.length === 0 ? <State icon="photos" title={data.loadFailed ? "Could Not Load the List" : "Nothing Here"} text={data.loadFailed ? "Trying again by itself." : undefined} />
          : list.rows.map(({ item: it, ...row }) => (
            <Card key={it.pid} item={it} row={row} tab={tab} live={live[it.pid] || null} h={h} stats={stats} onView={setViewer}
              undo={row.done === "Skipped ✓" && undo?.entries?.some((e) => e.item.pid === it.pid) ? guard("arrivals.undo", () => undoOne(it.pid)) : null} />
          ))}
        {items && data.nextCursor && (
          <div className="nx-note"><Button kind="grey" data-act="more" busy={loadingMore} onClick={loadMore}>{`Load More (${items.length} of ${data.total ?? "?"} shown)`}</Button></div>
        )}
      </Page>
      <Viewer v={viewer} onClose={() => setViewer(null)} />
      <ToastView t={toast} onClose={() => (undo ? E.setUndo(null) : E.setToasts([]))} />
      <StageSheet req={lookSheet} job="arrivals.generate" />
    </>
  );
}

/** C310: one generation's photos, full screen, one at a time. */
function Viewer({ v, onClose }) {
  const [i, setI] = useState(0);
  const [at, setAt] = useState(null);
  if (v !== at) { setAt(v); setI(v ? Math.min(Math.max(0, v.start || 0), v.photos.length - 1) : 0); }
  const p = v?.photos[i];
  const n = v?.photos.length || 0;
  return (
    <Cover open={!!v} onClose={onClose} title={v?.title || "Photo"}>
      {p && (
        <>
          <div className="nx-hero" data-testid="photo-viewer"><Photo src={p.url} size="100%" icon="photos" /></div>
          <Group footer={[p.label, n > 1 ? `${i + 1} of ${n}` : null].filter(Boolean).join(" · ")}>
            {n > 1 && <Row title="Previous Photo" button data-act="viewer-prev" onClick={() => setI((x) => (x - 1 + n) % n)} />}
            {n > 1 && <Row title="Next Photo" button data-act="viewer-next" onClick={() => setI((x) => (x + 1) % n)} />}
          </Group>
        </>
      )}
    </Cover>
  );
}

/** "How Gemini did it", loaded once when opened (a read). */
function How({ pid, gen, loadHow }) {
  const [s, setS] = useState({ data: null, error: null });
  useEffect(() => {
    let on = true;
    loadHow(pid, gen.genId).then((data) => { if (on) setS({ data: data || { none: true }, error: null }); }, (e) => { if (on) setS({ data: null, error: e?.message || String(e) }); });
    return () => { on = false; };
  }, [pid, gen.genId, loadHow]);
  const { data, error } = s;
  const drafts = data && Array.isArray(data.drafts) ? data.drafts.filter((d) => d?.url) : [];
  return (
    <Group header={`${howLabel(gen)} · ${genCode(gen)}`} footer={data && !data.none && (data.method || data.model) ? [methodMadeText(data), data.model].filter(Boolean).join(" · ") : undefined}>
      {!data && !error && <Row title={<span className="nx-l2">Loading…</span>} />}
      {error && <Row title={`Couldn't load: ${error}`} />}
      {data?.none && <Row title={<span className="nx-l2">{HOW_NONE_TEXT}</span>} />}
      {data && !data.none && <Row title={data.thoughtsLabel || THOUGHTS_LABEL} sub={data.thoughts || "No summary was recorded."} data-testid="how-thoughts" />}
      {drafts.length > 0 && <Shelf size={66} items={drafts.map((d, k) => ({ key: d.url, label: `Draft ${k + 1}`, onClick: () => window.open(d.url, "_blank", "noreferrer"), node: <Photo src={d.url} size={66} icon="photos" /> }))} />}
    </Group>
  );
}

/** A strip of a chain's stage photos (each opens the viewer). */
function Stages({ photos, caption, onOpen }) {
  if (!photos || !photos.length) return null;
  return (
    <Group footer={caption}>
      <Shelf size={84} items={photos.map((s, k) => ({ key: `${s.stage}-${k}`, label: `${k + 1}. ${STAGE_SHORT[s.stage] || s.stage}${s.final ? ", the final photo" : ""}`, onClick: () => onOpen(k), node: <Photo src={s.url} size={84} icon="photos" /> }))} />
    </Group>
  );
}

/** The two price fields, pre-filled; only the fields changed are sent. */
function Prices({ item, onSave }) {
  const p = item.product || {};
  const [stock, setStock] = useState(priceField(p.stockPrice));
  const [retail, setRetail] = useState(priceField(p.retailPrice));
  useEffect(() => { setStock(priceField(p.stockPrice)); }, [p.stockPrice]);
  useEffect(() => { setRetail(priceField(p.retailPrice)); }, [p.retailPrice]);
  const drafts = changedPrices(p, stock, retail);
  const changed = Object.keys(drafts).length > 0;
  return (
    <Group header="Prices" footer="Stock price posts to the WhatsApp groups · retail is for the shops and the website">
      <div data-act="stock-price"><Field label="Stock Price (R)" inputMode="decimal" value={stock} onChange={setStock} data-testid="stock-price" /></div>
      <Field label="Retail Price (R)" inputMode="decimal" value={retail} onChange={setRetail} data-testid="retail-price" />
      <Row title="Save Prices" sub={off("arrivals.prices")} button data-act="save-prices" disabled={!changed || !mayWrite("arrivals.prices")} onClick={guard("arrivals.prices", () => onSave(item, drafts))} />
    </Group>
  );
}

/** C308 and C309: one item, its photos (or the photo being made), its prices and its actions. */
function Card({ item, row, tab, live, h, stats, onView, undo }) {
  const p = item.product || {};
  const acts = actionsFor(item);
  const [feedback, setFeedback] = useState(false);
  const [howOpen, setHowOpen] = useState(null);
  const hasPhotoNow = acts.approve;
  const elsewhere = tab === "new" && !live && isGenerating(item);
  const working = !!live || elsewhere;
  const gens = generationsOf(item);
  const mainId = currentGenId(item);
  const main = gens.find((g) => g.genId === mainId) || null;
  const mainUrl = tab !== "new" && item.useCurrentPhoto ? item.generatedUrl : main?.url || item.generatedUrl || (tab !== "new" ? p.photoUrl : null);
  const strip = live ? gens : gens.filter((g) => g !== main);
  const howGen = howOpen ? gens.find((g) => g.genId === howOpen) : null;
  const openGen = (g, start = null) => { const photos = viewerPhotosOf(g, (s) => STAGE_SHORT[s] || s); if (photos.length) onView({ photos, start: start == null ? photos.length - 1 : start, title: genCode(g) || whenText(g.at) }); };
  const failed = failedStagesOf(item);
  const total = totalCostText(item, stats);
  const draft = live ? live.drafts[live.drafts.length - 1] || null : null;
  const settled = row.done || (row.gone ? "Moved on" : null);
  const love = (g) => h.onLove && canLove(tab, g) && (
    <IconButton icon="heart" label={isLoved(g) ? "Unlove" : "Love"} aria-pressed={isLoved(g)} data-act="love" disabled={working || !mayWrite("arrivals.love")}
      // The heart sits on the "how it was made" row: its tap stops here, so it never opens that row (which loads newArrivalsHow), as today.
      onClick={(e) => { e?.stopPropagation?.(); guard("arrivals.love", () => h.onLove(item, g.genId, !isLoved(g)))(); }} />
  );
  const photos = [
    { key: "orig", label: "Original", url: sourceUrlOf(item), open: () => onView({ photos: [{ url: sourceUrlOf(item), label: "Original" }], start: 0, title: null }) },
    live ? { key: "live", label: draft ? `Draft ${live.drafts.length}, ${live.engine || "Gemini"} is still working` : "Generating…", url: draft, open: draft ? () => onView({ photos: [{ url: draft, label: "Draft" }], start: 0, title: null }) : () => {} }
      : { key: "main", label: tab === "new" ? "New photo" : "Photo", url: mainUrl, open: main && mainUrl === main.url ? () => openGen(main) : mainUrl ? () => onView({ photos: [{ url: mainUrl, label: "Photo" }], start: 0, title: null }) : () => {} },
  ];

  return (
    <div data-pid={item.pid} data-stable-key={row.key} data-stable-done={settled ? (row.done ? "done" : "gone") : undefined}>
      {settled && <Group><Row title={<b role="status" data-testid="stable-row-label">{settled}</b>} sub={undo ? off("arrivals.undo") : undefined}
        right={undo ? <Button kind="tint" data-act="undo-one" disabled={!mayWrite("arrivals.undo")} onClick={undo}>Undo</Button> : undefined} /></Group>}
      <div inert={settled ? "" : undefined} aria-hidden={settled ? "true" : undefined}>
        <Group header={[uploadedText(item.uploadedAt), receiveText(item.receive)].filter(Boolean).join(" · ") || undefined}>
          <Shelf size={120} items={photos.map((x) => ({ key: x.key, label: x.label, onClick: x.open, node: <Photo src={x.url} size={120} icon="photos" /> }))} />
          <Row title={p.name || item.name} sub={`Sizes ${sizesText(p.sizes)} · ${stockText(item)}`} />
          {shopifyNameLine(item) && tab === "done" && <Row title={shopifyNameLine(item)} />}
          {live && <Row title={<span data-testid="live-status">{live.status}</span>} sub={live.thoughts ? `${THOUGHTS_LABEL}: ${live.thoughts}` : undefined} />}
          {!live && main && <Row title={genCode(main) || "Photo"} sub={[madeTag(main), costText(main, stats)].filter(Boolean).join(" · ")} right={love(main)} />}
          {!live && main && h.loadHow && canHow(main) && <Row title={howOpen === main.genId ? "Hide" : howLabel(main)} button data-act="how" onClick={() => setHowOpen((c) => (c === main.genId ? null : main.genId))} />}
          {!live && main && item.sourceChanged && tab === "new" && <Row title={<span className="nx-l2">made from the old product photo</span>} />}
          {!live && main?.uncorrected?.url && <Row title={`Shoe and box placed on your fixed backdrop. This is ${main.provider === "openai" ? "OpenAI" : "Gemini"}'s photo before that.`} chevron
            right={<Photo src={main.uncorrected.url} size={40} icon="photos" />} onClick={() => onView({ photos: [{ url: main.uncorrected.url, label: "Before the backdrop" }], start: 0, title: null })} />}
          {!live && main?.note && <Row title={main.note} />}
          {tab === "approved" && <Row title={needsStockPrice(p) ? "No stock price" : `${priceText(p.stockPrice)} for the groups`} />}
          {tab === "approved" && h.onUnapprove && <Row title="Un-approve, Back to New" sub={off("arrivals.unapprove")} button data-act="unapprove" disabled={!mayWrite("arrivals.unapprove")} onClick={guard("arrivals.unapprove", () => h.onUnapprove(item))} />}
          {tab === "done" && <Row title={statusLine(item)} sub={[needsStockPrice(p) ? "No stock price" : `${priceText(p.stockPrice)} for the groups`, ...destinationLines(item)].join(" · ")} />}
          {elsewhere && <Row title="A photo is being made for this item. It will appear here in a minute." />}
          {tab === "new" && item.lastAttempt?.failed === true && !working && !hasPhotoNow && <Row title={statusLine(item)} />}
        </Group>
        {live && <Stages photos={live.stages} caption="Stages so far" onOpen={(k) => onView({ photos: (live.stages || []).map((x, j) => ({ url: x.url, label: `${j + 1}. ${STAGE_SHORT[x.stage] || x.stage}` })), start: k, title: "Stages so far" })} />}
        {!live && main && <Stages photos={stageStripOf(main)} caption={main.pipeline ? `Stages: ${main.pipeline}` : "Stages"} onOpen={(k) => openGen(main, k)} />}
        {!live && tab === "new" && failed && <Stages photos={failed.photos} caption={`${failed.reason}, made before that:`} onOpen={(k) => onView({ photos: failed.photos.map((s, j) => ({ url: s.url, label: `${j + 1}. ${STAGE_SHORT[s.stage] || s.stage}` })), start: k, title: "Before it failed" })} />}
        {howGen && h.loadHow && <How key={howGen.genId} pid={item.pid} gen={howGen} loadHow={h.loadHow} />}
        {strip.length > 0 && (
          <Group header="Earlier Photos" footer={gens.length > 1 && total ? `${gens.length} photos · ${total}` : undefined}>
            {strip.map((g) => (
              <React.Fragment key={g.genId}>
                <Row title={genCode(g) || whenText(g.at)} sub={[g.pipeline || null, costText(g, stats), tab === "new" && (item.staleGens || []).includes(g.genId) ? "made from the old product photo" : null].filter(Boolean).join(" · ")}
                  chevron data-act="gen-open" onClick={() => openGen(g)} right={<Photo src={g.url} size={44} icon="photos" />} />
                {(love(g) || (h.loadHow && canHow(g))) && <Row title={h.loadHow && canHow(g) ? (howOpen === g.genId ? "Hide" : howLabel(g)) : ""} button={!!(h.loadHow && canHow(g))}
                  onClick={h.loadHow && canHow(g) ? () => setHowOpen((c) => (c === g.genId ? null : g.genId)) : undefined} right={love(g)} />}
                {tab === "new" && h.onPick && canPick(item, g) && <Row title="Use This One" sub={off("arrivals.pick")} button data-act="use-this-one" disabled={working || !mayWrite("arrivals.pick")} onClick={guard("arrivals.pick", () => h.onPick(item, g.genId))} />}
              </React.Fragment>
            ))}
          </Group>
        )}
        {PRICE_TABS.includes(tab) && h.onSavePrices && <Prices item={item} onSave={h.onSavePrices} />}
        {tab === "new" && (
          <Group footer={acts.approveWhy || undefined}>
            <Row icon="sparkle" title={h.generationPaused ? "Generation Paused" : working ? "Generating…" : hasPhotoNow ? "Regenerate" : "Generate"} sub={off("arrivals.generate")} button data-act="generate"
              disabled={working || h.generationPaused || !mayWrite("arrivals.generate")} onClick={guard("arrivals.generate", () => h.onGenerate(item))} />
            {hasPhotoNow && <Row title="Approve" sub={off("arrivals.approve")} button data-act="approve" disabled={!acts.approveEnabled || !mayWrite("arrivals.approve")} onClick={guard("arrivals.approve", () => h.onApprove(item))} />}
            {acts.useCurrent && h.onUseCurrent && <Row title="Use Current Photo" sub={off("arrivals.usecurrent")} button data-act="use-current" disabled={!acts.useCurrentEnabled || !mayWrite("arrivals.usecurrent")} onClick={guard("arrivals.usecurrent", () => h.onUseCurrent(item))} />}
            <Row title="Skip" sub={off("arrivals.skip")} button data-act="skip" disabled={working || !mayWrite("arrivals.skip")} onClick={guard("arrivals.skip", () => h.onSkip(item))} />
          </Group>
        )}
        {/* FIND BOX + UPLOAD BOX: today's card has them on every product that is not clothing. The kit's box panel
            (P19-catalogue-box.jsx) is on P19's branch, not here yet; until it is, they are shown and off. */}
        {h.boxApi && hasBoxTools({ category: p.category, categoryKey: item.categoryKey || p.categoryKey, subcategory: p.subcategory, name: item.name || p.name }) && (
          <Group header="Box">
            <Row icon="search" title="Find Box" sub={NOT_TESTED} button data-act="findbox" disabled />
            <Row icon="photos" title="Upload Box" sub={NOT_TESTED} button data-act="box-upload" disabled />
          </Group>
        )}
        {METHOD_TABS.includes(tab) && h.onMethod && (
          <Group header="Next Photo" footer={off("arrivals.method")}>
            {METHOD_CHOICES.map((m) => {
              const on = effectiveChoice(item, h.defaultMethod) === m.key;
              return <Row key={m.key} title={m.label} check={on} role="radio" aria-checked={on} data-act="method" disabled={working || !mayWrite("arrivals.method")} onClick={guard("arrivals.method", () => { if (!working && !on) h.onMethod(item, m.key); })} />;
            })}
            {hasPhotoNow && !working && h.onReject && <Row title="Not Right?" button aria-expanded={feedback} data-act="not-right" onClick={() => setFeedback((v) => !v)} />}
            {feedback && hasPhotoNow && !working && REJECT_CHIPS.map((r) => <Row key={r} title={r} sub={off("arrivals.reject")} button data-act="reject" disabled={!mayWrite("arrivals.reject")} onClick={guard("arrivals.reject", () => { setFeedback(false); h.onReject(item, r); })} />)}
          </Group>
        )}
      </div>
    </div>
  );
}
