// ─── ONE PRODUCT AS THE ONLINE SHOP SHOWS IT (S145-REDESIGN, P23, lines C323-C326, C331) ───
// Today: ShopifyProductPage with its MediaStrip, opened from the publishing list (#shopify/{pid}).
// The page's state and every gate before a write (useShopifyProductPageEngine) and the photo set's
// uploads and edits (useMediaStripEngine) are the old code, lifted word for word. The node and the
// fold-back of every committed write (applyWrite) come from the list's engine in the host, as today.
// The writes named here are the same calls with the same arguments the old page's buttons make.
import React, { useEffect, useRef } from "react";
import { CONDITIONS, OFFERED_CONDITIONS, pendingProposal, proposalApplyBlocker } from "../../components/shopify/shopifyPublishCore";
import { applyNameProposal, dismissNameProposal, setCondition, setDesiredState, setRrpDiscount } from "../../components/shopify/shopifyPublishStore";
import { publicFacts, useShopifyProductPageEngine } from "../../components/shopify/ShopifyProductPage.engine.jsx";
import { PHASE_TEXT, fmtBytes, fmtDuration, shopifyLine, useMediaStripEngine } from "../../components/shopify/MediaStrip.engine.jsx";
import { RRP_DISCOUNT_CHOICES, rrpDiscountPctOf, rrpPreview } from "../../utils/shopifyRrp";
import { Alert, Button, Group, Page, Photo, Row, Shelf, SkeletonRows, State, SwitchRow } from "../kit";
import { useNav } from "../nav";
import { StudioCard, mayStudio } from "./P23-publish-studio";
import { CurrentAppRow, Field } from "../parts";
import { replaceWarning, studioSaves } from "./P23-publish-studio-use";
import { useFront, usePublishTabs, usePublishView } from "../hosts/P23-publish.jsx";
import { holdTarget } from "../../components/shopify/publishTarget.js";
import { NOT_TESTED, gate as guard, mayWrite } from "./P23-publish.jsx";
import { AdminLinkRow, MediaBadges, ShopifyLineRow } from "./P23-publish-more.jsx";

const untested = (k) => (mayWrite(k) ? undefined : NOT_TESTED);
const DETAIL_JOBS = ["cancel-publish", "publish", "media", "off-to-rename", "save-name", "use-name", "keep-name", "condition", "rrp", "switch-on", "switch-off"];

const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const money = (price) => (price > 0 ? `R ${price.toFixed(2)}` : "No price set");
/** The grade as the record has it, read ONCE for both the Condition group and the Description hint, so the two never
 *  disagree. Set only when it is one of today's grades (the same test as the description: CONDITIONS). */
export function gradeNow(node) {
  const c = node?.condition;
  if (CONDITIONS.includes(c)) return { set: true, text: c };
  if (c) return { set: false, text: `“${c}” is not one of the grades, so nothing is chosen yet. Tap the grade below to set it.` };
  return { set: false, text: "No grade is chosen yet: the grade below is an option, not the product's grade. Tap it to set it." };
}

/** C331: before the product's publishing record is in hand. */
export function PublishDetail({ pid }) {
  const V = usePublishView(), nav = useNav();
  const p = V?.productById.get(pid);
  // Today's readiness gate (ShopifyPublishView, "nodeReady"): the record, or knowing there is none.
  const ready = !!V && !!V.keys && !!p && (!V.keys.has(pid) || V.nodes[pid] !== undefined);
  if (!ready) {
    const problem = V?.loadError ? `The online shop list did not load: ${V.loadError}` : V?.sectionError;
    const gone = V?.keys && V.productById.size > 0 && !p;   // as today: only once the catalogue is in hand
    return (
      <Page title="Online Product" large={false}>
        {gone ? <State icon="box" title="This Product Is No Longer Here" text="It may have been removed in another place." action={{ text: "Back to the List", onClick: () => nav.pop() }} />
          : problem ? <State icon="warning" title="This Product Did Not Load" text={problem} action={{ text: "Back to the List", onClick: () => nav.pop() }} />
          : <SkeletonRows n={6} photo={84} />}
      </Page>
    );
  }
  return <Product key={pid} V={V} p={p} node={V.nodes[pid] || null} onBack={() => nav.pop()} />;
}

function Product({ V, p, node, onBack }) {
  const P = useShopifyProductPageEngine({ product: p, node, onBack, onChanged: V.applyWrite });
  const M = useMediaStripEngine({ product: p, node, onChanged: V.applyWrite });
  const done = (res) => V.applyWrite(p.id, res.node);
  // Every write first points the browser's one publish target at THIS screen's store (hosts/P23-publish.jsx,
  // aimAt). Refused while other work holds it: the old words, nothing written.
  const T = usePublishTabs();
  const go = (fn) => (...a) => { const no = T?.aim(); if (no) { P.setError(no); return undefined; } return fn(...a); };
  const run = go(P.run), write = go(M.write), approve = go(P.approve), onPicked = guard("media", go(M.onPicked));
  const goLiveJob = P.isLive ? "switch-on" : "publish";
  // Any write or upload of this page on its way holds the engine on a tab switch, and holds the target
  // on this store, so an upload that commits later cannot land in the other store's node.
  const writing = !!(P.busy || M.busy || M.uploading), holdPage = V.holdPage;
  useEffect(() => { holdPage?.(p.id, writing); }, [holdPage, p.id, writing]);
  useEffect(() => () => holdPage?.(p.id, false), [holdPage, p.id]);
  useEffect(() => (writing ? holdTarget() : undefined), [writing]);
  // Brought to the front (opened, or its tab chosen again): this screen's store again.
  const front = useFront("products.publish.detail");
  useEffect(() => { if (front) T?.aim(); }, [front, T?.aim]);   // eslint-disable-line react-hooks/exhaustive-deps
  const proposal = pendingProposal(node), gate = proposal ? proposalApplyBlocker(node) : null, conf = Number(proposal?.identity?.confidence);
  const facts = P.confirming ? publicFacts(p, node, P.dialogName) : null;
  const sel = M.selected, i = M.i, isVideo = sel?.type === "video";
  const grade = gradeNow(node);   // one reading for Condition and Description
  // AI Studio's save (studio.use, off until tested): today's handlers, made from THIS drawing's M, with the
  // guards from S145L's review (P23-publish-studio-use.js). The store is the one this product was opened from.
  const storeLoaded = useRef(T?.tab).current, storeNow = useRef(); storeNow.current = T?.tab;
  const studioHold = useRef(false);
  const studio = studioSaves({ M, product: p, storeNow: () => storeNow.current, storeLoaded, aim: T?.aim, holdRef: studioHold });

  const error = P.error && <div className="nx-t-fn nx-red" role="alert" data-testid="page-error" style={{ fontWeight: 600 }}>{P.error}</div>;
  const footer = !P.isLive && (
    <div className="nx-foot">
      {error}
      {P.pending
        ? <><div className="nx-t-fn nx-amber">Saved. Waiting for the reconciler run to send it to Shopify.</div>
          <Button kind="grey" data-act="cancel-publish" disabled={P.busy || !mayWrite("cancel-publish")} onClick={guard("cancel-publish", () => run(() => setDesiredState(p.id, node, "off", { reasonCode: "publish_cancelled", detail: "the pending publish was cancelled from the product page" }), done))}>{mayWrite("cancel-publish") ? "Cancel Publish" : NOT_TESTED}</Button></>
        : <Button data-act="publish" busy={P.busy} disabled={!P.verdict.ok || !mayWrite("publish")} onClick={guard("publish", P.requestPublish)}>{mayWrite("publish") ? "Publish" : NOT_TESTED}</Button>}
    </div>
  );

  return (
    <>
      <Page title="Online Product" large={false} footer={footer}>
        <CurrentAppRow screen="products.publish" may={[...DETAIL_JOBS.map((j) => mayWrite(j)), ...(M.canGenerate ? ["studio.generate", "studio.use"].map((j) => mayStudio(j)) : [])]} />
        <div style={{ padding: "8px var(--m-side) 16px", display: "grid", gap: 4 }}>
          <h1 className="nx-t-t2" style={{ margin: 0, overflowWrap: "anywhere" }}>{node?.cleanName || P.effective.name || p.name}</h1>
          <span className="nx-t-fn nx-l2">In the shop system: {p.name}</span>
          <span className="nx-t-fn nx-l2 nx-num">{money(P.price)} · {plural(P.photoList.photos.length, "photo")}{P.videoCount > 0 ? ` · ${plural(P.videoCount, "video")}` : ""}</span>
        </div>

        {/* C323: photos and videos, first = what customers see */}
        <Group header="Photos and Videos" footer={<>{plural(M.items.length, "item")} · {plural(M.photoCount, "photo")} · {plural(M.items.length - M.photoCount, "video")}. {M.live ? "Live on the shop: changes reach Shopify by themselves at the next sync, within a few minutes." : "Goes to Shopify, in this order, when the product is published."}{M.uploading ? " Keep this page open until uploads finish." : ""}</>}>
          {M.items.length > 0 && <div style={{ padding: "12px 0" }}><Shelf size={84} items={M.items.map((m, k) => {
            const video = m.type === "video", src = video ? (m.posterUrl || node?.mediaShopify?.[m.id]?.previewUrl || null) : m.url, tooBig = video && shopifyLine(m, node).tooBig;
            return { key: m.id, label: `${video ? "Video" : "Photo"} ${k + 1}${k === 0 ? ", primary" : ""}${tooBig ? ", not on Shopify" : ""}${M.sel === k ? ", selected" : ""}`,
              onClick: () => M.setSel(M.sel === k ? null : k),
              node: <span style={{ display: "block", opacity: M.sel !== null && M.sel !== k ? 0.45 : 1 }}><Photo src={src} size={84} icon={video ? "camera" : "photos"}><MediaBadges item={m} index={k} line={video ? shopifyLine(m, node) : null} /></Photo></span> };
          })} /></div>}
          <Row icon="photos" title="Add From Gallery" button disabled={M.busy || !mayWrite("media")} sub={untested("media")} data-act="gallery" onClick={guard("media", () => M.galleryRef.current?.click())} />
          <Row icon="camera" title="Take Photo" button disabled={M.busy || !mayWrite("media")} sub={untested("media")} onClick={guard("media", () => M.photoCamRef.current?.click())} />
          <Row icon="camera" title="Record Video" button disabled={M.busy || !mayWrite("media")} sub={untested("media")} onClick={guard("media", () => M.videoCamRef.current?.click())} />
          {M.queue.map((r) => {
            const pct = r.total ? Math.floor((100 * (r.done || 0)) / r.total) : null;
            return <Row key={r.key} title={r.label} sub={<span className={r.phase === "failed" ? "nx-red" : r.phase === "done" ? "nx-green" : undefined}>{r.phase === "failed" ? r.error : PHASE_TEXT[r.phase] || r.phase}{["uploading", "hashing", "paused"].includes(r.phase) && pct != null ? ` ${pct}%` : ""}</span>}
              right={r.cancel && r.phase !== "done" ? <button type="button" className="nx-cap nx-cap--grey" onClick={() => r.cancel()}>Cancel</button>
                : r.phase === "failed" ? <button type="button" className="nx-cap nx-cap--grey" onClick={() => M.setQueue((q) => q.filter((x) => x.key !== r.key))}>OK</button> : null} />;
          })}
        </Group>
        <input ref={M.galleryRef} type="file" accept="image/*,video/*" multiple onChange={onPicked} hidden />
        <input ref={M.photoCamRef} type="file" accept="image/*" capture="environment" onChange={onPicked} hidden />
        <input ref={M.videoCamRef} type="file" accept="video/*" capture="environment" onChange={onPicked} hidden />
        {(M.note || M.err) && <p className={`nx-t-fn ${M.err ? "nx-red" : "nx-green"}`} role="status" style={{ margin: "-16px var(--m-side) 20px", fontWeight: 600 }}>{M.err || M.note}</p>}

        {sel && (
          <Group header={`${isVideo ? "Video" : "Photo"} ${i + 1} of ${M.items.length}${i === 0 ? ", the Primary Photo" : ""}`}
            footer={[i === 0 ? "The grid tile and the app photo." : "", !M.rem && M.photoCount <= 1 && !isVideo ? "This is the only photo: add another before removing it. A product always has a photo first." : ""].filter(Boolean).join(" ")}>
            {isVideo && <video key={sel.id} className="nx-hero" src={sel.url} poster={sel.posterUrl || node?.mediaShopify?.[sel.id]?.previewUrl || undefined} preload="none" controls playsInline />}
            {isVideo && (sel.bytes || sel.width || sel.durationMs) ? <Row title="Video" value={[sel.bytes ? fmtBytes(sel.bytes) : "", sel.width ? `${sel.width}×${sel.height}` : "", sel.durationMs ? fmtDuration(sel.durationMs) : ""].filter(Boolean).join(" · ")} /> : null}
            <ShopifyLineRow line={M.line} />
            <Row title="Move Left" button data-act="move-left" sub={untested("media")} disabled={M.busy || !M.back || !mayWrite("media")} onClick={guard("media", () => write(M.back, () => M.setSel(i - 1)))} />
            <Row title="Move Right" button data-act="move-right" sub={untested("media")} disabled={M.busy || !M.fwd || !mayWrite("media")} onClick={guard("media", () => write(M.fwd, () => M.setSel(i + 1)))} />
            {!isVideo && <Row title="Make Primary" button data-act="primary" sub={untested("media")} disabled={M.busy || !M.prim || !mayWrite("media")} onClick={guard("media", () => write(M.prim, () => M.setSel(0)))} />}
            <Row title="Remove…" red data-act="remove" sub={untested("media")} disabled={M.busy || !M.rem || !mayWrite("media")} onClick={guard("media", () => M.setConfirmRemove(true))} />
          </Group>
        )}
        {sel && !isVideo && M.canGenerate && <StudioCard key={`${p.id}-${sel.id}`} product={p} node={node} sourceUrl={sel.url} photoCount={M.items.length} isPrimary={i === 0} busy={M.busy || M.uploading}
          onReplace={studio.onReplace} onAdd={studio.onAdd} replaceWarn={replaceWarning({ isPrimary: i === 0, store: storeLoaded, live: P.isLive })} />}

        {/* C324, C325: the listing name */}
        <Group header="Listing Name" footer={P.nameLocked ? "The listing is on. It has to come off the shop to be renamed. The reconciler sends the name again at the next turn-on." : P.nameSaved ? "Name saved. This is what the online shop shows." : "What the online shop shows."}>
          <Field value={P.draft} disabled={P.busy || P.nameLocked} data-testid="listing-name"
            placeholder={P.effective.needsAI ? `Needs a name: ${P.effective.reason}` : "Cleaned listing name"}
            onChange={(t) => { P.setDraft(t); if (P.error) P.setError(null); }} onEnter={guard("save-name", () => approve())}
            error={!P.verdict.ok && P.draft !== "" ? P.verdict.problems.join(" · ") : null} />
          {P.nameLocked
            ? <Row title="Take It Off the Shop to Rename" button data-act="off-to-rename" sub={untested("off-to-rename")} disabled={P.busy || !mayWrite("off-to-rename")} onClick={guard("off-to-rename", () => run(() => setDesiredState(p.id, node, "off", { reasonCode: "off_to_rename", detail: "switched off from the product page so its listing name could be changed" }), done))} />
            : P.needsSave && P.verdict.ok ? <Row title="Save Name" button data-act="save-name" sub={untested("save-name")} disabled={P.busy || !mayWrite("save-name")} onClick={guard("save-name", approve)} /> : null}
        </Group>
        {proposal && (
          <Group header="Suggested From the Photo" footer={proposal.identity?.text ? `The model thinks this is ${proposal.identity.text}${Number.isFinite(conf) ? `, ${Math.round(conf * 100)}% sure` : ""}. That is a guess for searching in the shop only; it never goes on the online shop.` : undefined}>
            <Row title={<span style={{ overflowWrap: "anywhere" }}>{proposal.name}</span>} sub={`Now: ${proposal.previousName ? `“${proposal.previousName}”` : "no listing name yet"}`} />
            {!gate.ok && <Row title={<span className="nx-red nx-t-sub">{gate.reason}</span>} />}
            <Row title="Use This Name" button data-act="use-name" sub={untested("use-name")} disabled={P.busy || !gate.ok || !mayWrite("use-name")} onClick={guard("use-name", () => run(() => applyNameProposal(p.id, node, proposal.proposedAt), (res) => { P.setDraft(res.node?.cleanName || P.draft); done(res); }))} />
            <Row title="Keep the Old One" button data-act="keep-name" sub={untested("keep-name")} disabled={P.busy || !mayWrite("keep-name")} onClick={guard("keep-name", () => run(() => dismissNameProposal(p.id, node, proposal.proposedAt), done))} />
          </Group>
        )}

        <Group header="Condition" footer={P.nameLocked ? "The listing is on. Switch it off to change the condition." : "Sets the grade in the description."}>
          {!grade.set && <Row data-act="grade-now" title={<span className="nx-amber nx-t-sub">{grade.text}</span>} />}
          {OFFERED_CONDITIONS.map((c) => <Row key={c} title={c} check={node?.condition === c} data-act="condition" sub={untested("condition")} disabled={P.busy || P.nameLocked || !mayWrite("condition")} onClick={guard("condition", () => run(() => setCondition(p.id, node, c), done))} />)}
        </Group>

        <Group header="RRP on the Website" footer={P.price > 0 ? (node?.state ? "Struck through above the price. Shown on Shopify only: the till price never changes. The website updates within a few minutes." : "Available once the product is in publishing.") : undefined}>
          {P.price > 0
            ? <>{RRP_DISCOUNT_CHOICES.map((pct) => <Row key={pct} title={`${pct}% Off`} check={rrpDiscountPctOf(node) === pct} data-act={`rrp-${pct}`} sub={untested("rrp")} disabled={P.busy || !node?.state || !mayWrite("rrp")} onClick={guard("rrp", () => run(() => setRrpDiscount(p.id, node, pct), done))} />)}
              <Row title="Shown as" value={rrpPreview(P.price, rrpDiscountPctOf(node))?.label} /></>
            : <Row title="No price set" sub="No RRP is shown on the website." />}
        </Group>

        <Group header="Description" footer="Exactly as it will appear on Shopify.">
          {P.descriptionHtml
            // The template the reconciler pushes (publishShared.js): fixed words and the escaped condition, no typed html.
            ? <div className="nx-t-sub nx-l2" style={{ padding: "12px 16px" }} dangerouslySetInnerHTML={{ __html: P.descriptionHtml }} />
            : <Row data-act="description-none" title={<span className="nx-l2 nx-t-sub">{grade.set ? "The description is made from the grade." : "No description yet: it is made from the grade, and no grade is chosen. Set it under Condition."}</span>} />}
        </Group>

        <Group header="On the Shop" footer={P.isLive ? error : undefined}>
          {P.blocked && <Row title={<span className="nx-red" style={{ fontWeight: 600 }}>Blocked: {P.blocked}</span>} sub="Fix the reason above, then publish again. Publishing clears the block, and the reconciler checks everything again before anything goes public." />}
          {P.staleNote && <Row title={<span className="nx-t-sub nx-l2">{P.staleNote}</span>} />}
          {P.isLive && <Row title={P.on ? (node?.liveAt ? `Went live ${new Date(node.liveAt).toLocaleDateString()}` : "Live") : (P.offStory?.text || "On Shopify, not published")} />}
          {P.isLive && !P.on && P.offStory?.renamedSince && <Row title={<span className="nx-green" style={{ fontWeight: 600 }}>The new name is saved. This is ready to go back on the shop.</span>} />}
          {P.isLive && <SwitchRow title="On the Online Shop" sub={P.pending ? "Saved. Waiting for the reconciler run to update Shopify." : untested(P.on ? "switch-off" : "switch-on")} on={P.on} disabled={P.busy || P.pending || !mayWrite(P.on ? "switch-off" : "switch-on")}
            onChange={(v) => (!mayWrite(v ? "switch-on" : "switch-off") ? undefined : v ? go(P.requestSwitchOn)() : run(() => setDesiredState(p.id, node, "off", { reasonCode: "switched_off", detail: "switched off with the On/Off control on the product page" }), done))} />}
          {!P.isLive && <Row title="State" value={P.pending ? "Publishing…" : P.state === "blocked" ? "Blocked" : P.state === "approved" ? "Approved" : "Awaiting Review"} />}
          <AdminLinkRow live={P.isLive} url={node?.adminUrl} />
        </Group>
      </Page>

      {/* C326: the one confirmation, as today: Cancel first, nothing goes public without a deliberate tap */}
      <Alert open={!!P.confirming} title="Put on the Public Online Shop?"
        message={facts && <span style={{ display: "grid", gap: 6 }} data-testid="publish-facts">
          <b className="nx-t-h" style={{ overflowWrap: "anywhere" }}>{facts.name}</b>
          <span>{facts.condition || "No condition set"}</span>
          <span className="nx-num">{facts.price} · {plural(facts.photoCount, "photo")}</span>
          <span>This makes the product publicly visible on the online store, under exactly the name above. Check the name once more: it is what the compliance rules protect.</span>
        </span>}
        buttons={[{ text: "Cancel", onClick: () => P.setConfirming(null), disabled: P.busy }, { text: !mayWrite(goLiveJob) ? NOT_TESTED : P.busy ? "Saving…" : "Put It Live", bold: true, disabled: P.busy || !mayWrite(goLiveJob), onClick: guard(goLiveJob, go(P.confirmGoLive)) }]} />
      <Alert open={!!(M.confirmRemove && sel)} title={`Remove This ${isVideo ? "Video" : "Photo"} From the Shop?`} message={i === 0 ? "The next photo becomes the primary photo." : undefined}
        buttons={[{ text: "Keep", onClick: () => M.setConfirmRemove(false) }, { text: mayWrite("media") ? "Remove" : NOT_TESTED, red: true, disabled: M.busy || !mayWrite("media"), onClick: guard("media", () => write(M.rem, () => M.setSel(null))) }]} />
    </>
  );
}
