// House Styles (S145-REDESIGN, P22). Today: #house-styles (HouseStylesPage, with its Slot and the Concrete plates), the owner only.
// Every call (houseStyles, concretePlates) is the old code's, lifted word for word into the .engine.jsx files; this file only draws.
// PAID: "Make plate", "Remake", "Upload: …" (a plate) and "Make test photo" each start Gemini calls, exactly as today, after the same questions.
import React, { useEffect, useRef, useState } from "react";
import { HOUSE_LABEL, GROUP_LABEL, HOUSE_SHOPS } from "../../components/houseStyles/HouseStylesPage.jsx";
import { PLATES_OF, useHouseSlotEngine } from "../../components/houseStyles/HouseStylesPage.engine.jsx";
import { PLATE_UPLOAD, PLATE_COST, zar, useConcretePlatesEngine } from "../../components/concrete/ConcretePlates.engine.jsx";
import { PLATE_LABEL } from "../../utils/genLook";
import { useRoot } from "../engine";
import { useNav } from "../nav";
import { TextArea } from "../parts";
import { Alert, Button, Cover, Group, Page, Row, Segmented, SkeletonRows, State, Warn } from "../kit";
import { useStyles } from "../hosts/P22-photos.jsx";
import { NOT_TESTED, live } from "./P22-photos-live";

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
  const c = E.confirm, off = !live("products.settings.styles");
  const under = <Segmented label="House" options={[["marathon", HOUSE_LABEL.marathon], ["concrete", HOUSE_LABEL.concrete]]} value={E.house} onChange={E.setHouse} />;
  return (
    <Page title="House Styles" under={under}>
      {off && <div style={{ padding: "0 var(--m-side) 10px" }}><Warn text={`${NOT_TESTED}. Uploads, notes and plates stay off here until this screen's same-writes test passes.`} /></div>}
      <Group footer={E.house === "marathon"
        ? "Marathon's house style is exactly as it is now. The photos here are kept for reference and do not change how Marathon photos are made."
        : "Concrete never generates a background: every Concrete photo is a fixed plate made once from your photo, and only the product changes. Clothing: tap \"Single piece (pink pants on the post)\" and \"Two-piece set (black tracksuit on the T-bar)\". Bags: tap \"Bag on the plinth\". Caps, beanies and other accessories stand on that plinth too until they have their own. Each upload makes the plate and one test photo straight away; approve the plate when it looks right."}>
        <Row title={HOUSE_LABEL[E.house]} sub={HOUSE_SHOPS[E.house]} />
      </Group>
      {E.error ? <State icon="warning" title="House Styles Did Not Load" text={E.error} action={{ text: "Try Again", onClick: E.load }} />
        : !E.data ? <SkeletonRows n={4} photo={0} />
        : E.groups.map((g) => (
          <React.Fragment key={`${E.house}-${g}`}>
            <Slot house={E.house} group={g} slot={E.data.styles[E.house][g]} busy={E.busy || off} setBusy={E.setBusy} onChanged={E.load} onMakePlate={(which, ref) => E.setConfirm({ which, ref })} />
            {E.house === "concrete" && PLATES_OF[g] && front && (
              <Plates off={off} only={PLATES_OF[g]} reloadKey={E.plateKey} onRefsChanged={E.load} note={E.plateMsg && PLATES_OF[g].includes(E.plateMsg.which) ? E.plateMsg.text : null} />
            )}
          </React.Fragment>
        ))}
      <Alert open={!!c} title={c ? `Make ${PLATE_LABEL[c.which]} from this photo?` : ""}
        message={c ? `One Gemini call (about R4) removes the ${c.which === "bag" ? "bag and keeps the plinth and the wall" : `garment and keeps the stand and ${c.which === "set" ? "both hangers" : "the hanger"}`}, then one test photo is made on it (about R4). The new plate waits for your approval; nothing uses it until you approve it.` : ""}
        buttons={[{ text: "Cancel", onClick: () => E.setConfirm(null) }, { text: "Make Plate", bold: true, onClick: () => { const x = c; E.setConfirm(null); E.makePlate(x); } }]} />
    </Page>
  );
}

/** One group of one house: its photos, upload, scene note. */
function Slot(props) {
  const S = useHouseSlotEngine(props);
  const { house, group, slot, busy } = props;
  const later = isLater(house, group) && !slot.refs.length ? (house === "concrete" && (group === "caps" || group === "accessories") ? " · uses PLATE-BAG until its own" : " · for later") : "";
  return (
    <Group header={`${GROUP_LABEL[group]} · ${slot.refs.length} photo${slot.refs.length === 1 ? "" : "s"}${later}`} footer={S.msg}>
      <Row title="Upload Photos" button disabled={busy} data-act={`upload-${house}-${group}`} onClick={() => S.fileRef.current?.click()} />
      <input ref={S.fileRef} type="file" accept="image/*" multiple hidden onChange={(e) => { const f = e.target.files; if (f && f.length) S.upload([...f]); e.target.value = ""; }} />
      {slot.refs.length > 0 && (
        <div style={thumbs}>
          {slot.refs.map((r, i) => (
            <button key={r.id} type="button" className="nx-ph nx-live" aria-label={`Open ${GROUP_LABEL[group]} reference ${i + 1}`} onClick={() => S.setView(r)} style={{ width: "100%", height: "auto", aspectRatio: "3 / 4", borderRadius: 8 }}>
              <img src={r.url} alt="" loading="lazy" style={{ width: "100%", height: "100%", objectFit: "cover" }} />
            </button>
          ))}
        </div>
      )}
      <div onBlur={S.saveNote}>
        <TextArea label="Scene note" value={S.note} onChange={S.setNote} rows={2} max={600} disabled={busy}
          placeholder={group === "clothing" && S.plateSlot ? "e.g. concrete wall, black stand, wooden hangers, soft daylight from the left" : group === "bags" && S.plateSlot ? "e.g. raw concrete cube plinth, grey concrete wall, soft even light" : "a short description of the scene"} />
      </div>
      <Cover open={!!S.view} onClose={() => S.setView(null)} title={GROUP_LABEL[group]}>
        {S.view && <div style={{ display: "grid", gap: 12, padding: "0 var(--m-side) 24px" }}>
          <img src={S.view.url} alt="" style={{ width: "100%", maxHeight: "62vh", objectFit: "contain", borderRadius: 10 }} />
          {S.plates.map((w) => <Button key={w} disabled={busy} data-act={`make-plate-${w}`} onClick={() => { const r = S.view; S.setView(null); props.onMakePlate(w, r); }}>Make {PLATE_LABEL[w]} from This</Button>)}
          <Button kind="red" disabled={busy} data-act="delete-reference" onClick={() => S.del(S.view)}>Delete Photo</Button>
        </div>}
      </Cover>
    </Group>
  );
}

/** The Concrete plates of one group (ConcretePlates). Mounted only while the Products tab is in front: it reads on opening and every 10 s while a plate is being made. */
function Plates({ off, only, reloadKey, onRefsChanged, note }) {
  const P = useConcretePlatesEngine({ reloadKey, only, onRefsChanged });
  return (
    <>
      <Group header="Concrete Plates" footer={note || P.msg || "The background is never generated: every Concrete photo is the approved plate, unchanged, with only the product changed. Every Generate asks Marathon or Concrete."}>
        {!P.plates && !P.msg && <SkeletonRows n={1} photo={0} />}
      </Group>
      {P.keys.map((w) => <PlateCard key={w} which={w} p={P.plates[w]} busy={P.busy || (off && "off")} onAct={P.act} />)}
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
      {up && <Row title={`Upload: ${up.label}`} button disabled={off} data-act={`upload-plate-${which}`} onClick={() => fileRef.current?.click()} />}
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
      {p.draft && <Row title="Approve Plate" button disabled={off} data-act={`approve-${which}`} onClick={() => onAct({ action: "approve", which, version: p.draft.version })} />}
      {hasSource && <Row title="Remake" button disabled={off} data-act={`remake-${which}`} onClick={() => setRemake(true)} />}
      {p.draft && (!t || !t.url) && <Row title="Make Test Photo (about R4)" button disabled={off} data-act={`test-${which}`} onClick={() => onAct({ action: "test", which, version: p.draft.version })} />}
      {p.draft && <Row title="Discard" red disabled={off} data-act={`discard-${which}`} onClick={() => onAct({ action: "discard", which, version: p.draft.version })} />}
      <Alert open={remake} title={`Remake ${p.label}?`}
        message={`Gemini makes the plate again from the same photo (${PLATE_COST}) and then one test photo on it (one more call, about R4). The new plate waits here for your approval; ${p.approved ? "the approved plate stays in use until then." : "nothing uses it until you approve it."}`}
        buttons={[{ text: "Cancel", onClick: () => setRemake(false) }, { text: "Remake", bold: true, onClick: () => { setRemake(false); onAct({ action: "make", which }); } }]} />
    </Group>
  );
}
