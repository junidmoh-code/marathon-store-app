// The catalogue of the shared parts (S145-REDESIGN). Made-up data, made-up-data build only.
import React, { useLayoutEffect, useMemo, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import "../../../src/next/next.css";
import { Alert, Button, Group, Icon, IconButton, Page, Row, Search, Segmented, Sheet, SwitchRow, Toasts, showToast } from "../../../src/next/kit";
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

const PAGES = [["parts.list", "Long List", "stack"], ["parts.fields", "Form Fields", "sliders"], ["parts.table", "Table", "grid"], ["parts.progress", "Progress", "restock"], ["parts.chart", "Bars and Period", "chart"], ["parts.chips", "Chips", "tag"], ["parts.more", "Guides and Messages", "grid"], ["parts.split", "List and Detail", "tray"], ["parts.rows", "Swipe and Scan", "scan"], ["parts.camera", "Camera", "camera"]];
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
    <Page title="Long List" stick={104} trail={<IconButton icon="plus" label="Add one at the top" onClick={() => setExtra((x) => x + 1)} />} under={<><Search value={q} onChange={setQ} placeholder="Name or code" /><Segmented label="Look" value={kind} onChange={setKind} options={[["days", "Sections"], ["plain", "Plain"], ["block", "Block"]]} /></>}>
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
    <Page title="Form Fields" back="Parts" trail={<button type="button" className="nx-ib nx-t-h" style={{ width: "auto", padding: "0 12px" }} onClick={() => { leave.done(); setDirty(false); showToast({ text: "Saved" }); nav.pop(); }}>Save</button>}>
      <Group header="Text">
        <P.Field label="Name" value={f.name} onChange={put("name")} placeholder="As on the box" autoCapitalize="words" />
        <P.Field label="Style Code" value={f.code} onChange={put("code")} clean={(t) => t.toUpperCase().replace(/\s/g, "")} hint="Printed inside the tongue" error={f.code && f.code.length < 5 ? "At least 5 letters or numbers" : null} />
        <P.Field label="Phone" value={f.phone} onChange={put("phone")} inputMode="tel" prefix="+27" placeholder="82 000" />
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
const SIZES = ["3", "4", "5", "6", "7", "8", "9", "10", "11", "12"], PLACES = ["Trophy", "Gateway", "Central", "Marathon PE", "Hub 1", "Hub 2", "Hub 3", "Pine", "Concrete", "Store Room Upstairs", "Online", "Repairs"];
const GRID = PLACES.map((name, i) => ({ id: name, name, ...Object.fromEntries(SIZES.map((s, j) => [s, (i * 5 + j * 3) % 7 === 0 ? null : (i * 37 + j * 11) % 140])) })).map((r) => ({ ...r, sum: SIZES.reduce((a, s) => a + (r[s] || 0), 0) }));
const COLS = [{ key: "name", label: "Location" }, ...SIZES.map((s) => ({ key: s, label: s, tone: (r) => (r[s] === 0 ? "red" : null) })), { key: "sum", label: "Total" }], SUM = { name: "All", ...Object.fromEntries([...SIZES, "sum"].map((s) => [s, GRID.reduce((a, r) => a + (r[s] || 0), 0) * 9])) };
const TablePage = () => <Page title="Table"><P.Table label="Pairs by size" columns={COLS} rows={GRID} total={SUM} onRow={(r) => { window.__row = r.id; showToast({ text: r.name, icon: "info" }); }} /><P.Table label="Small" first="7rem" columns={[{ key: "name", label: "Shop" }, { key: "6", label: "Sold" }, { key: "7", label: "Left" }]} rows={GRID.slice(0, 3)} /></Page>;
function ProgressPage() {
  const [n, setN] = useState(12), [bad, setBad] = useState(true), job = useRef(null);
  window.__job = { start: () => { job.current = P.startJob("demo", { title: "Sending photos", total: 40, done: 12, onOpen: () => showToast({ text: "Opened" }) }); }, step: (x) => job.current.step(x), fail: () => job.current.fail("3 photos did not go", () => window.__job.start()), end: () => job.current.end() };
  return <Page title="Progress" footer={<div className="nx-foot"><Button onClick={() => window.__job.start()}>Send Photos</Button></div>}><Group header="Bar"><P.Progress label="Products checked" done={n} total={40} /><P.Progress label="Stopped" done={30} total={40} tone="red" /><Row button title="One more" onClick={() => setN((x) => Math.min(40, x + 1))} /></Group>
    <Group header="Steps" inset={52}><P.Steps onRetry={() => setBad(false)} steps={[{ key: "a", title: "Save the product", state: "done" }, { key: "b", title: "Send the photos", state: bad ? "fail" : "work", text: bad ? "No connection" : null }, { key: "c", title: "Make the studio picture", state: "work", text: "About a minute" }, { key: "d", title: "Put it on the website", state: "wait" }]} /></Group></Page>;
}
function PickRow({ name, code, on, rowKey, open }) { return <Row title={name} sub={code} chevron data-on={open ? "" : undefined} onClick={() => on.open(rowKey)} />; }
function SplitList() { const nav = useNav(), s = P.useSplit(); return <Page title="Products"><P.LongList items={GOODS} estimate={62} Row={PickRow} props={(g) => ({ name: g.name, code: g.code, open: s.selected?.params.id === g.id })} on={{ open: (k) => nav.push("parts.detail", { id: k, title: "Product" }) }} /></Page>; }
function Detail({ id }) { const nav = useNav(), g = GOODS.find((x) => x.id === id), [t, setT] = useState(""); P.useLeaveGuard(!!t); return <Page title={g.name} large={false}><Group header="Product"><Row title="Code" value={g.code} /><Row title="Left" value={g.left} /><P.Field label="Note" value={t} onChange={setT} placeholder="Type here" /></Group><Group><Row title="The Next One" chevron data-act="deeper" onClick={() => nav.push("parts.detail", { id: `p${+id.slice(1) + 1}`, title: "Next" })} /></Group></Page>; }
const SplitPage = () => <P.SplitView list={<SplitList />} detail={{ "parts.detail": Detail }} />;
function RowsPage() {
  const [q, setQ] = useState(""), [got, setGot] = useState([]), [list, setList] = useState(GOODS.slice(0, 14)), [cam, setCam] = useState(false); window.__got = got; window.__left = list.length; const drop = (id) => setList((l) => l.filter((x) => x.id !== id));
  return <Page title="Swipe and Scan" stick={54} under={<P.ScanField value={q} onChange={setQ} onScan={(c) => setGot((x) => [...x, c])} onCamera={() => setCam(true)} />}>
    <Group footer={got.length ? `Scanned: ${got.join(", ")}` : "Scanned: nothing yet"}><Row title="Search" value={q || "–"} /></Group>
    <div>{list.map((g) => <P.SwipeRow key={g.id} actions={[{ text: "Print", icon: "printer", onClick: () => showToast({ text: "Printed" }) }, { text: "Remove", icon: "close", red: true, onClick: () => drop(g.id) }]}><div className="nx-item" style={{ "--nx-ph": "56px" }}><button type="button" className="nx-item__tap" aria-label={g.name} onClick={() => { window.__opened = g.id; }} /><span className="nx-ph" style={{ width: 56, height: 56 }}><Icon name="shoe" size={26} /></span><span className="nx-row__t"><span className="nx-clip2">{g.name}</span><span className="nx-t-fn nx-l2">{g.code}</span></span><button type="button" className="nx-cap nx-cap--grey" onClick={() => drop(g.id)}>Remove</button></div></P.SwipeRow>)}</div>
    <P.CameraCover open={cam} onClose={() => setCam(false)} onRead={(c) => { setCam(false); setGot((x) => [...x, c]); }} onType={() => setCam(false)} /></Page>;
}
function CameraPage() {
  const [k, setK] = useState(null); const off = () => setK(null);
  return <Page title="Camera"><Group>{[["code", "Scan a Barcode"], ["label", "Read a Tongue Label"], ["own", "A Reader of Your Own"]].map(([v, t]) => <Row key={v} title={t} chevron data-cam={v} onClick={() => setK(v)} />)}</Group>
    <P.CameraCover open={k === "code"} onClose={off} onRead={off} onType={off} /><P.CameraCover open={k === "label"} reader="label" title="Tongue Label" onClose={off} onRead={off} onTokens={off} onType={off} /><P.CameraCover open={k === "own"} title="Count Shelf" onClose={off} hint="Your own words"><OwnVideo /></P.CameraCover></Page>;
}
function OwnVideo() { const v = useRef(null); useLayoutEffect(() => { let s = null, gone = false; navigator.mediaDevices.getUserMedia({ video: true }).then((x) => { s = x; if (gone) x.getTracks().forEach((t) => t.stop()); else { v.current.srcObject = x; v.current.play().catch(() => {}); } }).catch(() => {}); return () => { gone = true; s?.getTracks().forEach((t) => t.stop()); }; }, []); return <video ref={v} muted playsInline />; }
const HOURS = [3, 9, 21, 34, 55, 48, 0, 1, 420].map((v, i) => ({ key: i, label: `${i + 9}:00`, value: v }));
function ChartPage() {
  const [mode, setMode] = useState("week"), [date, setDate] = useState("2026-12-23"), [n, setN] = useState(0); window.__period = { mode, n, date };
  const words = { week: "28 Dec 2026 – 3 Jan 2027", month: "September 2026", year: "2026" };
  return <Page title="Bars and Period" under={<P.PeriodControl mode={mode} onMode={setMode} text={words[mode]} date={date} onDate={setDate} onStep={(d) => setN((x) => x + d)} noNext={n >= 1} />}>
    <Group header="Busiest Hours" footer="Peak hour: 17:00"><P.BarRows items={HOURS.map((h) => ({ ...h, lit: h.value === 420 }))} /></Group>
    <Group header="Top Products" inset={68}><P.BarRows items={GOODS.slice(0, 6).map((g, i) => ({ key: g.id, label: g.name, sub: g.code, value: 60 - i * 9, pic: <span className="nx-ph" style={{ width: 40, height: 40 }}><Icon name="shoe" size={20} /></span>, onClick: () => { window.__bar = g.id; } }))} /></Group>
    <Group header="Returns"><P.BarRows items={[]} empty="No returns in this period" /></Group></Page>;
}
const CATS = ["All", "Sneakers", "Slides", "Soccer Boots", "T-Shirts", "Tracksuits", "Caps", "Bags", "Kids"].map((x) => [x, x]);
function ChipsPage() {
  const [c, setC] = useState("All"), [t, setT] = useState(null), [m, setM] = useState(["ig"]); window.__chips = { c, t, m };
  return <Page title="Chips" under={<P.ChipRow label="Category" options={CATS} value={c} onChange={setC} />}><Group header="Tags" footer="A second tap takes the choice away"><P.ChipRow label="Tag" clearable options={[["launch", "Launch", 12], ["sale", "Sale", 0], ["long", "Behind the Counter at the Gateway Store on a Saturday", 3]]} value={t} onChange={setT} /></Group>
    <Group header="Where It Goes"><P.ChipRow label="Where" multiple options={[{ value: "ig", label: "Instagram" }, { value: "fb", label: "Facebook" }, { value: "tt", label: "TikTok", disabled: true }]} value={m} onChange={setM} /></Group></Page>;
}
const PLATE = "data:image/svg+xml," + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="900" height="1200"><rect width="900" height="1200" fill="#8b8d92"/><rect y="980" width="900" height="220" fill="#5d5f64"/></svg>');
function MorePage() {
  const [k, setK] = useState("set"), [msg, setMsg] = useState(null), [ask, setAsk] = useState(null); window.__more = { k, setMsg, setAsk };
  const boxes = k === "set" ? [{ label: "Top", left: .3, top: .08, right: .7, bottom: .42 }, { label: "Bottom", left: .32, top: .46, right: .68, bottom: .8 }] : [{ label: "Product (stands on the bottom line)", left: .28, top: .4, right: .72, bottom: .82, line: true }];
  return <Page title="Guides and Messages" under={<Segmented label="Kind" value={k} onChange={setK} options={[["set", "Set"], ["one", "Garment", { disabled: true }], ["bag", "Bag", { count: 2 }]]} />} footer={<div className="nx-foot"><div className="nx-t-fn nx-l2">3 selected</div><Button onClick={() => setMsg("Saved 3 products")}>Save</Button></div>}>
    <Group><P.GuideBoxes boxes={boxes}><img src={PLATE} alt="" width="900" height="1200" /></P.GuideBoxes></Group><Group>{GOODS.slice(0, 8).map((g) => <Row key={g.id} title={g.name} />)}<Row title="The last row" data-last="" /></Group>
    <P.Message text={msg} action={{ text: "Undo", onClick: () => setMsg(null) }} onClose={() => setMsg(null)} />
    <Alert open={ask != null} title="Remove Air Runner?" message="It leaves this list only." picture={ask ?? undefined} buttons={[{ text: "Cancel", onClick: () => setAsk(null) }, { text: "Remove", red: true, onClick: () => setAsk(null) }]} /></Page>;
}
window.__plate = PLATE;
const SCREENS = { "parts.home": Home, "parts.more": MorePage, "parts.chips": ChipsPage, "parts.chart": ChartPage, "parts.table": TablePage, "parts.progress": ProgressPage, "parts.split": SplitPage, "parts.detail": Detail, "parts.rows": RowsPage, "parts.camera": CameraPage, "parts.list": ListPage, "parts.fields": FieldsPage, "other.home": () => <Page title="Other Tab"><Group><Row title="Nothing here" /></Group></Page> };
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
        <P.JobPill /><nav className="nx-tabbar">{TABS.map((t) => item(t, "nx-tab"))}</nav><nav className="nx-side"><div className="nx-t-t2" style={{ padding: "4px 12px 16px" }}>Marathon</div>{TABS.map((t) => item(t, "nx-side__i"))}</nav>
      </NavProvider>}
      <Toasts /><P.LeaveAlert />
    </div>
  );
}
createRoot(document.getElementById("root")).render(<App />);
