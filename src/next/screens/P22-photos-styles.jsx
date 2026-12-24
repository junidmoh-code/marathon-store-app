// House Styles (S145-REDESIGN, P22). Today: #house-styles (HouseStylesPage, with its Slot and the Concrete plates), the owner only.
// Every call (houseStyles, concretePlates) is the old code's, lifted word for word into the .engine.jsx files; this file only draws.
// PAID: "Make plate", "Remake", "Upload: …" (a plate) and "Make test photo" each start Gemini calls, exactly as today, after the same questions.
import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { HOUSE_LABEL, GROUP_LABEL, HOUSE_SHOPS } from "../../components/houseStyles/HouseStylesPage.jsx";
import { PLATES_OF, useHouseSlotEngine } from "../../components/houseStyles/HouseStylesPage.engine.jsx";
import { PLATE_UPLOAD, PLATE_COST, zar, useConcretePlatesEngine } from "../../components/concrete/ConcretePlates.engine.jsx";
import { PLATE_LABEL } from "../../utils/genLook";
import { useRoot } from "../engine";
import { useNav } from "../nav";
import { CheckRow, CurrentAppRow, TextArea } from "../parts";
import { Alert, Button, Cover, Group, IconButton, Page, Row, Segmented, SkeletonRows, State, Warn } from "../kit";
import { useStyles } from "../hosts/P22-photos.jsx";
import { useHouseStyle, savePrompt, addRefs, deleteRef, queueGeneration, approveImage, rejectImage } from "../../components/concrete/houseStyleStore";
import { STATUS, MODELS, DEFAULT_MODEL, DEFAULT_PROMPT, estimateUsd, money, subjectUrls } from "../../utils/concreteHouseStyle";
import { isConcreteProduct } from "../../utils/concreteListing";
import { enterConcrete } from "./P22-photos-target";
import { JOBS, NOT_TESTED, Untested, anyOff, gate, mayWrite, untested } from "./P22-photos-live";
import { PLATES_INTRO, modelOptions, ORIGINAL_KEPT, GENERATED } from "./P22-photos-more";
const no = (job) => !mayWrite(job);
const PLATE_JOBS = JOBS.filter((j) => j.startsWith("plates."));

// Words only: the old page's "for later" note, which is not exported.

const LATER = new Set(["bags", "caps", "accessories", "footwear"]);
const isLater = (house, group) => LATER.has(group) && !(house === "concrete" && PLATES_OF[group]);
const thumbs = { display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(92px, 1fr))", gap: 6, padding: "10px var(--m-side)" };

export function HouseStyles({ house: asked }) {
  const app = useRoot(), E = useStyles(), front = useNav().tab === "products";
  // Opened for Concrete (the stage sheet's "Open House Styles"): as #house-styles/concrete does today.
  const setHouse = E?.setHouse;
  useEffect(() => { if (asked === "concrete" && setHouse) setHouse("concrete"); }, [asked, setHouse]);
  if (app && !app.isSuperAdmin) return <Page title="House Styles"><State icon="warning" title="Owner Only" text="Only the owner can change the house styles." /></Page>;
  if (!E) return <Page title="House Styles"><SkeletonRows n={4} photo={0} /></Page>;
  const c = E.confirm, off = anyOff(...JOBS.filter((j) => /^(styles|plates|housestyle)\./.test(j)));
  const under = <Segmented label="House" options={[["marathon", HOUSE_LABEL.marathon], ["concrete", HOUSE_LABEL.concrete]]} value={E.house} onChange={E.setHouse} />;
  return (
    <Page title="House Styles" under={under}>
      {off && <div style={{ padding: "0 var(--m-side) 10px" }}><Warn text={`${NOT_TESTED}. Uploads, notes and plates stay off here until this screen's same-writes test passes.`} /></div>}
      <CurrentAppRow screen="products.settings.styles" may={[!off]} />
      <Group footer={E.house === "marathon"
        ? "Marathon's house style is exactly as it is now. The photos here are kept for reference and do not change how Marathon photos are made."
        : "Concrete never generates a background: every Concrete photo is a fixed plate made once from your photo, and only the product changes. Clothing: tap \"Single piece (pink pants on the post)\" and \"Two-piece set (black tracksuit on the T-bar)\". Bags: tap \"Bag on the plinth\". Caps, beanies and other accessories stand on that plinth too until they have their own. Each upload makes the plate and one test photo straight away; approve the plate when it looks right."}>
        <Row title={HOUSE_LABEL[E.house]} sub={HOUSE_SHOPS[E.house]} />
      </Group>
      {E.error ? <State icon="warning" title="House Styles Did Not Load" text={E.error} action={{ text: "Try Again", onClick: E.load }} />
        : !E.data ? <SkeletonRows n={4} photo={0} />
        : E.groups.map((g) => (
          <React.Fragment key={`${E.house}-${g}`}>
            <Slot house={E.house} group={g} slot={E.data.styles[E.house][g]} busy={E.busy} setBusy={E.setBusy} onChanged={E.load} onMakePlate={(which, ref) => E.setConfirm({ which, ref })} />
            {E.house === "concrete" && PLATES_OF[g] && front && (
              <Plates off={anyOff(...PLATE_JOBS)} only={PLATES_OF[g]} reloadKey={E.plateKey} onRefsChanged={E.load} note={E.plateMsg && PLATES_OF[g].includes(E.plateMsg.which) ? E.plateMsg.text : null} />
            )}
          </React.Fragment>
        ))}
      {E.house === "concrete" && front && <HouseStylePanel products={app?.products || []} />}
      <Alert open={!!c} title={c ? `Make ${PLATE_LABEL[c.which]} from this photo?` : ""}
        message={c ? `One Gemini call (about R4) removes the ${c.which === "bag" ? "bag and keeps the plinth and the wall" : `garment and keeps the stand and ${c.which === "set" ? "both hangers" : "the hanger"}`}, then one test photo is made on it (about R4). The new plate waits for your approval; nothing uses it until you approve it.` : ""}
        buttons={[{ text: "Cancel", onClick: () => E.setConfirm(null) }, { text: mayWrite("plates.make") ? "Make Plate" : NOT_TESTED, bold: true, disabled: no("plates.make"), onClick: gate("plates.make", () => { const x = c; E.setConfirm(null); E.makePlate(x); }) }]} />
    </Page>
  );
}

/** One group of one house: its photos, upload, scene note. */
export function Slot(props) {
  const S = useHouseSlotEngine(props);
  const { house, group, slot, busy } = props;
  const later = isLater(house, group) && !slot.refs.length ? (house === "concrete" && (group === "caps" || group === "accessories") ? " · uses PLATE-BAG until its own" : " · for later") : "";
  return (
    <Group header={`${GROUP_LABEL[group]} · ${slot.refs.length} photo${slot.refs.length === 1 ? "" : "s"}${later}`} footer={S.msg}>
      <Row title="Upload Photos" button sub={untested("styles.upload")} disabled={busy || no("styles.upload")} data-act={`upload-${house}-${group}`} onClick={gate("styles.upload", () => S.fileRef.current?.click())} />
      <input ref={S.fileRef} type="file" accept="image/*" multiple hidden onChange={(e) => { if (no("styles.upload")) return; const f = e.target.files; if (f && f.length) S.upload([...f]); e.target.value = ""; }} />
      {slot.refs.length > 0 && (
        <div style={thumbs}>
          {slot.refs.map((r, i) => (
            <button key={r.id} type="button" className="nx-ph nx-live" aria-label={`Open ${GROUP_LABEL[group]} reference ${i + 1}`} onClick={() => S.setView(r)} style={{ width: "100%", height: "auto", aspectRatio: "3 / 4", borderRadius: 8 }}>
              <img src={r.url} alt="" loading="lazy" data-ref-photo="" style={{ width: "100%", height: "100%", objectFit: "contain" }} />
            </button>
          ))}
        </div>
      )}
      <div onBlur={gate("styles.note", S.saveNote)}>
        <TextArea label="Scene note" value={S.note} onChange={S.setNote} rows={2} max={600} disabled={busy || no("styles.note")}
          placeholder={group === "clothing" && S.plateSlot ? "e.g. concrete wall, black stand, wooden hangers, soft daylight from the left" : group === "bags" && S.plateSlot ? "e.g. raw concrete cube plinth, grey concrete wall, soft even light" : "a short description of the scene"} />
        <Untested job="styles.note" />
      </div>
      <Cover open={!!S.view} onClose={() => S.setView(null)} title={GROUP_LABEL[group]}>
        {S.view && <div style={{ display: "grid", gap: 12, padding: "0 var(--m-side) 24px" }}>
          <img src={S.view.url} alt="" style={{ width: "100%", maxHeight: "62vh", objectFit: "contain", borderRadius: 10 }} />
          {S.plates.map((w) => <Button key={w} disabled={busy || no("plates.make")} data-act={`make-plate-${w}`} onClick={gate("plates.make", () => { const r = S.view; S.setView(null); props.onMakePlate(w, r); })}>Make {PLATE_LABEL[w]} from This</Button>)}
          {S.plates.length > 0 && <Untested job="plates.make" />}
          <Button kind="red" disabled={busy || no("styles.delete")} data-act="delete-reference" onClick={gate("styles.delete", () => S.del(S.view))}>Delete Photo</Button>
          <Untested job="styles.delete" />
        </div>}
      </Cover>
    </Group>
  );
}

/** The Concrete plates of one group (ConcretePlates). Mounted only while the Products tab is in front: it reads on opening and every 10 s while a plate is being made. */
export function Plates({ off, only, reloadKey, onRefsChanged, note }) {
  const P = useConcretePlatesEngine({ reloadKey, only, onRefsChanged });
  return (
    <>
      <Group header="Concrete Plates" footer={note || P.msg || PLATES_INTRO}>
        {!P.plates && !P.msg && <SkeletonRows n={1} photo={0} />}
      </Group>
      {P.keys.map((w) => <PlateCard key={w} which={w} p={P.plates[w]} busy={P.busy} onAct={(a) => { if (no(`plates.${a.action}`)) return; P.act(a); }} />)}
    </>
  );
}

/** Where the product goes, drawn over the plate on screen only (never in a photo). */
function PlateImage({ plate, which }) {
  const boxes = which === "set" ? (plate.spec?.items || []) : plate.spec?.box ? [plate.spec.box] : [];
  return (
    <span style={{ position: "relative", display: "block", borderRadius: 8, overflow: "hidden" }}>
      <img src={plate.url} alt="" loading="lazy" style={{ width: "100%", display: "block" }} />
      {boxes.map((b, i) => <span key={i} aria-hidden="true" style={{ position: "absolute", left: `${b.left * 100}%`, top: `${b.top * 100}%`, width: `${(b.right - b.left) * 100}%`, height: `${(b.bottom - b.top) * 100}%`, border: "2px dashed var(--m-accent)", boxSizing: "border-box" }} />)}
    </span>
  );
}
const Empty = ({ text }) => <span className="nx-ph nx-t-fn nx-l2" style={{ width: "100%", height: "auto", aspectRatio: "3 / 4", padding: 8, textAlign: "center" }}>{text}</span>;

function PlateCard({ which, p, busy, onAct }) {
  const fileRef = useRef(null); const [remake, setRemake] = useState(false);
  const hasSource = !!(p.draft?.sourceUrl || p.approved?.sourceUrl), making = !!p.making || busy === which, off = !!busy || making;
  const makingText = p.making?.what === "test" ? "Making the test photo… about a minute" : "Making the plate… about a minute";
  const up = PLATE_UPLOAD[which], t = p.draft?.test || null, stands = which === "bag";
  const pair = { display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8, padding: "10px var(--m-side)" };
  return (
    <Group header={`${p.label} · ${p.what} · from ${p.from}`}
      footer={p.draft ? `${which === "set" ? "The dashed boxes show where the top and the bottom will hang" : stands ? "The dashed box shows where the product stands (its bottom line is the plinth top)" : "The dashed box shows where the garment will hang"}: ${p.draft.specSource === "measured" ? `measured from where the ${stands ? "bag stood" : "garment hung"} in your photo.` : "the default place (your photo could not be measured): check it."} Check the ${stands ? "plinth and wall are" : `stand and ${which === "set" ? "both hangers are" : "the hanger is"}`} exactly as in your photo and nothing of the ${stands ? "bag" : "garment"} is left.${p.approved ? " The approved plate stays in use until you approve this one." : ""}`
        : up ? "Uploading makes the plate and one test photo on it straight away (two Gemini calls, about R8). Nothing uses it until you approve it." : null}>
      {up && <Row title={`Upload: ${up.label}`} button sub={untested("plates.upload")} disabled={off || no("plates.upload")} data-act={`upload-plate-${which}`} onClick={gate("plates.upload", () => fileRef.current?.click())} />}
      {up && <input ref={fileRef} type="file" accept="image/*" hidden onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) onAct({ action: "upload", which, file: f }); }} />}
      {p.draft ? (
        <div style={pair}>
          <span><PlateImage plate={p.draft} which={which} /><span className="nx-t-fn nx-yellow">New plate, awaiting your approval{p.draft.costZar ? ` · ${zar(p.draft.costZar)}` : ""}</span></span>
          <span>{t && t.url ? <img src={t.url} alt="" loading="lazy" style={{ width: "100%", display: "block", borderRadius: 8 }} /> : <Empty text={making ? makingText : t && t.error ? `The test photo failed: ${t.error}` : "No test photo yet"} />}
            <span className="nx-t-fn nx-l2">{t ? `Test: ${t.name || t.pid}${t.costZar ? ` · ${zar(t.costZar)}` : ""}` : "Test photo"}</span></span>
        </div>
      ) : (
        <div style={pair}>
          <span>{p.approved ? <PlateImage plate={p.approved} which={which} /> : <Empty text={`No plate approved yet. Concrete photos ${stands ? "of bags, caps and accessories" : "of this kind"} are refused until one is.`} />}
            <span className={p.approved ? "nx-t-fn nx-green" : "nx-t-fn nx-l2"}>{p.approved ? "Approved, in use" : "Approved"}</span></span>
          <span>{p.approved?.test?.url ? <img src={p.approved.test.url} alt="" loading="lazy" style={{ width: "100%", display: "block", borderRadius: 8 }} /> : <Empty text={making ? makingText : "No new plate waiting"} />}
            <span className="nx-t-fn nx-l2">{p.approved?.test?.url ? `Its test: ${p.approved.test.name || p.approved.test.pid}` : "New plate"}</span></span>
        </div>
      )}
      {p.draft && <Row title="Approve Plate" button sub={untested("plates.approve")} disabled={off || no("plates.approve")} data-act={`approve-${which}`} onClick={() => onAct({ action: "approve", which, version: p.draft.version })} />}
      {hasSource && <Row title="Remake" button sub={untested("plates.make")} disabled={off || no("plates.make")} data-act={`remake-${which}`} onClick={() => setRemake(true)} />}
      {p.draft && (!t || !t.url) && <Row title="Make Test Photo (about R4)" button sub={untested("plates.test")} disabled={off || no("plates.test")} data-act={`test-${which}`} onClick={() => onAct({ action: "test", which, version: p.draft.version })} />}
      {p.draft && <Row title="Discard" red sub={untested("plates.discard")} disabled={off || no("plates.discard")} data-act={`discard-${which}`} onClick={() => onAct({ action: "discard", which, version: p.draft.version })} />}
      <Alert open={remake} title={`Remake ${p.label}?`}
        message={`Gemini makes the plate again from the same photo (${PLATE_COST}) and then one test photo on it (one more call, about R4). The new plate waits here for your approval; ${p.approved ? "the approved plate stays in use until then." : "nothing uses it until you approve it."}`}
        buttons={[{ text: "Cancel", onClick: () => setRemake(false) }, { text: mayWrite("plates.make") ? "Remake" : NOT_TESTED, bold: true, disabled: no("plates.make"), onClick: gate("plates.make", () => { setRemake(false); onAct({ action: "make", which }); }) }]} />
    </Group>
  );
}

// ─── Concrete House Style (HouseStylePanel, today inside Publishing > Concrete) ───────────────────────────────
// Every read and save is houseStyleStore's, called with the old panel's arguments. Closed, it reads nothing (as today:
// the "House Style" button opens it). Open, it draws the plates again at its top, as today's panel does.
// Approve: approveImage refuses unless the publishing target is Concrete; see P22-photos-target.js.
const STATUS_LABEL = { queued: "queued", running: "generating…", awaiting_approval: "awaiting approval", approved: "approved", rejected: "rejected", failed: "FAILED — flagged" };

export function HouseStylePanel({ products: all }) {
  const [open, setOpen] = useState(false);
  if (!open) return <Group><Row title="Concrete House Style" sub="Reference photos, AI studio photos, approvals" chevron data-act="open-house-style" onClick={() => setOpen(true)} /></Group>;
  return <HouseStyleOpen all={all} onClose={() => setOpen(false)} />;
}

function HouseStyleOpen({ all, onClose }) {
  // The target: remembered on opening, Concrete while open, the remembered one put back on closing (P22-photos-target.js).
  const [targetBusy, setTargetBusy] = useState(null);
  useLayoutEffect(() => { const t = enterConcrete(); setTargetBusy(t.busy); return t.restore; }, []);
  const products = useMemo(() => all.filter(isConcreteProduct), [all]);
  const { cfg, jobs, error } = useHouseStyle(true);
  const [draft, setDraft] = useState(null), [model, setModel] = useState(null), [msg, setMsg] = useState(null), [busy, setBusy] = useState(false);
  const [sel, setSel] = useState(() => new Set()), [confirm, setConfirm] = useState(null);
  const fileRef = useRef(null);
  const refs = useMemo(() => Object.entries(cfg?.refs || {}).sort(([, a], [, b]) => (b.addedAt || 0) - (a.addedAt || 0)), [cfg]);
  const awaiting = useMemo(() => products.filter((p) => jobs[p.id]?.status === STATUS.AWAITING), [products, jobs]);
  const spent = useMemo(() => Object.values(jobs).reduce((n, j) => n + (Number(j?.costUsd) || 0), 0), [jobs]);
  const est = estimateUsd({ model: model ?? cfg?.model });
  // The old panel's three actions, word for word.
  const upload = async (files) => {
    const list = [...files].filter((f) => f.type.startsWith("image/") || /\.(heic|jpe?g|png|webp)$/i.test(f.name));
    if (!list.length) return;
    setBusy(true); setMsg(`Uploading ${list.length}…`);
    const r = await addRefs(list, (n) => setMsg(`Uploaded ${n}/${list.length}…`));
    setBusy(false);
    const bad = r.filter((x) => !x.ok);
    setMsg(bad.length ? bad.map((b) => b.message).join(" · ") : `${r.length} reference photo${r.length === 1 ? "" : "s"} added.`);
  };
  const runQueue = async (pids) => {
    setBusy(true);
    const r = await queueGeneration(pids, { ...cfg, model: model ?? cfg?.model ?? DEFAULT_MODEL });
    setBusy(false); setConfirm(null);
    setMsg(r.ok ? `${r.count} queued — the Mac mini generates them (about a minute each).` : r.message);
    if (r.ok) setSel(new Set());
  };
  const act = async (fn, ...a) => { setBusy(true); const r = await fn(...a); setBusy(false); if (!r.ok) setMsg(r.message); };
  const save = async () => { const r = await savePrompt(draft ?? cfg?.prompt ?? DEFAULT_PROMPT, model ?? cfg?.model ?? DEFAULT_MODEL); setMsg(r.ok ? "Saved." : r.message); if (r.ok) { setDraft(null); setModel(null); } };
  const off = (job) => busy || no(job), chosen = model ?? cfg?.model ?? DEFAULT_MODEL;
  const square = { width: "100%", height: "auto", aspectRatio: "1 / 1", borderRadius: 8 };
  return (
    <>
      <Group header={`Concrete House Style · spent so far ${money(spent)}`} footer={error ? <Warn text={error} /> : targetBusy ? <Warn text={targetBusy} /> : msg}>
        <Row title="Close House Style" button data-act="close-house-style" onClick={onClose} />
      </Group>
      {/* 0. The fixed Concrete plates, as today's open panel draws <ConcretePlates /> (all plates, no props): its one
          concretePlates "get" on opening is today's. Same lifted engine; every plate button stays off on its plates.* key. */}
      <Plates off={anyOff(...PLATE_JOBS)} />
      <Group header={`Reference Photos (${refs.length})`} footer={refs.length ? "The newest 6 are sent as the style." : "Tap Add Photos. The newest 6 are sent as the style."}>
        <Row title="Add Photos" button sub={untested("housestyle.refs-add")} disabled={off("housestyle.refs-add")} data-act="add-style-refs" onClick={gate("housestyle.refs-add", () => fileRef.current?.click())} />
        <input ref={fileRef} type="file" accept="image/*" multiple hidden onChange={(e) => { if (no("housestyle.refs-add")) return; upload(e.target.files); e.target.value = ""; }} />
        {refs.length > 0 && <div style={thumbs}>{refs.map(([id, r]) => (
          <span key={id} style={{ display: "grid", gap: 2, justifyItems: "center" }}>
            <span className="nx-ph" style={square}><img src={r.url} alt="" loading="lazy" data-ref-photo="" style={{ width: "100%", height: "100%", objectFit: "contain" }} /></span>
            <IconButton icon="close" label="Delete reference" disabled={off("housestyle.ref-delete")} onClick={gate("housestyle.ref-delete", () => act(deleteRef, id, r))} /><Untested job="housestyle.ref-delete" />
          </span>
        ))}</div>}
      </Group>
      <Group header="House-Style Prompt">
        <TextArea label="Prompt" value={draft ?? cfg?.prompt ?? DEFAULT_PROMPT} onChange={setDraft} rows={6} maxRows={14} disabled={no("housestyle.prompt-save")} />
        <Untested job="housestyle.prompt-save" />
        <div style={{ padding: "8px var(--m-side)" }}>
          <Segmented label="Model" options={modelOptions(MODELS, money)} value={chosen} onChange={setModel} />
        </div>
        <Row title="Save" button sub={untested("housestyle.prompt-save")} disabled={off("housestyle.prompt-save") || (draft === null && model === null)} data-act="save-house-style" onClick={gate("housestyle.prompt-save", save)} />
      </Group>
      <Group header={`Generate Studio Photos · ≈ ${money(est)} per image`}
        footer={!products.length ? "No products are marked for Concrete yet (Product Admin → All products)." : null}>
        <Row title="Select All Without One" button onClick={() => setSel(new Set(products.filter((p) => !jobs[p.id] || jobs[p.id].status === STATUS.REJECTED || jobs[p.id].status === STATUS.FAILED).map((p) => p.id)))} />
        <Row title={`Generate ${sel.size || ""}`.trim()} button sub={untested("housestyle.generate")} disabled={!sel.size || off("housestyle.generate")} data-act="house-style-generate" onClick={gate("housestyle.generate", () => setConfirm({ pids: [...sel] }))} />
        {products.slice(0, 300).map((p) => {
          const j = jobs[p.id], busyRow = j && (j.status === STATUS.QUEUED || j.status === STATUS.RUNNING);
          return <CheckRow key={p.id} title={p.name || p.id} on={sel.has(p.id)} disabled={busyRow || !subjectUrls(p).length}
            value={j ? `${STATUS_LABEL[j.status] || j.status}${j.costUsd ? ` · ${money(j.costUsd)}` : ""}` : null}
            onChange={() => setSel((s) => { const n = new Set(s); n.has(p.id) ? n.delete(p.id) : n.add(p.id); return n; })} />;
        })}
      </Group>
      {awaiting.length > 0 && <Group header={`Awaiting Approval (${awaiting.length})`} footer="Nothing is published until you approve.">{null}</Group>}
      {awaiting.map((p) => {
        const j = jobs[p.id];
        return (
          <Group key={p.id} header={`${p.name} · ${money(j.costUsd)} · ${j.model}`}>
            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8, padding: "10px var(--m-side)" }}>
              <span><span className="nx-ph" style={square}><img src={j.subjectUrl || p.photoUrl} alt="original" loading="lazy" style={{ width: "100%", height: "100%", objectFit: "contain" }} /></span><span className="nx-t-fn nx-l2">{ORIGINAL_KEPT}</span></span>
              <span><span className="nx-ph" style={square}><img src={j.url} alt="generated" loading="lazy" style={{ width: "100%", height: "100%", objectFit: "contain" }} /></span><span className="nx-t-fn nx-l2">{GENERATED}</span></span>
            </div>
            <Row title="Approve" button sub={untested("housestyle.approve")} disabled={off("housestyle.approve") || !!targetBusy} data-act="house-style-approve" onClick={gate("housestyle.approve", () => act(approveImage, p.id, j, p))} />
            <Row title="Regenerate" button sub={untested("housestyle.generate")} disabled={off("housestyle.generate")} data-act="house-style-regenerate" onClick={gate("housestyle.generate", () => setConfirm({ pids: [p.id] }))} />
            <Row title="Reject" red sub={untested("housestyle.reject")} disabled={off("housestyle.reject")} data-act="house-style-reject" onClick={gate("housestyle.reject", () => act(rejectImage, p.id, j.url))} />
          </Group>
        );
      })}
      <Alert open={!!confirm} title={confirm ? `Generate ${confirm.pids.length} image${confirm.pids.length === 1 ? "" : "s"}?` : ""}
        message={confirm ? `Estimated total ${money(est * confirm.pids.length)} (${money(est)} each, paid Gemini generation). Each image waits for your approval before it is used.` : ""}
        buttons={[{ text: "Cancel", disabled: busy, onClick: () => setConfirm(null) }, { text: no("housestyle.generate") ? NOT_TESTED : busy ? "Queuing…" : `Spend ≈ ${confirm ? money(est * confirm.pids.length) : ""}`, bold: true, disabled: off("housestyle.generate"), onClick: gate("housestyle.generate", () => runQueue(confirm.pids)) }]} />
    </>
  );
}
