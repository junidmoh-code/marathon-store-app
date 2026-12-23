// The catalogue of the shared parts (S145-REDESIGN). Made-up data, made-up-data build only.
import React, { useLayoutEffect, useMemo, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import "../../../src/next/next.css";
import { Button, Group, Icon, IconButton, Page, Row, Search, Segmented, Sheet, SwitchRow, Toasts, showToast } from "../../../src/next/kit";
import { NavProvider, Stack, useNav, useNavState } from "../../../src/next/nav";
import * as P from "../../../src/next/parts";

const NAMES = ["Air Runner", "Court Classic", "Trail Peak", "City Slide", "Retro High Leather Limited Edition With Gum Sole", "Canvas Low"], TONES = ["Black", "White", "Sand", "Navy", "Olive"];
const GOODS = Array.from({ length: 6000 }, (_, i) => ({ id: `p${i}`, name: `${NAMES[(i * 7) % 6]} ${TONES[i % 5]}`, code: `MS-${10000 + i}`, left: (i * 13) % 41, note: i % 9 === 4 ? "Counted this morning. Two boxes are on the top shelf behind the door." : null }));

function Good({ name, code, left, note, rowKey, on }) {
  window.__draws = (window.__draws || 0) + 1;
  return (
    <div className="nx-item" style={{ "--nx-ph": "56px" }}>
      <button type="button" className="nx-item__tap" aria-label={name} onClick={() => on.open(rowKey)} />
      <span className="nx-ph" style={{ width: 56, height: 56 }}><Icon name="shoe" size={26} /></span>
      <span className="nx-row__t"><span className="nx-clip2">{name}</span><span className="nx-t-fn nx-l2">{code}</span>{note && <span className="nx-t-fn nx-l2">{note}</span>}</span>
      <span className="nx-num nx-l2">{left}</span>
    </div>
  );
}
const goodProps = (g) => ({ name: g.name, code: g.code, left: g.left, note: g.note });

const PAGES = [["parts.list", "Long List", "stack"], ["parts.fields", "Form Fields", "sliders"]];
function Home() {
  const nav = useNav();
  return <Page title="Parts"><Group inset={58}>{PAGES.map(([k, t, i]) => <Row key={k} icon={i} title={t} chevron data-to={k} onClick={() => nav.push(k, { title: t })} />)}</Group></Page>;
}
function ListPage() {
  const nav = useNav(); const [kind, setKind] = useState("days"), [q, setQ] = useState(""), [shut, setShut] = useState({}), [show, setShow] = useState(null), [extra, setExtra] = useState(0);
  const found = useMemo(() => { const w = q.toLowerCase(); const l = w ? GOODS.filter((g) => `${g.name} ${g.code}`.toLowerCase().includes(w)) : GOODS; return extra ? [...Array.from({ length: extra }, (_, i) => ({ id: `n${extra - i}`, name: "Just Arrived", code: "NEW", left: 1 })), ...l] : l; }, [q, extra]);
  const sections = useMemo(() => TONES.map((t) => ({ key: t, label: t, items: found.filter((g) => g.name.endsWith(t)), open: !shut[t], onToggle: () => setShut((s) => ({ ...s, [t]: !s[t] })) })).map((s) => ({ ...s, count: s.items.length })), [found, shut]);
  window.__list = { show: setShow, add: () => setExtra((x) => x + 1) };
  return (
    <Page title="Long List" stick={108} trail={<IconButton icon="plus" label="Add one at the top" onClick={() => setExtra((x) => x + 1)} />} under={<><Search value={q} onChange={setQ} placeholder="Name or code" /><Segmented label="Look" value={kind} onChange={setKind} options={[["days", "Sections"], ["plain", "Plain"], ["block", "Block"]]} /></>}>
      <P.LongList {...(kind === "days" ? { sections } : { items: found })} grouped={kind === "block"} inset={84} estimate={73} reset={`${q}${kind}`} showKey={show} Row={Good} props={goodProps} on={{ open: (k) => nav.push("parts.fields", { title: k }) }} />
    </Page>
  );
}
const SHOPS = ["Trophy", "Gateway", "Central", "Marathon PE"].map((l) => ({ value: l, label: l })), BRANDS = Array.from({ length: 60 }, (_, i) => ({ value: i, label: `${["Northline", "Velo", "Kasi", "Strider", "Umoya"][i % 5]} ${i + 1}`, sub: i % 4 ? undefined : `${i + 3} products` }));
function FieldsPage() {
  const [f, setF] = useState({ name: "", code: "", qty: null, price: 1499.9, note: "", day: "2026-12-23", shop: null, brands: [], hot: true, box: false }); const set = (k) => (v) => setF((x) => ({ ...x, [k]: v })); const [dirty, setDirty] = useState(false), [sheet, setSheet] = useState(false), [draft, setDraft] = useState(""); const nav = useNav(); const [, tick] = useState(0);
  const put = (k) => (v) => { set(k)(v); setDirty(true); }; window.__form = f; window.__again = () => tick((x) => x + 1);
  const leave = P.useLeaveGuard(dirty, { title: "Discard This Product?", message: "The details you typed are not saved.", onDiscard: () => setDirty(false) }), leaveSheet = P.useLeaveGuard(sheet && !!draft, { title: "Discard This Note?" });
  return (
    <Page title="Form Fields" trail={<button type="button" className="nx-ib nx-t-h" style={{ width: "auto", padding: "0 12px" }} onClick={() => { leave.done(); setDirty(false); showToast({ text: "Saved" }); nav.pop(); }}>Save</button>}>
      <Group header="Text">
        <P.Field label="Name" value={f.name} onChange={put("name")} placeholder="As on the box" autoCapitalize="words" />
        <P.Field label="Style Code" value={f.code} onChange={put("code")} clean={(t) => t.toUpperCase().replace(/\s/g, "")} hint="Printed inside the tongue" error={f.code && f.code.length < 5 ? "At least 5 letters or numbers" : null} />
        <P.Field label="Phone" value={f.phone} onChange={put("phone")} inputMode="tel" prefix="+27" placeholder="82 000 0000" />
        <P.Field label="Weight" value={f.w} onChange={put("w")} inputMode="decimal" suffix="g" placeholder="0" />
      </Group>
      <Group header="Numbers">
        <P.NumberField label="Pairs Counted" value={f.qty} onChange={put("qty")} max={30} hint="Leave empty if not counted" />
        <P.NumberField label="Price" money value={f.price} onChange={put("price")} />
      </Group>
      <Group header="Choices">
        <P.PickerRow label="Shop" value={f.shop} onChange={put("shop")} options={SHOPS} empty="Any Shop" />
        <P.PickerRow label="Brands" value={f.brands} onChange={put("brands")} options={BRANDS} multiple searchText="Brand" />
        <P.DateField label="Arrives" value={f.day} onChange={put("day")} clear />
        <SwitchRow title="On the Website" on={f.hot} onChange={put("hot")} />
      </Group>
      <Group header="Which boxes"><P.CheckRow title="Box is damaged" on={f.box} onChange={put("box")} /><P.CheckRow title="Lid is missing" sub="Take a photo of it as well" on={!f.box} onChange={(v) => put("box")(!v)} /></Group>
      <Group header="Note"><P.TextArea value={f.note} onChange={put("note")} placeholder="Anything the shop should know" max={200} /></Group>
      <Group><Row button title="Write in a Sheet" data-act="sheet" onClick={() => setSheet(true)} /></Group>
      <Sheet open={sheet} onClose={leaveSheet(() => { setSheet(false); setDraft(""); })} title="Note" detent="medium" footer={<Button onClick={() => { leaveSheet.done(); setSheet(false); setDraft(""); }}>Save</Button>}><Group><P.TextArea value={draft} onChange={setDraft} placeholder="Type here" /></Group></Sheet>
    </Page>
  );
}
const SCREENS = { "parts.home": Home, "parts.list": ListPage, "parts.fields": FieldsPage, "other.home": () => <Page title="Other Tab"><Group><Row title="Nothing here" /></Group></Page> };
const TABS = [{ key: "parts", root: "parts.home", icon: "grid", label: "Parts" }, { key: "other", root: "other.home", icon: "bag", label: "Other" }];
function App() {
  const nav = useNavState(TABS, { tab: "parts", keys: [] }); window.__nav = nav; const el = useRef(null); useLayoutEffect(() => { document.documentElement.classList.add("nx"); }, []);
  const [ready, setReady] = useState(false); useLayoutEffect(() => setReady(true), []);
  const item = (t, cls) => <button type="button" key={t.key} className={cls} data-tab={t.key} aria-current={nav.tab === t.key ? "page" : undefined} onClick={() => nav.setTab(t.key)}><span className="nx-tab__ic"><Icon name={t.icon} size={26} fill={nav.tab === t.key} /></span><span>{t.label}</span></button>;
  return (
    <div className="nx-app" ref={el}>
      {["nx-float", "nx-sheets", "nx-covers", "nx-menus", "nx-alerts", "nx-toasts"].map((id) => <div key={id} id={id} className="nx-layer" />)}
      {ready && <NavProvider nav={nav}>
        <main className="nx-stage">{TABS.map((t) => <div key={t.key} className="nx-tabpane" data-on={nav.tab === t.key ? "" : undefined} inert={nav.tab === t.key ? undefined : ""}><Stack tab={t.key} screens={SCREENS} /></div>)}</main>
        <nav className="nx-tabbar">{TABS.map((t) => item(t, "nx-tab"))}</nav><nav className="nx-side"><div className="nx-t-t2" style={{ padding: "4px 12px 16px" }}>Marathon</div>{TABS.map((t) => item(t, "nx-side__i"))}</nav>
      </NavProvider>}
      <Toasts /><P.LeaveAlert />
    </div>
  );
}
createRoot(document.getElementById("root")).render(<App />);
