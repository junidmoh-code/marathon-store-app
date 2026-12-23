// Style Kit (S145-REDESIGN, P22). Today: AI Studio > Style Kit (StyleKitPanel in App.jsx), the owner only.
// Reads and writes (aiAssistant/styleKit, its photos in storage) are the old code's, lifted word for word into
// src/engine/styleKit.jsx; this file only draws. The old screen's questions (window.prompt / window.confirm) are asked by that code, as today.
import React from "react";
import { useAiTool } from "./P22-photos-tab.js";
import { CATEGORY_KIT as SK_CATEGORY_KIT, BASE_KITS as skBaseKits, coveringKit as skCoveringKit } from "../../../functions/lib/style-kit-catalogue.mjs";
import { STYLE_KIT_KINDS, STYLE_KIT_MAX_SENT } from "../../engine/core";
import { useRoot } from "../engine";
import { CurrentAppRow, PickerRow, TextArea } from "../parts";
import { Button, Group, IconButton, Page, Photo, Row, Search, SkeletonRows, State, Switch, SwitchRow, Warn } from "../kit";
import { ProductPic } from "./shared";
import { Chips } from "./P22-photos-chips";
import { useStyleKit } from "../hosts/P22-photos.jsx";
import { JOBS, NOT_TESTED, Untested, anyOff, gate, mayWrite, untested } from "./P22-photos-live";
import { KindsHint, kitSub, putIn } from "./P22-photos-more";
const no = (job) => !mayWrite(job);

export function StyleKit() {
  const app = useRoot(), K = useStyleKit();
  useAiTool("stylekit", !!app?.isSuperAdmin);   // today: only the owner has the Style Kit tool to tap
  if (app && !app.isSuperAdmin) return <Page title="Style Kit"><State icon="warning" title="Owner Only" text="Only the owner can change the Style Kit." /></Page>;
  if (!K) return <Page title="Style Kit"><SkeletonRows n={6} photo={0} /></Page>;
  const { sel, selDef, defs } = K; const off = anyOff(...JOBS.filter((j) => j.startsWith("stylekit.")));
  // The catalogue as a list: each kit, then its own sub-kits under it.
  const tree = []; const walk = (d, depth) => { tree.push([d, depth]); K.children(d.key).forEach((c) => walk(c, depth + 1)); }; K.topKits.forEach((d) => walk(d, 0));
  const kitChoices = K.kitOptions.map((o) => ({ value: o.key, label: o.label }));
  const covers = K.coverTotal(sel);
  return (
    <Page title="Style Kit" context={<div className="nx-t-sub nx-l2">Drives House Style</div>}>
      {off && <div style={{ padding: "0 var(--m-side) 10px" }}><Warn text={`${NOT_TESTED}. Changes stay off here until this screen's same-writes test passes.`} /></div>}
      <CurrentAppRow screen="products.photos" may={[!off]} />
      <Group header="Catalogue" footer={`One kit per catalogue category. Every Generate (Photo Studio, Shopify, New Arrivals, Black Friday, Regenerate) uses the kit for the product's category: its own kit first, then the parent kit, then the house-style default. A kit with no enabled photos is skipped. Each generation sends the product photo (and the box photo for sneakers) plus the first ${STYLE_KIT_MAX_SENT} enabled references, then checks the result against the original photo.`}>
        {tree.map(([d, depth]) => (
          <Row key={d.key} title={`${depth ? "› ".repeat(depth) : ""}${d.label}`} value={`${K.liveOf(d.key)} live · ${K.coverTotal(d.key)}`} sub={kitSub(K.liveOf(d.key), K.fallbackFor(d.key))} check={sel === d.key}
            aria-pressed={sel === d.key} onClick={() => K.setTemplate(d.key)} />
        ))}
      </Group>
      <Group>
        <Row title={`Add Sub-category under ${selDef.label}`} button sub={untested("stylekit.subkit-add")} disabled={no("stylekit.subkit-add")} data-act="add-subkit" onClick={gate("stylekit.subkit-add", K.addSubKit)} />
        <SwitchRow title="Categories → Kits" on={K.showCats} onChange={K.setShowCats} />
        {selDef.custom && <Row title={`Delete ${selDef.label}`} red sub={untested("stylekit.subkit-delete")} disabled={no("stylekit.subkit-delete")} data-act="delete-subkit" onClick={gate("stylekit.subkit-delete", K.deleteSubKit)} />}
      </Group>
      {K.showCats && (
        <Group header="Categories → Kits" footer="Every category in the product catalogue and the kit it uses. Pick a kit to move a whole category.">
          {K.catRows.map((c) => {
            const picked = K.kit._routes?.categories?.[c.key] && defs[K.kit._routes.categories[c.key]] ? K.kit._routes.categories[c.key] : "";
            const auto = SK_CATEGORY_KIT[c.key] ? `Automatic (${defs[SK_CATEGORY_KIT[c.key]]?.label || SK_CATEGORY_KIT[c.key]})` : "House-style default";
            return <PickerRow key={c.key} label={`${c.label} · ${c.n}`} title={c.label} value={picked} hint={untested("stylekit.category")} disabled={no("stylekit.category")} onChange={gate("stylekit.category", (v) => K.assignCategory(c.key, v))} options={[{ value: "", label: auto }, ...kitChoices]} />;
          })}
        </Group>
      )}

      <Group header={`${selDef.parent ? `${defs[selDef.parent]?.label} › ` : ""}${selDef.label} · covers ${covers} product${covers === 1 ? "" : "s"}`}
        footer={K.enabled.length === 0
          ? <Warn text={skBaseKits.includes(sel) ? "No enabled references. House-style runs for this kit will fail until you add some." : `No photos yet. Its products use ${K.fallbackFor(sel)} until you add some.`} />
          : `${K.enabled.length} enabled · first ${Math.min(K.enabled.length, STYLE_KIT_MAX_SENT)} sent per generation.${K.msg ? ` ${K.msg}` : ""}`}>
        {sel === "clothing" && <Chips label="Label uploads as" value={K.uploadKind} onChange={K.setUploadKind} options={STYLE_KIT_KINDS.map((k) => [k, k])} />}
        {sel === "clothing" && <KindsHint />}
        <Row title={K.uploading ? "Uploading…" : "Add Reference Photos"} button sub={untested("stylekit.refs-add")} disabled={K.uploading || no("stylekit.refs-add")} data-act="add-refs" onClick={gate("stylekit.refs-add", () => K.fileRef.current?.click())} />
        <input ref={K.fileRef} type="file" accept="image/*" multiple hidden onChange={gate("stylekit.refs-add", K.handleFiles)} />
      </Group>
      {K.enabled.length === 0 && K.msg && <div className="nx-t-fn nx-l2" style={{ padding: "0 var(--m-side) 12px" }}>{K.msg}</div>}

      {K.refsArr.length === 0 ? <State icon="photos" title="No References Yet" text={`Add the photos that define the Marathon look for ${selDef.label}.`} />
        : K.groups.map((g) => g.items.map((r, i) => {
          const on = r.enabled !== false, sent = K.sentIds.has(r.id);
          return (
            <Group key={r.id} header={i === 0 && g.kind ? `${g.kind} · ${g.items.length}` : null}>
              <Row title={sent ? "Sent" : on ? "Enabled" : "Off"} sub={sel === "clothing" ? r.kind || "other" : null}
                right={<span style={{ display: "flex", alignItems: "center", gap: 4 }}><Switch on={on} disabled={no("stylekit.ref-toggle")} label="Use this reference" onChange={gate("stylekit.ref-toggle", () => K.toggleRef(r))} /><IconButton icon="close" disabled={no("stylekit.ref-delete")} label="Delete reference" onClick={gate("stylekit.ref-delete", () => K.deleteRef(r))} /><Untested job="stylekit.ref-toggle" /></span>}
                data-ref={r.id} />
              <div style={{ padding: "0 var(--m-side) 10px" }}><span style={{ opacity: on ? 1 : .35, display: "block" }}><Photo src={r.url} size={120} radius={10} icon="photos" /></span></div>
              {sel === "clothing" && <PickerRow label="Label" value={r.kind || "other"} hint={untested("stylekit.ref-kind")} disabled={no("stylekit.ref-kind")} onChange={gate("stylekit.ref-kind", (k) => K.setRefKind(r, k))} options={STYLE_KIT_KINDS.map((k) => ({ value: k, label: k }))} />}
              <PickerRow label="Move to Kit" title="Move to Kit" value={null} placeholder="Choose" hint={untested("stylekit.ref-move")} disabled={no("stylekit.ref-move")} onChange={gate("stylekit.ref-move", (to) => K.moveRef(r, to))} options={kitChoices.filter((o) => o.value !== sel)} />
            </Group>
          );
        }))}

      <Group header={`Products Assigned to ${selDef.label}`} footer={`${K.assignedHere.length} by hand · the rest come from their category`}>
        {K.assignedHere.map((p) => <Row key={p.id} title={p.name || p.id} sub={untested("stylekit.product")} right={<IconButton icon="close" disabled={no("stylekit.product")} label={`Unassign ${p.name || p.id}`} onClick={gate("stylekit.product", () => K.assignProduct(p.id, null))} />} />)}
      </Group>
      <Search value={K.prodQ} onChange={K.setProdQ} placeholder={`Find a product to put in ${selDef.label}`} />
      {K.prodHits.length > 0 && (
        <div>
          {K.prodHits.map((p) => {
            const here = K.productRoutes[p.id] === sel, now = skCoveringKit(p, p.id, K.kit);
            return (
              <div key={p.id} className="nx-item" style={{ "--nx-ph": "44px" }}>
                <ProductPic product={p} size={44} radius={8} />
                <span className="nx-row__t"><span className="nx-clip">{p.name || p.id}</span><span className="nx-t-fn nx-l2 nx-clip">now {defs[now]?.label || now}</span></span>
                <button type="button" className={here ? "nx-cap nx-cap--tint nx-live" : "nx-cap nx-cap--grey nx-live"} disabled={no("stylekit.product")} onClick={gate("stylekit.product", () => K.assignProduct(p.id, here ? null : sel))}>{here ? "In This Kit" : putIn(selDef.label)}</button><Untested job="stylekit.product" />
              </div>
            );
          })}
        </div>
      )}

      <Group header={`Locked Prompt · ${selDef.label} · ${K.isCustomPrompt ? "custom" : "built-in default"}`}
        footer="The prompt locks scene rules (product identity, layout, no reference-product leakage); the reference photos are the authority on the exact backdrop, angle, lighting and framing, never on the product. Product name and any regenerate fix-note are added automatically per product.">
        <TextArea label="Prompt" value={K.shownPrompt} onChange={K.setDraft} rows={9} maxRows={16} spellCheck={false} />
      </Group>
      <div style={{ display: "grid", gap: 8, padding: "0 var(--m-side) 24px" }}>
        <Button data-act="save-prompt" busy={K.savingPrompt} disabled={!K.promptDirty || no("stylekit.prompt-save")} onClick={gate("stylekit.prompt-save", K.savePrompt)}>Save Prompt</Button>
        <Untested job="stylekit.prompt-save" />
        {(K.isCustomPrompt || K.draft !== null) && <Button kind="plain" disabled={K.savingPrompt || no("stylekit.prompt-reset")} onClick={gate("stylekit.prompt-reset", K.resetPrompt)}>Reset to Default</Button>}
        {(K.isCustomPrompt || K.draft !== null) && <Untested job="stylekit.prompt-reset" />}
      </div>
    </Page>
  );
}
