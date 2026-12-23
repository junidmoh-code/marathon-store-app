// products.settings.taxonomy: Categories and Sizes (C220-C222) (S145-REDESIGN, P21-pricing). Today's TaxonomyTab and
// TaxonomyCategoriesPanel, lifted word for word: its own product-admin check (useTaxonomyTabEngine, in TaxonomyHost),
// sizes added to a run (useRunCardEngine), categories created (useCreateCategoryEngine) and renamed or moved to another
// run (useCatRowEngine). All write /settings/productTaxonomy, and only while the live registry is in hand.
import React from "react";
import { useSizesPanelEngine, useRunCardEngine } from "../../components/admin/TaxonomyTab.engine.jsx";
import { useCategoriesPanelEngine, useCreateCategoryEngine, useCatRowEngine } from "../../components/admin/TaxonomyCategoriesPanel.engine.jsx";
import { TAXONOMY_TOPS } from "../../utils/productTaxonomy.js";
import { runSizes } from "../../utils/sizeRuns.js";
import { REFILL_LANES } from "../../utils/taxonomyCategoryCreate.js";
import { Button, Group, Page, Row, Segmented, Sheet, SkeletonRows, State, Warn } from "../kit";
import { CurrentAppRow, Field, PickerRow } from "../parts";
import { useTaxonomyScreen } from "../hosts/P21-pricing.jsx";
import { NOT_TESTED, Note, WriteButton, gate, mayWrite } from "./P21-pricing-shared.jsx";
import { runHeader } from "./P21-pricing-more.jsx";

// The words today's panel uses for each refill lane.
const LANE = { clothing: "Clothing", sneaker: "Sneaker", none: "No Refill" };

export function Taxonomy() {
  const T = useTaxonomyScreen();
  if (!T) return <Page title="Categories and Sizes"><SkeletonRows n={6} photo={29} /></Page>;
  if (!T.allowed) return <Page title="Categories and Sizes"><State icon="warning" title="No Access" text="This screen needs the product-admin permission. Ask an admin to update your account." /></Page>;
  const live = T.source === "live";
  return (
    <Page title="Categories and Sizes" under={<Segmented label="Panel" options={[["sizes", "Size Runs"], ["categories", "Categories"]]} value={T.panel} onChange={T.setPanel} />} stick={52}>
      <CurrentAppRow screen="products.settings" may={["taxonomy.size", "taxonomy.create", "taxonomy.edit"].map(mayWrite)} />
      {!live && <Note tone="warn">Read-only: the live list is not loaded ({T.source === "loading" ? "still loading" : "read failed or not set up"}). Adding sizes or categories is off until it loads, because a change written over the built-in list could split the real one.</Note>}
      {T.panel === "sizes" ? <Sizes registry={T.registry} live={live} /> : <Cats registry={T.registry} live={live} />}
    </Page>
  );
}

// ── C222: size runs. Sizes are only ever added: they are live stock keys ──
function Sizes({ registry, live }) {
  const { runs, usedBy } = useSizesPanelEngine({ registry, live });
  return (
    <>
      <Group><Row title="Size Runs" sub="A size run is the size list a category offers on Add Product. A size added here is there at once, on every device, for every category on that run. Sizes are never renamed, reordered or removed: they are live stock keys." /></Group>
      {Object.values(runs).map((run) => <RunGroup key={run.key} runKey={run.key} run={run} runs={runs} usedBy={usedBy[run.key] || []} live={live} />)}
    </>
  );
}
function RunGroup({ runKey, run, runs, usedBy, live }) {
  const R = useRunCardEngine({ runKey, run, runs, usedBy, live });
  const line = R.error || (R.verdict && !R.verdict.ok ? R.verdict.message : null);
  const hint = R.done ? `Added ${R.done}` : R.verdict?.ok ? `Will be added as ${R.verdict.size}, in order. Every category on this run gets it.` : undefined;
  return (
    <Group header={runHeader(run, runKey)} footer={usedBy.length ? `Used by ${usedBy.join(" · ")}` : undefined}>
      <Row title={run.sizes.join(" · ")} />
      <Field label="Add Size" placeholder="e.g. 5XL" value={R.input} onChange={(t) => { R.setInput(t); R.setError(null); }} onEnter={mayWrite("taxonomy.size") ? gate("taxonomy.size", R.add) : undefined} disabled={!live || R.busy} error={line} hint={hint} data-testid={`add-size-${runKey}`} />
      <Row button title={!mayWrite("taxonomy.size") ? `Add Size · ${NOT_TESTED}` : R.busy ? "Adding…" : "Add Size"} data-act="add-size" disabled={!mayWrite("taxonomy.size") || !live || R.busy || !R.verdict || !R.verdict.ok} onClick={gate("taxonomy.size", R.add)} />
    </Group>
  );
}

// ── C220, C221: categories ──
function Cats({ registry, live }) {
  const { runs, cats } = useCategoriesPanelEngine({ registry, live });
  return (
    <>
      <Create registry={registry} runs={runs} live={live} />
      <Group header={`Existing Categories (${cats.length})`}>
        {cats.map((c) => <CatRow key={c.key} cat={c} runs={runs} live={live} />)}
      </Group>
    </>
  );
}
function Create({ registry, runs, live }) {
  const C = useCreateCategoryEngine({ registry, runs, live });
  const sizeChoices = [["_one", "One Size"], ...Object.values(runs).map((r) => [r.key, r.label || r.key])];
  const sizeValue = C.oneSize ? "_one" : C.sizeRunKey;
  const pickSize = (v) => { if (v === "_one") C.setOneSize(true); else { C.setOneSize(false); C.setSizeRunKey(v); } };
  const off = !live || C.busy;
  return (
    <>
      <Group header="New Category">
        <Field label="Name" placeholder="e.g. Scarves" value={C.label} onChange={(t) => { C.setLabel(t); C.setMsg(null); }} disabled={off} data-testid="new-category-name" />
      </Group>
      <Group header="Group" footer="Only the heading it sits under in the list.">
        <div className="nx-row"><Segmented label="Group" options={Object.values(TAXONOMY_TOPS).map((t) => [t.key, t.label])} value={C.top} onChange={C.setTop} /></div>
      </Group>
      <Group header="Sizes" footer={!C.oneSize && runs[C.sizeRunKey] ? runSizes(runs[C.sizeRunKey]).join(" · ") : undefined}>
        {sizeChoices.length <= 4
          ? <div className="nx-row"><Segmented label="Sizes" options={sizeChoices} value={sizeValue} onChange={pickSize} /></div>
          : <PickerRow label="Sizes" value={sizeValue} onChange={pickSize} options={sizeChoices.map(([value, label]) => ({ value, label }))} />}
      </Group>
      <Group header="Refill Lane" footer="How the engine treats these products.">
        <div className="nx-row"><Segmented label="Refill lane" options={REFILL_LANES.map((l) => [l, LANE[l]])} value={C.lane} onChange={C.setLane} /></div>
      </Group>
      <Group header="Display Checks" footer={C.forced.forced == null ? "Does a sale ask the floor to check the display?" : C.forced.why}>
        {C.forced.forced == null
          ? <div className="nx-row"><Segmented label="Display checks" options={[["yes", "Yes"], ["no", "No"]]} value={C.checks ? "yes" : "no"} onChange={(v) => C.setChecks(v === "yes")} /></div>
          : <Row title="Display Checks" value={C.forced.forced ? "Yes" : "No"} />}
      </Group>
      {C.derived && !C.derived.ok && <Note tone="bad">{C.derived.message}</Note>}
      {C.derived && C.derived.ok && <Group header="What Saving Will Do">{C.derived.preview.map((l, i) => <Row key={i} title={<span className="nx-t-sub">{l}</span>} />)}</Group>}
      {C.msg && <Note tone={C.msg.kind === "ok" ? "ok" : "bad"}>{C.msg.text}</Note>}
      <div className="nx-form"><WriteButton job="taxonomy.create" data-act="create-category" busy={C.busy} disabled={!live || !C.derived || !C.derived.ok} onClick={C.create}>Create Category</WriteButton></div>
    </>
  );
}
function CatRow({ cat, runs, live }) {
  const R = useCatRowEngine({ cat, runs, live });
  // Cancel, as today: back to what the category holds, no error.
  const cancel = () => { R.setEditing(false); R.setLabel(cat.label || cat.key); R.setRunKey(cat.sizeRunKey || ""); R.setErr(null); };
  const runText = R.oneSize ? "one size" : cat.sizeRunKey ? `run: ${cat.sizeRunKey}` : "custom sizes";
  const runOptions = [...(!cat.sizeRunKey ? [{ value: "", label: "Custom sizes (no run)" }] : []), ...R.offerableRuns.map((r) => ({ value: r.key, label: r.label || r.key }))];
  return (
    <>
      <Row title={<>{cat.label || cat.key}{cat.active === false && <span className="nx-yellow nx-t-fn"> · retired</span>}</>} sub={`${cat.key} · ${runText}`}
        right={live ? <button type="button" className="nx-cap nx-cap--grey" data-act="edit-category" onClick={() => R.setEditing(true)}>Edit</button> : null} />
      <Sheet open={R.editing} onClose={() => { if (!R.busy) cancel(); }} scrimCloses={!R.busy} title="Edit Category" detent="content"
        footer={<WriteButton job="taxonomy.edit" data-act="save-category" busy={R.busy} onClick={R.save}>Save</WriteButton>}>
        <Group footer={R.err ? <Warn text={R.err} /> : `${cat.key}. The key and the old fields never change here.`}>
          <Field label="Name" value={R.label} onChange={R.setLabel} disabled={R.busy} data-testid="category-label" />
          {!R.oneSize && <PickerRow label="Size Run" value={R.runKey} onChange={(v) => R.setRunKey(v ?? "")} options={runOptions} disabled={R.busy} />}
        </Group>
      </Sheet>
    </>
  );
}
