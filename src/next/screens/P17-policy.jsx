// P17-policy: Engine Policy (stock.settings.engine) and one category or group (stock.settings.engine.category).
// Drawing only. Everything they show and do comes from useEnginePolicyHost (src/next/hosts/P17-policy-engine.jsx,
// the old card's logic copied word for word) and from enginePolicyCore.js. The few lines of logic that live inside
// the old card's small drawn parts (MemberList, SizeRows, SizeGaps, PreviewPanel, CentralFedPanel, ...) are copied
// here word for word between @copy markers and proven by src/next/hosts/P17-policy.copy.test.js.
// GATE: the screens' card is engine_policy (access.js asks enginePolicyVisibleForViewer); the host asks it again
// before it mounts, and the screens ask it a third time (Refused), as the old card's three gates did.
import React, { useEffect, useRef, useState } from "react";
import { enginePolicyVisibleForViewer } from "../../config/enginePolicy";
import {
  COLUMN_LABELS, FIELD_ORDER, editorRows, isPerSizeRow, bySizeRank, sizeLabel,
  policyGaps, previewVerdict, firstSentence,
} from "../../components/stock/enginePolicyCore";
import { divisionHistoryLine, divisionRevertRetired, policyFollowHistoryLine } from "../../components/stock/EnginePolicyCard.jsx";
import {
  useEnginePolicyHost, mayWrite, JOBS, locLabel, fmtWhen, rowSeed, categoryChips, carriedCount, headlineNumber, whoLabel, ownNumbers, SHORT_LOC,
} from "../hosts/P17-policy-engine.jsx";
import { useRoot } from "../engine";
import { Button, Group, IconButton, Menu, NavRow, Page, Photo, Row, Search, Sheet, SkeletonRows, State, Warn, showToast } from "../kit";
import { CurrentAppRow } from "../parts";
import { useNav, useScreen } from "../nav";
import { SCREENS } from "../registry";
import { useGrow } from "./shared";
import { NOT_TESTED, viewerOf } from "../packages/P17-policy.js";
import { NumBox, Tags, plural, historyFor } from "./P17-policy-parts.jsx";

// THE ONE WRITE SWITCH: one key per write job, kept with the handlers in the host (JOBS, mayWrite).
const TONE = { gray: undefined, green: "nx-green", amber: "nx-yellow", blue: "nx-amber", red: "nx-red" };
const chipTags = (c) => categoryChips(c).map((ch) => ({ text: ch.text, tone: TONE[ch.tone] }));

/** The old card's refusal (EnginePolicyCard.jsx Refused), for anyone who reaches a screen without the gate. */
function Refused({ title }) {
  return <Page title={title} large={false}><State icon="warning" title="You Don't Have Access to Engine Policy" text="Ask an admin if you need it." /></Page>;
}
const useGate = () => { const app = useRoot(); return !!app && enginePolicyVisibleForViewer(viewerOf(app)); };

/** The card's note (flash): shown for as long as the card shows it (9 seconds, the engine's own timer). */
function useNote(E) {
  const note = E?.note;
  useEffect(() => { if (note) showToast({ bad: note.kind !== "ok", text: note.text, icon: "check" }, 0); else showToast(null); }, [note]);
}

// ═══ THE LIST ═══
export function EnginePolicy() {
  const ok = useGate();
  if (!ok) return <Refused title="Engine Policy" />;
  return <EnginePolicyList />;
}

function EnginePolicyList() {
  const E = useEnginePolicyHost(), nav = useNav(), scr = useScreen();
  useNote(E);
  // This screen in front means no category is open: the old card shows its list only then.
  useEffect(() => { if (E && scr.active && scr.top && E.openKey) E.closeAll(); }, [E, scr.active, scr.top]);   // eslint-disable-line react-hooks/exhaustive-deps
  const list = E?.shownCategories || [];
  const [n, end] = useGrow(list.length, E?.find);
  if (!E) return <Page title="Engine Policy"><SkeletonRows n={8} photo={44} /></Page>;
  const { loading, error, census, find } = E;
  const busy = !!E.busy, ready = !loading && !error;
  const go = (c) => nav.push("stock.settings.engine.category", { cat: c.key, from: c.underGroup || "", title: c.label });
  return (
    <Page title="Engine Policy" context={<div className="nx-t-fn nx-l2">{E.stamp ? `Last changed ${fmtWhen(E.stamp.at)}` : "No changes recorded yet"}</div>}
      trail={<IconButton icon="returns" label="Refresh" disabled={loading} onClick={() => E.load(true)} data-act="refresh" />}
      under={ready ? <Search value={find} onChange={E.setFind} placeholder="Find a category" /> : null} stick={ready ? 56 : 0}>
      <CurrentAppRow screen="stock.settings" may={[mayWrite(JOBS.follow), mayWrite(JOBS.centralFed), mayWrite(JOBS.revert)]} />
      <Group>
        <Row title="Governed" value={loading ? "…" : `${E.governed} of ${E.allCats.length}`} />
        <Row title="Next Scan" value={E.scan.label} />
        <Row title="Refills per Scan" value={census?.cap ?? "…"} />
        <Row title="Old Rows" value={loading ? "…" : String(E.oldRows)} />
      </Group>
      {SCREENS["stock.settings.seating"] && <Group><NavRow to="stock.settings.seating" icon="pin" title="Seating" sub="Where each product sits" /><NavRow to="stock.settings.seating" params={{ seg: "arming" }} icon="pin" title="Arming" sub="What each hub carries" /></Group>}
      {loading && <><div className="nx-note nx-t-fn nx-l2" role="status">Reading the policy…</div><SkeletonRows n={8} photo={44} /></>}
      {!loading && error && <State icon="warning" title="Could Not Read the Policy" text={error} action={{ text: "Try Again", onClick: () => E.load(true) }} />}

      {ready && census?.concreteDivision && <ConcreteDivision policy={census.concreteDivision} keeps={census.divisionKeeps} />}
      {ready && Object.keys(census?.policyFollowAllowed || {}).map((loc) => (
        <PolicyFollow key={loc} location={loc} follows={census?.policyFollow?.[loc] ?? null} options={census.policyFollowAllowed[loc] || []} busy={busy}
          onSave={(leader) => E.savePolicyFollow(loc, leader, census?.policyFollowStored ? (census.policyFollowStored[loc] ?? null) : (census?.policyFollow?.[loc] ?? null))} />
      ))}
      {ready && !census?.concreteDivision && (census?.centralFedStores || []).map((loc) => (
        <CentralFed key={loc} location={loc} perSize={census?.centralFedClothing?.[loc] ?? null} busy={busy} onSave={(x) => E.saveCentralFed(loc, x)} />
      ))}

      {ready && list.length > 0 && (
        <Group header="Categories" inset={70}>
          {list.slice(0, n).map((c) => (
            <Row key={c.key} data-category-row={c.key} onClick={() => go(c)} chevron aria-label={`Open ${c.label}`}
              title={<span style={{ display: "flex", gap: 12, alignItems: "center" }}><Photo src={c.imageUrl} size={44} icon="tag" radius={10} />
                <span style={{ display: "grid", gap: 4, minWidth: 0 }}>
                  <span className="nx-clip">{c.underGroup ? `${c.label}` : c.label}</span>
                  <span className="nx-t-fn nx-l2">{`${c.underGroup ? `In ${allLabel(E, c.underGroup)} · ` : ""}${c.products == null ? "—" : plural(c.products, "product")} · ${c.units ?? "—"} on hand`}</span>
                  <Tags items={chipTags(c)} />
                </span></span>} />
          ))}
          {end}
        </Group>
      )}
      {ready && find.trim() && !list.length && (
        <State icon="search" title="No Category Found" text={`No category called “${find.trim()}”. A new category is added in Admin → Categories; it then appears here as “no policy”.`} />
      )}
      {ready && !find.trim() && <OutsideTheList outside={E.outside} />}
      {ready && <History entries={census?.history} onRevert={E.revert} busy={E.busy} nameOf={(k) => allLabel(E, k)} />}
    </Page>
  );
}
const allLabel = (E, key) => E.allEntries.find((x) => x.key === key)?.label || key;

// ── What the catalogue holds that no row speaks for (EnginePolicyCard.jsx OutsideTheList) ──
function OutsideTheList({ outside }) {
  if (!outside || (!outside.noCategory && !outside.unlisted.length)) return null;
  return (
    // The old card's words (EnginePolicyCard.jsx:1157-1179), drawn as rows.
    <Group header="Outside the List" footer="A category is given in Admin → Categories; the products then follow that category's row here.">
      {outside.noCategory > 0 && <Row title="No Category" value={plural(outside.noCategory, "product")} data-outside-list
        sub={<>
          {`${outside.noCategory} ${outside.noCategory === 1 ? "product has" : "products have"} no category, so no policy on this card can reach ${outside.noCategory === 1 ? "it" : "them"}. Give ${outside.noCategory === 1 ? "it" : "them"} a category in Admin → Categories → Assign; ${outside.noCategory === 1 ? "it" : "they"} then follow${outside.noCategory === 1 ? "s" : ""} that category's row here.`}
          <Tags items={[{ text: "no policy" }, ...outside.noCategoryBy.slice(0, 8).map((b) => ({ text: `${b.products} · ${b.label}` })), ...(outside.noCategoryBy.length > 8 ? [{ text: `+${outside.noCategoryBy.length - 8} more` }] : [])]} />
        </>} />}
      {outside.unlisted.map((u) => <Row key={u.key} data-unlisted={u.key} title={u.key} value={plural(u.products, "product")}
        sub={<>{`${u.products} ${u.products === 1 ? "product carries" : "products carry"} this category, and it is not in the category list. Add it in Admin → Categories and it appears above, ready to arm.`}
          <Tags items={[{ text: "no policy" }, { text: "not in the category list" }]} /></>} />)}
    </Group>
  );
}

// ── The Concrete division (read only) ──
function ConcreteDivision({ policy, keeps }) {
/*@copy components/stock/EnginePolicyCard.jsx:1930-1930 (guarded: word for word, proven by src/next/hosts/P17-policy.copy.test.js)*/
  const shop = policy?.shopOnly || {};
/*@end components/stock/EnginePolicyCard.jsx:1930-1930*/
  return (
    <Group header="Concrete Division" footer="Everything except footwear, at Pine and Concrete. Perfume at Concrete: its own perfume number. Hub 3 holds footwear only; its sneakers are on the footwear policy.">
      <Row title="Kept in the Shop, From Central" sub={`${shop.perSize ?? "—"} per size, ${shop.oneSize ?? "—"} per design with no size`} />
      {keeps && [["concrete", "Concrete Keeps"], ["marathon-pine", "Pine Keeps"]].map(([loc, label]) => (
        <Row key={loc} title={label} value={`${keeps[loc]?.products ?? 0} product${keeps[loc]?.products === 1 ? "" : "s"} · ${keeps[loc]?.cells ?? 0} sizes`} />
      ))}
    </Group>
  );
}

// ── Pine follows Trophy ──
function PolicyFollow({ location, follows, options = [], busy, onSave }) {
/*@copy components/stock/EnginePolicyCard.jsx:1903-1905 (guarded: word for word, proven by src/next/hosts/P17-policy.copy.test.js)*/
  const name = SHORT_LOC[location] || locLabel(location);
  const leader = follows || options[0] || null;
  if (!leader) return null;
/*@end components/stock/EnginePolicyCard.jsx:1903-1905*/
  const on = mayWrite(JOBS.follow);
  return (
    <Group header={follows ? `${name} follows ${locLabel(follows)}` : `${name} does not follow ${locLabel(leader)}`}
      footer={follows
        // The old card's words, whole (EnginePolicyCard.jsx:1915).
        ? `Every product ${name} already carries keeps what ${locLabel(follows)}'s policy says for it: the same keep, minimum and ask-at, by category, by size and by product. Change ${locLabel(follows)}'s numbers and ${name} follows at the next scan. Nothing is added to ${name}, a product switched off at ${name} stays off, and its stock still comes from Central (sneakers from Hub 3). Where ${locLabel(follows)} has no policy for a category, Marathon PE's applies; where neither has one, ${name} keeps the Concrete division numbers.${location === "concrete" ? " Perfume is the exception: Concrete keeps every perfume at its own perfume number." : ""}`
        : `${name} is on its own numbers. Switch this on and every product ${name} already carries keeps what ${locLabel(leader)}'s policy says for it.`}>
      {follows
        ? <Row title={`Stop Following ${locLabel(follows)}`} sub={on ? undefined : NOT_TESTED} button data-action="policy-follow-off" disabled={!!busy || !on} onClick={() => onSave(null)} />
        : <Row title={`Make ${name} Follow ${locLabel(leader)}`} sub={on ? undefined : NOT_TESTED} button data-action="policy-follow-on" disabled={!!busy || !on} onClick={() => onSave(leader)} />}
    </Group>
  );
}

// ── Central-fed clothing ──
function CentralFed({ location, perSize, busy, onSave }) {
/*@copy components/stock/EnginePolicyCard.jsx:1956-1960 (guarded: word for word, proven by src/next/hosts/P17-policy.copy.test.js)*/
  const [draft, setDraft] = useState(perSize === null ? "" : String(perSize));
  useEffect(() => { setDraft(perSize === null ? "" : String(perSize)); }, [perSize]);
  const n = Number(draft);
  const valid = Number.isInteger(n) && n >= 1 && n <= 99;
  const name = location === "concrete" ? "Concrete" : location;
/*@end components/stock/EnginePolicyCard.jsx:1956-1960*/
  const on = mayWrite(JOBS.centralFed);
  return (
    <Group header={`${name} — Clothing Kept in the Shop`} footer={(perSize === null ? `Off. ${name}'s clothing follows the normal route.` : `${perSize} of every size, refilled straight from Central. Nothing goes to Hub 3 for ${name} clothing.`) + (on ? "" : ` ${NOT_TESTED}.`)}>
      {/* The old box keeps digits only, two at most (EnginePolicyCard.jsx:1971). */}
      <Row title="Per Size" right={<NumBox value={draft} onChange={(v) => setDraft(v.replace(/[^0-9]/g, "").slice(0, 2))} label={`${name} clothing per size`} />} />
      <Row title="Save" button data-act="central-fed-save" disabled={!!busy || !valid || n === perSize || !on} onClick={() => onSave(n)} />
      {perSize !== null && <Row title="Switch Off" button red data-act="central-fed-off" disabled={!!busy || !on} onClick={() => onSave(null)} />}
    </Group>
  );
}

// ── Change history (EnginePolicyCard.jsx History) ──
// Words only (S145-EYES 13, 34): places by their names, fields by the column names the editor shows (COLUMN_LABELS),
// categories by their labels, no status words when an entry has none. Which entries, and Revert, are as before.
const FIELD_WORD = (f) => COLUMN_LABELS[f] || f;
function History({ entries, onRevert, busy, header = "Change History", nameOf = (k) => k }) {
/*@copy components/stock/EnginePolicyCard.jsx:1820-1821 (guarded: word for word, proven by src/next/hosts/P17-policy.copy.test.js)*/
  const list = (entries || []).slice(0, 20);
  if (!list.length) return null;
/*@end components/stock/EnginePolicyCard.jsx:1820-1821*/
  const on = mayWrite(JOBS.revert);
  return (
    <Group header={header} footer={on ? null : `Revert: ${NOT_TESTED}`}>
      {list.map((h) => {
        const what = h.kind === "targets" ? (h.productName || h.pid) : h.kind === "centralFed" ? `${locLabel(h.location)} clothing per size` : h.kind === "policyFollow" ? `${locLabel(h.location)} follows` : ((h.categoryKey || h.groupKey) ? nameOf(h.categoryKey || h.groupKey) : "Old Rows");
        const tags = [h.kind === "group" && "Group", h.kind === "rows" && plural(h.rowCount || 0, "Old Row"), h.kind === "targets" && locLabel(h.loc)].filter(Boolean);
        const line = (h.changes || []).slice(0, 3).map((ch) =>
          `${ch.loc ? `${locLabel(ch.loc)} ` : ""}${ch.sizeKey ? `${sizeLabel(ch.sizeKey)} ` : ""}${ch.size ? `${sizeLabel(ch.size)} ` : ""}${FIELD_WORD(ch.field)} ${ch.from ?? "not set"} → ${ch.to ?? "not set"}`).join(", ") || (h.kind === "group" ? "Group" : h.kind === "centralFed" ? `${h.before ?? "off"} → ${h.after ?? "off"}` : h.kind === "concreteDivision" ? divisionHistoryLine(h) : h.kind === "policyFollow" ? policyFollowHistoryLine(h) : "no field changes");
        const canRevert = h.status === "applied" && h.kind !== "rows" && !divisionRevertRetired(h);
        return (
          <Row key={h.id} data-history={h.id} title={<>{what}{tags.length > 0 && <span className="nx-l2">{` · ${tags.join(" · ")}`}</span>}{h.status && h.status !== "applied" && <span className={h.status === "aborted_on_drift" ? "nx-yellow" : "nx-red"}>{` · ${h.status === "aborted_on_drift" ? "not applied — changed underneath" : h.status}`}</span>}</>}
            sub={`${fmtWhen(h.at)}${whoLabel(h.by) ? ` · ${whoLabel(h.by)}` : ""} · ${line}${(h.changes || []).length > 3 ? ` +${h.changes.length - 3}` : ""}`}
            right={canRevert ? <button type="button" className="nx-cap nx-cap--grey" data-act="revert" disabled={!!busy || !on} onClick={() => onRevert(h)}>Revert</button> : null} />
        );
      })}
    </Group>
  );
}

// ═══ ONE CATEGORY OR GROUP ═══
export function EngineCategory(props) {
  const ok = useGate();
  if (!ok) return <Refused title={props.title || "Category"} />;
  return <CategoryBody catKey={props.cat} from={props.from} title={props.title} />;
}


function CategoryBody({ catKey, from, title }) {
  const E = useEnginePolicyHost(), nav = useNav(), scr = useScreen();
  useNote(E);
  const mine = useRef(false);
  // The engine holds ONE open category, as the old card does. This screen in front opens its own (openCategory,
  // from its group when it was opened from one). When the engine closes it by itself (after a save or a revert, the
  // old card's closeAll), the screen goes back, as the old card went back to the list or the group.
  useEffect(() => {
    if (!E?.census || !scr.active || !scr.top) { if (!scr.active) mine.current = false; return; }
    if (E.openKey === catKey) { mine.current = true; return; }
    if (mine.current) { mine.current = false; nav.pop(); return; }
    const entry = E.allEntries.find((x) => x.key === catKey);
    if (entry) { mine.current = true; E.openCategory(entry, from ? E.allEntries.find((x) => x.key === from) || null : null); }
  }, [E, E?.census, E?.openKey, scr.active, scr.top, catKey, from, nav]);   // eslint-disable-line react-hooks/exhaustive-deps

  const c = E?.open && E.openKey === catKey ? E.open : null;
  if (!E || !c) {
    const missing = E?.census && !E.allEntries.some((x) => x.key === catKey);
    return <Page title={title || "Category"} large={false}>{missing ? <State icon="tag" title="This Category Is No Longer Here" /> : E?.error ? <State icon="warning" title="Could Not Read the Policy" text={E.error} action={{ text: "Try Again", onClick: () => E.load(true) }} /> : <SkeletonRows n={6} photo={0} />}</Page>;
  }
  return <CategoryDetail E={E} c={c} />;
}

function CategoryDetail({ E, c }) {
  const nav = useNav();
  const { parent, destinations, draft, errors, census, banner, preview, keyNow, busy, scan, saveable, panel } = E;
/*@copy components/stock/EnginePolicyCard.jsx:1216-1222 (guarded: word for word, proven by src/next/hosts/P17-policy.copy.test.js)*/
  const armed = c.armedEffective || [];
  // The links that are on (policyFollow.js): { "marathon-pine": "trophy" }.
  const linkedTo = census?.policyFollow || null;
  const locRows = editorRows({ entry: c.effectiveEntry || c.entry, carriage: c.carriage, destinations, follows: c.follows });
  const headline = armed.length
    ? armed.map((l) => `${locLabel(l)} ${headlineNumber(c.effectiveEntry?.[l])}`).join(" · ")
    : "No policy";
/*@end components/stock/EnginePolicyCard.jsx:1216-1222*/
  const on = mayWrite(JOBS.save), rowsOn = mayWrite(JOBS.rows);
  const back = () => nav.pop();   // the old Back: to the group it was opened from, or to the list
  return (
    <>
      <Page title={c.label} large={false}
        trail={<Menu label="Category actions" items={[
          { text: "Policy History", icon: "clock", onClick: () => E.setPanel("history") },
          ...(c.ownRowCells > 0 ? [{ text: `${plural(c.ownRowCells, "Old Row")}`, icon: "stack", onClick: () => E.openRows(c.key, null) }] : []),
        ]} />}
        footer={<div className="nx-foot">{!on && <div className="nx-t-fn nx-yellow">{NOT_TESTED}</div>}
          <Button data-act="save-policy" busy={busy === "save"} disabled={!saveable || !on} onClick={E.save}>Save Policy</Button></div>}>
        <CurrentAppRow screen="stock.settings" may={[on, rowsOn, mayWrite(JOBS.revert), ...(c.isGroup ? [mayWrite(JOBS.group)] : [])]} />
        <div style={{ display: "flex", gap: 14, alignItems: "flex-start", padding: "12px var(--m-side) 16px" }}>
          <Photo src={c.imageUrl} size={64} icon="tag" radius={14} />
          <div style={{ display: "grid", gap: 6, minWidth: 0 }}>
            <h1 className="nx-t-t3" style={{ margin: 0 }}>{c.label}</h1>
            {/* The "N old rows" chip opens those rows, as the old card's chip does (EnginePolicyCard.jsx:1235-1238). */}
            <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
              {categoryChips(c).map((ch, i) => ch.rows
                // The tag is drawn 24px high; the button around it is the 44px target.
                ? <button key={i} type="button" data-act="old-rows-chip" title="Open these rows and edit them" aria-label={`${ch.text}: open these rows and edit them`}
                    style={{ background: "none", border: 0, padding: 0, margin: "-10px 0", minHeight: 44, minWidth: 44, display: "inline-flex", alignItems: "center", cursor: "pointer", font: "inherit", color: "inherit" }}
                    onClick={() => E.openRows(c.key, null)}>
                    <span className={`nx-tag ${TONE[ch.tone] || ""}`} style={{ textDecoration: "underline", textUnderlineOffset: 2 }}>{ch.text}</span></button>
                : <span key={i} className={`nx-tag ${TONE[ch.tone] || ""}`}>{ch.text}</span>)}
            </div>
            <span className="nx-t-fn nx-l2">{headline}</span>
          </div>
        </div>

        {!c.isGroup && c.footwearMember && !ownNumbers(c) ? (
          <Group footer={`Footwear is set once, on ${parent?.label || c.groupLabel || "Footwear"}. Change the numbers there.`}>
            {parent && <Row title={`Open ${parent.label} to Set ${c.label}'s Sizes`} button data-open-group onClick={back} />}
          </Group>
        ) : !c.isGroup && c.memberOfGroup && (
          <div className="nx-note nx-t-fn">{`Saving here gives ${c.label} its own numbers. They beat ${parent?.label || c.groupLabel || "the group"}'s.`}</div>
        )}

        {!c.isGroup && <SizeGaps c={c} whose={c.policySource === "group" ? (parent?.label || c.groupLabel || "its group") : null} />}

        {(c.footwearDrift || []).length > 0 && (
          <Group header="Footwear Is Not One Policy">{c.footwearDrift.map((d, i) => <Row key={i} title={<span className="nx-red">{d.detail}</span>} />)}</Group>
        )}

        {c.isGroup && <MemberList g={c} E={E} />}

        <Group>
          <Row title="On Hand" value={String(c.units ?? "—")} />
          <Row title="Products" value={String(c.products ?? "—")} />
          <Row title="Locations" value={String(carriedCount(c))} />
          <Row title="Old Rows" data-act="old-rows" value={String(c.ownRowCells || 0)} chevron={c.ownRowCells > 0} onClick={c.ownRowCells > 0 ? () => E.openRows(c.key, null) : undefined} />
        </Group>

        <LocationBoxes E={E} c={c} rows={locRows} linkedTo={linkedTo} />

        {banner.length > 0 && (
          <Group header={`${plural(banner.length, "Change")} Not Yet Saved`} footer={banner.length > 40 ? `…and ${banner.length - 40} more` : null}>
            {banner.slice(0, 40).map((ch, i) => <Row key={i} title={ch.loc ? locLabel(ch.loc) : ch.label} sub={ch.text || `${ch.label}: ${ch.from} → ${ch.to}`} />)}
          </Group>
        )}

        <PreviewPanel preview={preview} keyNow={keyNow} cap={census?.cap} busy={busy} errors={errors} onRun={E.runPreview} />
      </Page>

      <Sheet open={panel === "history"} onClose={() => E.setPanel("")} title="Policy History" detent="large">
        {panel === "history" && (
          // Which entries belong to this screen: EnginePolicyCard.jsx:1289-1291, the same test.
          <History header="" busy={busy} onRevert={E.revert} entries={historyFor(census, c)} nameOf={(k) => allLabel(E, k)} />
        )}
      </Sheet>
      <Sheet open={panel === "rows"} onClose={() => E.setPanel("")} title="Old Rows" detent="large"
        footer={Object.keys(E.rowDraft).length > 0 ? <>{!rowsOn && <div className="nx-t-fn nx-yellow" style={{ paddingBottom: 6 }}>{NOT_TESTED}</div>}<Button data-act="save-rows" busy={busy === "rows-save"} disabled={!!busy || !rowsOn} onClick={E.saveRows}>{`Save ${plural(Object.keys(E.rowDraft).length, "Row")}`}</Button></> : null}>
        {panel === "rows" && <RowsPanel E={E} c={c} />}
      </Sheet>
    </>
  );
}

// ── Sizes with no number (EnginePolicyCard.jsx SizeGaps) ──
function SizeGaps({ c, whose }) {
/*@copy components/stock/EnginePolicyCard.jsx:1123-1128 (guarded: word for word, proven by src/next/hosts/P17-policy.copy.test.js)*/
  const gaps = policyGaps(c);
  const locs = Object.keys(gaps);
  // Only a SIZED category has a size list to add to (a one-size category's
  // stray S/M cells are old rows, a different matter with its own chip).
  const extra = (c.sizeRun || []).length ? (c.sizeRunExtra || []) : [];
  if (!locs.length && !extra.length) return null;
/*@end components/stock/EnginePolicyCard.jsx:1123-1128*/
  return (
    <Group header="Sizes With No Number" footer="A product with its own target row is still kept by that row.">
      {locs.map((loc) => (
        <Row key={loc} title={locLabel(loc)} sub={`${gaps[loc].all ? "None of its sizes has a number" : "No number"} for ${gaps[loc].missing.map(sizeLabel).join(", ")}. This policy keeps ${gaps[loc].all ? "nothing of this category" : "none of those sizes"} there until ${whose ? `they are set on ${whose}` : "they are set below"}.`} />
      ))}
      {extra.length > 0 && <Row title="Outside the Size List" sub={`Products here also come in ${extra.map(sizeLabel).join(", ")}. Add ${extra.length === 1 ? "it" : "them"} to the size list in Admin → Categories and ${extra.length === 1 ? "it" : "they"} can be given a number too.`} />}
    </Group>
  );
}

// ── The members of a group (EnginePolicyCard.jsx MemberList) ──
function MemberList({ g, E }) {
  const nav = useNav();
  const groupable = E.groupable, busy = E.busy;
/*@copy components/stock/EnginePolicyCard.jsx:1343-1354 (guarded: word for word, proven by src/next/hosts/P17-policy.copy.test.js)*/
  const members = g.members || [];
  const [adding, setAdding] = useState(false);
  // ONLY CATEGORIES WHOSE RUN OVERLAPS THE GROUP'S ARE SUGGESTED FIRST. A group
  // is one set of numbers keyed by size; a category sharing not one size with
  // it would be armed by numbers that reach none of its cells. kids-shoes
  // (26-33) inside a 3-13 footwear group is exactly that, and it is why the
  // ones that do not overlap are listed second and marked, rather than hidden:
  // grouping them is legal, occasionally right, and never the default.
  const run = new Set(g.sizeRun || []);
  const overlaps = (c) => !run.size || (c.sizeRun || []).some((s) => run.has(s));
  const candidates = groupable.filter((c) => !(g.memberCategoryKeys || []).includes(c.key));
  const sorted = [...candidates].sort((a, b) => (overlaps(b) - overlaps(a)) || a.label.localeCompare(b.label));
/*@end components/stock/EnginePolicyCard.jsx:1343-1354*/
  const on = mayWrite(JOBS.group);
  return (
    <>
      <Group header="Categories in This Group" footer={`A category's own numbers beat the group's.${on ? "" : ` ${NOT_TESTED}.`}`}>
        <Row title={g.armed ? "Turn Off This Group" : "Arm This Group"} button red={!!g.armed} data-act="arm-group" disabled={!!busy || !on} onClick={E.toggleArmed} />
        {members.map((m) => (
          <Row key={m.key} title={m.label} sub={`${plural(m.products, "product")} · ${m.units} on hand${m.ownPolicy ? " · own numbers" : ""}`} chevron aria-label={`Open member ${m.label}`}
            onClick={() => nav.push("stock.settings.engine.category", { cat: m.key, from: g.key, title: m.label })} />
        ))}
      </Group>
      <Group footer={on ? null : NOT_TESTED}>
        {members.map((m) => <Row key={`x-${m.key}`} title={`Take ${m.label} Out`} button red disabled={!!busy || !on} aria-label={`Remove ${m.label} from the group`} onClick={() => E.removeMember(m.key)} />)}
        {sorted.length > 0 && <Row title="Add a Category…" button disabled={!!busy || !on} onClick={() => setAdding(true)} data-act="add-member" />}
      </Group>
      <Sheet open={adding} onClose={() => setAdding(false)} title="Add a Category" detent="large">
        <Group footer="Categories that share no size with this group's run are listed last.">
          {sorted.map((c) => (
            <Row key={c.key} title={c.label} value={String(c.products ?? "—")} sub={overlaps(c) ? undefined : "Different sizes"} button disabled={!!busy || !on}
              onClick={() => { setAdding(false); E.addMember(c.key); }} />
          ))}
        </Group>
      </Sheet>
    </>
  );
}

// ── One box per location (EnginePolicyCard.jsx LocationBoxes, NumInputs, ColumnHeads) ──
function NumInputs({ row, err, onChange, ariaPrefix }) {
  return (
    <span style={{ display: "flex", gap: 6 }}>
      {FIELD_ORDER.map((f) => (
        <NumBox key={f} width={56} value={row?.[f] ?? ""} onChange={(v) => onChange(f, v)} placeholder={f === "reorderPoint" ? "—" : ""}
          label={`${ariaPrefix} ${COLUMN_LABELS[f]}`} bad={err} />
      ))}
    </span>
  );
}
const Heads = () => <span className="nx-t-c1 nx-l2" style={{ display: "flex", gap: 6 }}>{FIELD_ORDER.map((f) => <span key={f} style={{ width: 56, textAlign: "center" }}>{COLUMN_LABELS[f]}</span>)}</span>;

function LocationBoxes({ E, c, rows, linkedTo }) {
  const { draft, errors } = E;
  const sizeRun = c.sizeRun || [];
/*@copy components/stock/EnginePolicyCard.jsx:1464-1464 (guarded: word for word, proven by src/next/hosts/P17-policy.copy.test.js)*/
  const canPerSize = sizeRun.length > 0;
/*@end components/stock/EnginePolicyCard.jsx:1464-1464*/
  return (
    <>
      {rows.map((r) => {
/*@copy components/stock/EnginePolicyCard.jsx:1469-1471 (guarded: word for word, proven by src/next/hosts/P17-policy.copy.test.js)*/
        const row = draft[r.loc];
        const inDraft = !!row;
        const perSize = isPerSizeRow(row);
/*@end components/stock/EnginePolicyCard.jsx:1469-1471*/
        const follows = !inDraft && r.follows
          ? (linkedTo?.[r.loc] === r.follows ? `Follows ${locLabel(r.follows)}: the products it carries keep ${locLabel(r.follows)}'s numbers.` : `Follows ${locLabel(r.follows)}: no numbers of its own for this category. Give it numbers here only if it should differ.`)
          : null;
        return (
          <Group key={r.loc} header={locLabel(r.loc)} footer={errors[r.loc] ? <Warn text={errors[r.loc]} /> : follows}>
            {/* The old chip's explanation (EnginePolicyCard.jsx:1500-1508), said under it. */}
            {inDraft && <Row title="Reaches" value="Carried only" data-scope-fixed
              sub={r.armed ? "These numbers reach only the products this location already stocks. A new product gets them once it is Solved here."
                : `Arming sets how many to keep, not where to keep it. These numbers reach the ${r.productsCarried} product${r.productsCarried === 1 ? "" : "s"} ${locLabel(r.loc)} already stocks in this category, including any that have sold out, and no others.`} />}
            {inDraft && !perSize && (
              <>
                <Row title="" right={<Heads />} />
                <Row title={<span className="nx-l2">Numbers</span>} data-loc={r.loc}
                  right={<NumInputs row={row} err={!!errors[r.loc]} ariaPrefix={locLabel(r.loc)} onChange={(f, v) => E.setField(r.loc, f, v)} />} />
              </>
            )}
            {inDraft && perSize && <SizeRows E={E} loc={r.loc} row={row} sizeRun={sizeRun} partial={c.sizeRunPartial || []} extra={c.sizeRunExtra || []}
              memberCount={c.sizeRunMembersWithRun ?? (c.memberCategoryKeys || []).length} />}
            {!inDraft && <Row title={r.carries ? `${r.productsCarried} carried · ${r.unitsHeld} units` : <span className="nx-yellow">Not carried here</span>} value="— — —" />}
            {inDraft && canPerSize && <Row title={perSize ? "One Number for the Shop" : "Size by Size"} button onClick={() => E.switchShape(r.loc, !perSize, sizeRun)} />}
            {inDraft && <Row title="Stop Stocking Here" button red onClick={() => E.dropStore(r.loc)} data-act="drop-store" />}
            {!inDraft && <Row title={r.carries ? "Stock Here" : "Arm This Store"} button red={!r.carries} onClick={() => E.armStore(r.loc, r.carries)} data-act="arm-store" />}
          </Group>
        );
      })}
      {c.sizeRunFromRegistry && <div className="nx-note nx-t-fn">No products yet. These are the registered sizes.</div>}
      {!sizeRun.length && !c.sizeRunOneSize && <div className="nx-note nx-t-fn nx-yellow">No size run can be worked out. Size by size is not offered.</div>}
    </>
  );
}

function SizeRows({ E, loc, row, sizeRun, partial, extra, memberCount }) {
  const { errors } = E;
/*@copy components/stock/EnginePolicyCard.jsx:1581-1588 (guarded: word for word, proven by src/next/hosts/P17-policy.copy.test.js)*/
  const keys = [...new Set([...(sizeRun || []), ...Object.keys(row.sizes || {})])].sort(bySizeRank);
  const anyFilled = Object.values(row.sizes || {}).some((r) => String(r?.target ?? "").trim() !== "");
  const partialSet = new Set(partial || []);
  const anyPartial = keys.some((k) => partialSet.has(k));
  // Held locally: it is a control, not a value the policy carries. Emptying it
  // clears every size back to blank, which is what "every size" has to mean in
  // both directions.
  const [allValue, setAllValue] = useState("");
/*@end components/stock/EnginePolicyCard.jsx:1581-1588*/
  return (
    <>
      <Row title="" right={<Heads />} />
      {keys.map((k) => {
        const sr = row.sizes?.[k] || { target: "", minQty: "", reorderPoint: "" };
        const err = errors[`${loc}::${k}`];
        return (
          <Row key={k} data-size={k} title={<>{sizeLabel(k)}{partialSet.has(k) && <span aria-label="only some categories carry this size"> ◐</span>}</>}
            sub={err ? <span className="nx-red">{err}</span> : undefined}
            right={<NumInputs row={sr} err={!!err} ariaPrefix={`${locLabel(loc)} ${sizeLabel(k)}`} onChange={(f, v) => E.setField(loc, f, v, k)} />} />
        );
      })}
      <Row title="Every Size" sub={anyPartial ? `◐ only some of the ${memberCount} categories carry this size` : undefined}
        right={<NumBox value={allValue} onChange={(v) => { setAllValue(v); E.setAllSizes(loc, v, sizeRun); }} label={`${locLabel(loc)} — set every size`} />} />
      {anyFilled && <Row title="Same for Every Size" button onClick={() => E.quickFill(loc, sizeRun)} />}
      {(extra || []).length > 0 && <Row title={<span className="nx-l2 nx-t-fn">{`${extra.length} ${extra.length === 1 ? "size" : "sizes"} outside the run (${extra.slice(0, 6).map(sizeLabel).join(", ")}${extra.length > 6 ? "…" : ""}) not set here. They follow the engine's rules.`}</span>} />}
    </>
  );
}

// ── The preview (EnginePolicyCard.jsx PreviewPanel, Stat) ──
function PreviewPanel({ preview, keyNow, cap, busy, errors, onRun }) {
/*@copy components/stock/EnginePolicyCard.jsx:1649-1650 (guarded: word for word, proven by src/next/hosts/P17-policy.copy.test.js)*/
  const stale = preview && preview.key !== keyNow;
  const blocked = !!busy || !!Object.keys(errors || {}).length;
/*@end components/stock/EnginePolicyCard.jsx:1649-1650*/
  const run = <Row title={busy === "preview" ? "Working…" : preview && !stale ? "Preview Again" : "Preview"} button data-act="preview" disabled={blocked} onClick={onRun} />;
  if (!preview || stale) {
    return <Group header="Next Scan"><Row title={stale ? "Numbers changed. Preview again before saving." : busy === "preview" ? "Working it out…" : "Preview before saving."} />{run}</Group>;
  }
  const m = preview.model || {};   // a preview with no model is drawn empty, not as a crash
  const stat = (label, value, of, warn) => <Row key={label} title={label} sub={of || undefined} value={<span className={warn ? "nx-yellow" : undefined}>{value}</span>} />;
  if (m?.ifArmed) {
    return (
      <Group header={m.armed ? "Next Scan" : "Not Armed: the Next Scan Asks for Nothing From This Group"}>
        {stat(m.armed ? "Refills Asked For" : "Refills If Armed", m.totalRequests, cap != null ? `of ${cap} per scan` : "", cap != null && m.totalRequests > cap)}
        {stat("Units Wanted", m.totalUnits)}
        {stat("Categories", (m.perMember || []).length)}
        {stat("Old Rows", m.overriddenProducts, "", m.overriddenProducts > 0)}
        {run}
      </Group>
    );
  }
/*@copy components/stock/EnginePolicyCard.jsx:1692-1692 (guarded: word for word, proven by src/next/hosts/P17-policy.copy.test.js)*/
  const line = firstSentence(previewVerdict(m, { cap }));
/*@end components/stock/EnginePolicyCard.jsx:1692-1692*/
  return (
    <Group header="Next Scan" footer={line}>
      {stat("Refills Asked For", m.totalRequests, cap != null ? `of ${cap} per scan` : "", cap != null && m.totalRequests > cap)}
      {stat("Units Wanted", m.totalUnits, `Central holds ${m.centralOnHand}`, m.totalUnits > m.centralOnHand)}
      {stat("Below Target, Unfillable", (m.legs || []).reduce((n, l) => n + (l.parked || 0), 0))}
      {stat("On Their Own Rows", m.overriddenProducts, "", m.overriddenProducts > 0)}
      {run}
    </Group>
  );
}

// ── "N old rows" (EnginePolicyCard.jsx RowsPanel) ──
function RowsPanel({ E, c }) {
  const { rows, rowsMeta: meta, rowDraft } = E;
  const narrow = (l) => E.openRows(c.key, l || null);
  if (!rows) return <><div className="nx-note nx-t-fn nx-l2" role="status">Reading the rows…</div><SkeletonRows n={6} photo={0} /></>;
  if (!rows.length) return <State icon="stack" title={`No Rows on ${c.label}`} />;
  return (
    <>
      {(meta?.locations || []).length > 1 && (
        <Group header="Where">
          <Row title={`All${meta.total != null ? ` (${meta.total})` : ""}`} check={!meta.loc} onClick={meta.loc ? () => narrow(null) : undefined} />
          {meta.locations.map((l) => <Row key={l} title={`${locLabel(l)}${meta.byLocation?.[l] != null ? ` (${meta.byLocation[l]})` : ""}`} check={meta.loc === l} onClick={meta.loc === l ? undefined : () => narrow(l)} />)}
        </Group>
      )}
      <Group header="Rows" footer={meta?.truncated ? `Showing ${rows.length} of ${meta.matching} rows${meta.loc ? ` at ${locLabel(meta.loc)}` : ""}${meta.narrowingHelps ? ". Narrow to one location for the rest." : "."}` : null}>
        <Row title="" right={<Heads />} />
        {rows.map((r) => {
/*@copy components/stock/EnginePolicyCard.jsx:1773-1775 (guarded: word for word, proven by src/next/hosts/P17-policy.copy.test.js)*/
            const id = `${r.loc}::${r.pid}::${r.sizeKey}`;
            const d = rowDraft[id];
            const v = (f) => (d ? d[f] : (r[f] == null ? "" : String(r[f])));
/*@end components/stock/EnginePolicyCard.jsx:1773-1775*/
          return (
            <Row key={id} title={<span className="nx-clip">{r.name || r.pid}</span>} sub={`${locLabel(r.loc)} · ${r.sizeKey === "_" ? "one size" : sizeLabel(r.sizeKey)}`}
              right={<NumInputs row={{ target: v("target"), minQty: v("minQty"), reorderPoint: v("reorderPoint") }} ariaPrefix={`${r.name || r.pid} ${locLabel(r.loc)}`}
                onChange={(f, val) => E.setRowDraft((dd) => ({ ...dd, [id]: { ...(dd[id] || rowSeed(rows, id)), [f]: val } }))} />} />
          );
        })}
      </Group>
    </>
  );
}
