// products.categories (S145-REDESIGN, P21-pricing): two halves of one job.
//  · Assign (C186-C189): today's AssignCategoriesTab, lifted word for word into useAssignCategoriesEngine; it writes
//    products/{id}/categoryKey only, chunked, and Undo puts back only what it wrote.
//  · Uncategorised (A019, A020): today's AdminReviewCategoriesTab, lifted into useCategoryReviewEngine (engine/categoryReview.jsx);
//    it writes subcategory + category in one update, undoable.
// Both run once in CategoriesHost with the Admin view's own taxonomy registry (useTaxonomy).
import React, { useMemo, useState } from "react";
import { isAssignable, labelForKey } from "../../utils/productTaxonomy.js";
import { CATEGORY_TREE, UNCATEGORIZED } from "../../utils/productCategory";
import { Alert, Button, Cover, Group, Page, Row, Search, Segmented, Sheet, SkeletonRows, SplitBar, State } from "../kit";
import { ChoiceList, PickerRow } from "../parts";
import { useCategoriesEngines } from "../hosts/P21-pricing.jsx";
import { ProductPic, useGrow } from "./shared";
import { NOT_TESTED, Note, ProductRow, Tick, live, plural } from "./P21-pricing-shared.jsx";

const n0 = (n) => Number(n || 0).toLocaleString();

const SORT_OPTIONS = Object.entries(CATEGORY_TREE).flatMap(([top, subs]) => subs.filter((s) => s !== UNCATEGORIZED).map((s) => ({ value: s, label: s, sub: top })));

export function Categories() {
  const E = useCategoriesEngines(); const [half, setHalf] = useState("assign");
  const A = E?.assign, R = E?.review, registry = E?.registry;
  const catOptions = useMemo(() => (A ? A.groups.flatMap((g) => g.options.map((c) => { const ok = isAssignable(registry, c.key); return { value: c.key, label: ok ? c.label : `${c.label} (misconfigured)`, sub: g.label, disabled: !ok }; })) : []), [A?.groups, registry]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!E) return <Page title="Categories"><SkeletonRows n={8} photo={56} /></Page>;
  const under = (
    <>
      <Segmented label="Which products" value={half} onChange={setHalf} options={[["assign", "Assign", A.remaining || null], ["sort", "Uncategorised", R.remaining || null]]} />
      {half === "assign"
        ? <Search value={A.q} onChange={A.setQ} placeholder="Name, brand or SKU" />
        : <Search value={R.q} onChange={R.setQ} placeholder="Search these items, e.g. bag" />}
    </>
  );
  // The bar at the bottom, once something is ticked: one category for all of them, then a question first.
  const assignFoot = A.sel.size > 0 && (
    <div className="nx-foot" data-testid="assign-bar">
      <div style={{ display: "flex", alignItems: "center", gap: 8 }}><span className="nx-t-h nx-num" style={{ flex: 1 }}>{n0(A.sel.size)} Selected</span><button type="button" className="nx-cap nx-cap--grey" data-act="clear" disabled={A.busy} onClick={() => A.setSel(new Set())}>Clear</button></div>
      <div className="nx-form"><PickerRow label="Assign To" title="Assign Selected To" placeholder="Choose" value={A.bulkKey || null} onChange={(v) => A.setBulkKey(v || "")} options={catOptions} /></div>
      <Button data-act="assign" disabled={!A.bulkKey || A.busy} onClick={() => A.setConfirm({ kind: "bulk", items: A.selectedList, key: A.bulkKey })}>Assign</Button>
    </div>
  );
  const k = R.selectedList.length;
  const sortFoot = R.sel.size > 0 && (
    <div className="nx-foot" data-testid="sort-bar">
      <div style={{ display: "flex", alignItems: "center", gap: 8 }}><span className="nx-t-h nx-num" style={{ flex: 1 }}>{k} Selected</span><button type="button" className="nx-cap nx-cap--grey" data-act="clear" onClick={R.clearSel}>Clear ({R.sel.size})</button></div>
      <div className="nx-form"><PickerRow label="Assign To" title="Assign to Category" placeholder="Choose" value={R.bulkSub || null} onChange={(v) => R.setBulkSub(v || "")} options={SORT_OPTIONS} /></div>
      <Button data-act="review" disabled={!R.bulkSub || R.busy || k === 0} onClick={() => R.setConfirmOpen(true)}>Review and Assign</Button>
    </div>
  );
  return (
    <Page title="Categories" under={under} footer={half === "assign" ? assignFoot : sortFoot}>
      {half === "assign" ? <AssignBody A={A} registry={registry} catOptions={catOptions} /> : <SortBody R={R} />}
    </Page>
  );
}

// ── Assign: the new-category backlog ──
function AssignBody({ A, registry, catOptions }) {
  const legacy = useMemo(() => A.legacyOptions.flatMap((t) => [{ value: t.top, label: `All ${t.top}`, sub: `${t.count}` }, ...t.subs.map(([sub, k]) => ({ value: `sub:${sub}`, label: sub, sub: `${t.top} · ${k}` }))]), [A.legacyOptions]);
  const brands = useMemo(() => A.brandOptions.map(([b, k]) => ({ value: b, label: b, sub: `${k}` })), [A.brandOptions]);
  const c = A.confirm;
  return (
    <>
      {A.baseline > 0 && <Group footer={`Assigned ${n0(A.done)} of ${n0(A.baseline)} · ${A.pct}%`}><div style={{ padding: "14px 16px" }}><SplitBar thin parts={[[A.done, "amber", "assigned"], [A.remaining, null, "to go"]]} /></div></Group>}
      {(A.msg || A.undo) && <Note action={A.undo ? { text: `Undo ${n0(A.undo.items.length)}`, act: "undo", job: "categories.assign", disabled: A.busy, onClick: A.doUndo } : undefined}>{A.msg}</Note>}
      {A.cats.length === 0 && <Note tone="warn">No categories in the registry yet.</Note>}
      {A.unstampedSneakers.length > 0 && (
        <Group footer="Already treated as Sneakers and hidden from this list. Stamping makes it real data.">
          <Row button title="Auto-Assign to Sneakers" sub={`${n0(A.unstampedSneakers.length)} legacy sneakers ready to stamp`} data-act="stamp" disabled={A.busy} onClick={() => A.setConfirm({ kind: "sneakers", items: A.unstampedSneakers, key: "sneakers" })} />
        </Group>
      )}
      <Group header={`${n0(A.remaining)} remaining`} footer="Writes the new category field only. The current category, product type, refills and display checks stay as they are.">
        <PickerRow label="Current Category" title="Current Category" empty="All Current Categories" value={A.legacyFilter || null} onChange={(v) => A.setLegacyFilter(v || "")} options={legacy} />
        <PickerRow label="Brand" title="Brand" empty="All Brands" value={A.brandFilter || null} onChange={(v) => A.setBrandFilter(v || "")} options={brands} />
        <Row button title={`Select All ${n0(A.list.length)} Shown`} data-act="select-all" disabled={!A.list.length || A.busy} onClick={A.selectAllMatching} />
      </Group>

      {A.remaining === 0 ? <State icon="check" title="Every Product Has a Category" text="New products get one when they are made, so this list stays empty." />
        : A.list.length === 0 ? <State icon="search" title="No Results" text={`No products match these filters. ${n0(A.remaining)} still to assign overall.`} />
        : (
          <>
            <div>
              {A.visible.map((p) => {
                const on = A.sel.has(p.id), saving = A.savingId === p.id;
                return (
                  <ProductRow key={p.id} product={p} on={on} act="tick-row" openLabel={`Select ${p.name || p.id}`} onOpen={() => A.toggle(p.id)}
                    tick={<Tick on={on} label={`Select ${p.name || p.id}`} onChange={() => A.toggle(p.id)} />}
                    photo={p.photoUrl ? <button type="button" className="nx-live" aria-label={`Open photo of ${p.name || p.id}`} data-act="photo" onClick={() => A.setPhotoView(p)} style={{ borderRadius: 10 }}><ProductPic product={p} size={56} /></button> : undefined}
                    title={p.name || p.id}
                    sub={`${p.brand || "no brand"} · now: ${p.category || "—"}${p.subcategory ? ` / ${p.subcategory}` : ""} · ${p.productType || "no type"}`}
                    right={<button type="button" className="nx-cap nx-cap--tint" data-act="pick" disabled={A.busy || saving} onClick={() => A.setPickFor(p)}>{saving ? "Saving…" : "Pick"}</button>} />
                );
              })}
            </div>
            <Group footer={`Showing ${n0(A.visible.length)} of ${n0(A.list.length)}${A.list.length >= 2000 ? " · Select All stops at 2,000" : ""}`}>
              {A.list.length > A.visible.length && <Row button title={`Show More · ${n0(A.list.length - A.visible.length)} more match`} data-act="more" onClick={() => A.setShown((k) => k + 80)} />}
            </Group>
          </>
        )}

      {/* C187: one category list, for the row that was tapped */}
      <Sheet open={!!A.pickFor} onClose={() => A.setPickFor(null)} title="Assign Category" detent="large">
        {A.pickFor && <p className="nx-t-sub nx-l2 nx-clip" style={{ margin: "0 0 12px" }}>{A.pickFor.name || A.pickFor.id}</p>}
        {A.groups.map((g) => (
          <Group key={g.top} header={g.label}>
            {g.options.map((cat) => { const ok = isAssignable(registry, cat.key); return <Row key={cat.key} title={ok ? cat.label : `${cat.label} (misconfigured)`} disabled={!ok || A.busy || !live("categories.assign")} data-act="pick-category" onClick={() => { const t = A.pickFor; A.setPickFor(null); A.assignOne(t, cat.key); }} />; })}
          </Group>
        ))}
      </Sheet>

      {/* C188: the photo large, and the category chosen from it */}
      <Cover open={!!A.photoView} onClose={() => A.setPhotoView(null)} title={A.photoView?.name || "Photo"}>
        {A.photoView && (
          <div style={{ padding: "0 16px 24px", display: "grid", gap: 14 }}>
            <img src={A.photoView.photoUrl} alt={A.photoView.name || "product photo"} style={{ width: "100%", maxHeight: "56vh", objectFit: "contain", borderRadius: 14 }} />
            <span className="nx-t-fn nx-l2">{A.photoView.brand || "no brand"} · now: {A.photoView.category || "—"}{A.photoView.subcategory ? ` / ${A.photoView.subcategory}` : ""} · {A.photoView.productType || "no type"}{A.photoView.sizes?.length ? ` · ${A.photoView.sizes.join(", ")}` : ""}</span>
            <div className="nx-form"><PickerRow label={A.savingId === A.photoView.id ? "Saving…" : "Pick Category"} title="Assign Category" value={null} placeholder="Choose" disabled={A.busy || A.savingId === A.photoView.id || !live("categories.assign")} hint={live("categories.assign") ? undefined : NOT_TESTED} options={catOptions}
              onChange={(v) => { if (!v) return; const target = A.photoView; A.setPhotoView(null); A.assignOne(target, v); }} /></div>
          </div>
        )}
      </Cover>

      {/* C189: asked before every batch */}
      <Alert open={!!c} title={c?.kind === "sneakers" ? "Stamp Legacy Sneakers?" : "Assign Category?"}
        message={c ? `${plural(c.items.length, "product")} → ${labelForKey(registry, c.key)}. Writes the new category field only. Current category, product type, refill and display checks stay exactly as they are. Reversible with Undo.` : ""}
        buttons={[{ text: "Cancel", disabled: A.busy, onClick: () => { if (!A.busy) A.setConfirm(null); } }, { text: !live("categories.assign") ? NOT_TESTED : A.busy ? "Assigning…" : `Assign ${n0(c?.items.length)}`, bold: true, disabled: A.busy || !live("categories.assign"), onClick: () => A.applyAssign(c.items, c.key) }]} />
    </>
  );
}

// ── Uncategorised: the old category tree's "Clothing — Uncategorized" and products with no top category ──
function SortBody({ R }) {
  const [moveFor, setMoveFor] = useState(null);
  const [shown, end] = useGrow(R.list.length, R.q);
  const k = R.selectedList.length, sub = R.bulkSub, top = R.subToTop[sub];
  return (
    <>
      {R.baseline > 0 && <Group footer={`Organised ${R.organised} of ${R.baseline}`}><div style={{ padding: "14px 16px" }}><SplitBar thin parts={[[R.organised, "amber", "organised"], [R.remaining, null, "to sort"]]} /></div></Group>}
      {R.undo && <Note onClose={() => R.setUndo(null)} action={{ text: "Undo", act: "undo", job: "categories.sort", disabled: R.busy, onClick: R.doUndo }}>Moved {R.undo.items.length} to {R.undo.sub}.</Note>}
      <Group header={`${R.remaining} to sort`} footer="Items the auto-classifier could not type. Only the category label changes: product type is untouched, so refill and display checks are unaffected.">
        {R.list.length > 0 && <Row button title={`Select All Matching (${Math.min(R.list.length, R.SELECT_CAP)})`} data-act="select-all" onClick={R.selectAllMatching} />}
      </Group>
      {R.list.length === 0 ? (R.q ? <State icon="search" title="No Matches" /> : <State icon="check" title="All Sorted" />) : (
        <div>
          {R.list.slice(0, shown).map((p) => {
            const on = R.sel.has(p.id);
            return (
              <ProductRow key={p.id} product={p} on={on} act="tick-row" openLabel={`Select ${p.name}`} onOpen={() => R.toggle(p.id)}
                tick={<Tick on={on} label={`Select ${p.name}`} onChange={() => R.toggle(p.id)} />}
                title={p.name} sub={`${p.brand ? `${p.brand} · ` : ""}${Array.isArray(p.sizes) ? p.sizes.slice(0, 6).join("/") : ""}`}
                right={<button type="button" className="nx-cap nx-cap--tint" data-act="move" disabled={R.savingId === p.id} onClick={() => setMoveFor(p)}>{R.savingId === p.id ? "Saving…" : "Move…"}</button>} />
            );
          })}
          {end}
        </div>
      )}

      {/* A019: one product, at once, still undoable */}
      <Sheet open={!!moveFor} onClose={() => setMoveFor(null)} title="Move To" detent="large">
        {moveFor && <p className="nx-t-sub nx-l2 nx-clip" style={{ margin: "0 0 12px" }}>{moveFor.name}</p>}
        <ChoiceList options={SORT_OPTIONS} value={null} onChange={(v) => { const p = moveFor; setMoveFor(null); if (p && live("categories.sort")) R.assignOne(p, v); }} />
      </Sheet>

      {/* A020: before and after, mandatory before any batch */}
      <Alert open={R.confirmOpen && !!sub} title="Confirm Bulk Assign"
        message={sub ? <>
          Move {plural(k, "product")} to {sub} (under {top}).<br />
          Uncategorized: {R.remaining} → {R.remaining - k}<br />
          {sub}: {R.subCount(sub)} → {R.subCount(sub) + k}<br /><br />
          Product type is unchanged: auto-refill and display checks follow product type, so they are unaffected. Only the category label changes. Reversible with Undo.<br /><br />
          {R.selectedList.slice(0, 6).map((p) => p.name).join(" · ")}{k > 6 ? ` · +${k - 6} more` : ""}
        </> : ""}
        buttons={[{ text: "Cancel", disabled: R.busy, onClick: () => { if (!R.busy) R.setConfirmOpen(false); } }, { text: !live("categories.sort") ? NOT_TESTED : R.busy ? "Assigning…" : `Assign ${k}`, bold: true, disabled: R.busy || k === 0 || !live("categories.sort"), onClick: () => R.applyAssign(R.selectedList, sub) }]} />
    </>
  );
}

