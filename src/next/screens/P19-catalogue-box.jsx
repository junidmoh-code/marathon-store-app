// ─── FIND BOX AND UPLOAD BOX, DRAWN WITH THE KIT (S145-REDESIGN, P19, lines C313/C314) ───
// Today: FindBox and UploadBox (components/shared/FindBox.jsx), on the product page, the saving list and the
// Black Friday cards. Every call, poll, deadline and state is the old code, lifted word for word
// (useFindBoxEngine, useUploadBoxEngine in FindBox.engine.jsx); this file only draws it. For P19's product
// page, P20's saving list and P24's cards: import { FindBoxPanel, UploadBoxPanel } from here.
//
// Every server call here writes or may cost (find searches and saves into the box library; generate draws a
// box; use/choose keep a box for the product; upload saves a photo). Each is OFF with "Not tested yet" until
// its same-writes test and review pass (src/next/writes.js, keys box.find, box.generate, box.use,
// box.upload), and "Not ready yet" while the page has no box api to hand in (App.jsx's productBoxApi).
import React from "react";
import { Group, Photo, Row, Shelf } from "../kit";
import { CheckRow } from "../parts";
import { writeSwitch } from "../writes";
import { boxKindOf, hasBoxTools, boxLabel } from "../../../functions/lib/box-kinds.mjs";
import { useFindBoxEngine, useUploadBoxEngine } from "../../components/shared/FindBox.engine.jsx";

export { boxKindOf, hasBoxTools };

// Passed same-writes tests and reviews, by name. Empty: every box button is off on the preview.
export const PASSED = {};
export const mayWrite = writeSwitch(PASSED);
export const NOT_TESTED = "Not tested yet";
export const NOT_READY = "Not ready yet";
const why = (api, job) => (!api || typeof api.boxFind !== "function" ? NOT_READY : !mayWrite(job) ? NOT_TESTED : null);

// Today's words (FindBox.jsx: FROM_TEXT, KIND_TEXT, kindWord), the same text.
const FROM_TEXT = { product: "used for this product", style: "used for this style code", model: "this model's box", brand: "the brand's box", picked: "the box you picked" };
const KIND_TEXT = { upload: "uploaded", photo: "photo", generated: "drawn (no photo found yet)" };
const kindWord = (kind) => (kind && kind !== "shoe" ? boxLabel(kind) : "box");

/** UPLOAD BOX (C314): the phone's picker, then "Use for all <brand> <kind>" and Save. */
export function UploadBoxPanel({ pid, brand = null, kind = "shoe", api, onDone = () => {}, disabled = false, onOpenChange = null, encode }) {
  const U = useUploadBoxEngine({ pid, brand, kind, api, onDone, disabled, onOpenChange, ...(encode ? { encode } : {}) });   // encode: tests only, as today
  const off = why(api, "box.upload");
  const save = () => { if (why(api, "box.upload")) return; U.save(); };
  return (
    <>
      <Row icon="photos" title="Upload Box" sub={off || undefined} button data-act="box-upload" disabled={disabled || U.busy || !!off}
        onClick={() => { if (!off && U.fileRef.current) U.fileRef.current.click(); }} />
      {!off && <input ref={U.fileRef} type="file" accept="image/*" data-testid={`uploadbox-file-${pid}`} onChange={U.pick} hidden />}
      {U.file && (
        <>
          {U.preview && <Row title="Box Photo" right={<Photo src={U.preview} size={56} icon="photos" />} />}
          <CheckRow title={`Use for all ${brand || "this brand's"} ${U.plural}`} on={U.forBrand} onChange={U.setForBrand} data-act="box-for-brand" />
          <Row title={U.busy ? "Saving…" : "Save Box"} sub={off || undefined} button data-act="box-upload-save" disabled={U.busy || !!off} onClick={save} />
          <Row title="Cancel" button disabled={U.busy} onClick={() => { U.setFile(null); U.setPreview(null); }} />
        </>
      )}
      {U.saved && !U.file && <Row title={<span className="nx-green" role="status">Box saved for this product{U.saved.forBrand ? ` and for all ${U.saved.brand} ${U.plural}` : ""}. The product's own photo is unchanged.</span>} />}
      {U.error && <Row title={<span className="nx-red" role="alert">{U.error}</span>} />}
    </>
  );
}

/** FIND BOX (C313): the brand box library's answer, other boxes, Generate box, Upload box, Search again. */
export function FindBoxPanel({ r, api, onGenerate = null, offer = null, disabled = false, kind: kindProp = null, onOpenChange = null, header = "Box" }) {
  const F = useFindBoxEngine({ r, api, onGenerate, offer, disabled, kind: kindProp, onOpenChange });
  const offFind = why(api, "box.find"), offGen = why(api, "box.generate"), offUse = why(api, "box.use");
  const find = (again) => { if (why(api, "box.find")) return; F.find(again); };
  const close = () => { F.taps.current += 1; F.setOpen(false); F.stopWaiting(false); };
  const generateBox = () => { if (why(api, "box.generate")) return; F.generateBox(); };
  const generateWith = () => { if (why(api, "box.use")) return; F.generateWith(); };
  const pick = (c) => { if (why(api, "box.use")) return; F.pick(c); };
  const fromOffer = () => { if (why(api, "box.use")) return; onGenerate(r, offer.key); };
  const { view, box, brand, kind } = F;
  const notes = [
    F.used && <span key="u" className="nx-green" role="status">{kind === "shoe" ? "Kept: this product's next photo is made with this box." : `Kept as this product's ${kindWord(kind)} photo.`}</span>,
    F.drawn && <span key="d" className="nx-amber" role="alert" data-testid={`findbox-drawn-${r.pid}`}>{kind === "shoe"
      ? `This is a drawn box (no photo of the ${brand} box was found yet), so it is not kept for this product. Upload box with a photo of the real box, or use Generate with this box on the Black Friday card.`
      : `This is a drawn ${kindWord(kind)} (no photo of the ${brand} ${kindWord(kind)} was found yet), so it is not kept for this product. Upload box with a photo of the real one.`}</span>,
    F.nothing && <span key="n" className="nx-red" role="alert" data-testid={`findbox-none-${r.pid}`}>No box found{F.timedOut ? " yet — the search goes on in the background; tap Find box again later" : view && view.state === "failed" && view.why ? `: ${view.why}` : ""}.</span>,
    F.error && <span key="e" className="nx-red" role="alert">{F.error}</span>,
    F.showChoices && offUse && <span key="o">Picking a box: {offUse}.</span>,
  ].filter(Boolean);
  const title = brand ? `${brand} ${kindWord(kind)}${view.known === false ? " (brand taken from the first word of the name)" : ""}` : "Box";
  return (
    <Group header={header} footer={notes.length ? <>{notes.map((n, i) => <React.Fragment key={i}>{i ? " " : ""}{n}</React.Fragment>)}</> : undefined}>
      {offer && !F.open && onGenerate && (
        <Row title={`Generate with the ${offer.brand} box`} sub={offUse || undefined} button data-act="autobox" disabled={disabled || !!offUse}
          right={offer.thumb ? <Photo src={offer.thumb} size={40} icon="photos" /> : undefined} onClick={fromOffer} />
      )}
      {F.open
        ? <Row title="Close Box" button data-act="findbox" onClick={close} />
        : <Row icon="search" title="Find Box" sub={offFind || undefined} button data-act="findbox" disabled={disabled || !!offFind} onClick={() => find(false)} />}
      {F.open && (
        <>
          <Row title={title} sub={F.waiting === "find" ? "Finding box…" : F.waiting === "generate" ? "Drawing the box…"
            : box ? `${FROM_TEXT[box.from] || "from the library"}${box.kind && box.kind !== "photo" ? ` (${KIND_TEXT[box.kind] || box.kind})` : ""}` : undefined}
            right={box ? <Photo src={box.thumb} size={56} icon="photos" data-testid={`findbox-found-${r.pid}`} /> : undefined} />
          {box && <Row title={onGenerate ? "Generate with This Box" : F.used ? "Box Kept ✓" : "Use This Box"} sub={offUse || undefined} button data-act="findbox-use"
            disabled={!!F.busy || disabled || !!offUse} onClick={generateWith} />}
          {box && F.choices.length > 0 && <Row title={F.others ? "Hide Other Boxes" : "Other Boxes"} button data-act="findbox-others" onClick={() => F.setOthers((x) => !x)} />}
          {F.showChoices && <Shelf size={76} items={F.choices.map((c) => ({
            key: c.id, label: `${brand} box${c.chosen ? ", last used" : ""}${F.busy === c.id ? ", saving" : ""}`, onClick: () => { if (!F.busy && !disabled) pick(c); },
            node: <Photo src={c.thumb} size={76} icon="photos" />,
          }))} />}
          {!F.waiting && (
            <>
              <Row title="Generate Box" sub={offGen || undefined} button data-act="findbox-generate" disabled={disabled || !!offGen} onClick={generateBox} />
              <UploadBoxPanel pid={r.pid} brand={brand} kind={kind} api={api} onDone={(v) => { F.show(v); F.setTimedOut(false); F.setError(null); }} />
              <Row title="Search Again" sub={offFind || undefined} button data-act="findbox-again" disabled={!!offFind} onClick={() => find(true)} />
            </>
          )}
        </>
      )}
    </Group>
  );
}
