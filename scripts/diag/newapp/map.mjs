// ─── THE CAPABILITY MAP: WHAT TODAY'S APP DOES, WHERE IT WENT, WHAT IS DONE ───
// node scripts/diag/newapp/map.mjs [<short map file>]      (exits 1 when a line has no home)
// Fills the last seven columns of docs/newapp/capability-map.tsv, one line for each of docs/newapp/homes.tsv.
// T lines are tabs of the live app (docs/newapp/live-tabs.tsv) that had no line of their own.
// Homes and roles are made fresh each time; status, tested and note are KEPT, so a package changes
// them in the map itself. "built" = src/next draws it today; in doubt it is not. "tested" = a test ran it.
// With a file name it also writes the short map there, and takes status, tested and note from it the first time.
import fs from "node:fs";
import { SCREENS } from "../../../src/next/registry.js";
import { PLACE, liveLines } from "./live-tabs.mjs";
const SHORT = process.argv[2], MAP = "docs/newapp/capability-map.tsv";
const at = (f) => new URL(`../../../${f}`, import.meta.url);
const table = (t) => { const [h, ...l] = t.trimEnd().split("\n").map((x) => x.split("\t")); return l.map((r) => Object.fromEntries(h.map((k, i) => [k, r[i] ?? ""]))); };
const read = (f) => table(fs.readFileSync(at(f), "utf8"));
const homes = read("docs/newapp/homes.tsv"), caps = new Map(read(MAP).map((r) => [r.id, r]));

// ── Which card of today's home leads to a screen, and who has that card in S152's list ──
const CARD = { "stock.cleanup": "hub_count", "stock.duplicates": "hub_count", "stock.duplicates.merge": "hub_count", "stock.shelfchecks": "source", "stock.product": "stock", "stock.scan": "stock", "stock.introduce": "health", "stock.decisions": "health",
  "products.detail": "admin", "products.distribute": "admin", "products.price.edit": "admin", "products.names": "ai_studio", "products.list": "admin", "products.home": "admin", "stock.home": "stock", "orders.returns": "returns" };
const TAB = { "stock.excess": "Stock|Move Excess", "stock.count.session": "Stock|Count", "stock.count.review": "Stock|Counted", "stock.displays.records": "Stock|Display Records" };   // screens only one old tab leads to
const homeSrc = fs.readFileSync(at("src/engine/home.jsx"), "utf8"); const cardName = Object.fromEntries([...homeSrc.matchAll(/key:"([a-z_]+)", icon:[^,]+, name:"([^"]+)"/g)].map((m) => [m[1], m[2]]));
Object.assign(cardName, { stock_locator: "Stock Locator", hub_count: "Hub Count & Displays (home card)", stock_hold: "Shipment Release (home card)", display_registration: "Display Registration (home card)" });
const up = (key) => { for (let k = key; k.includes("."); k = k.slice(0, k.lastIndexOf("."))) { if (CARD[k]) return CARD[k]; if (SCREENS[k]) return SCREENS[k].card; } return { shop: "assistant", orders: "warehouse" }[key.split(".")[0]] || null; };
const live = liveLines(); const short = (r) => r.replace(/ \(.*\)$/, "").replace(/ preset$/, "");
const rolesOf = (tab, sub = "-") => { const l = live.filter((x) => x.tab === tab && x.sub === sub); const when = (x) => { const w = x.when.replace("stockRole admin (owner always)", /^Owner/.test(x.role) ? "" : "with stockRole admin").replace(/only if the account has/g, "with").replace(/; feature flag on|;? ?temporary card flag on/g, "").trim();
    return !w || /^(always|network registry|account's section|phone labels|see source)/.test(w) ? "" : ` (${w})`; };
  return l.map((x) => short(x.role) + when(x)).join(", "); };
const roles = (screen, who) => {
  const gate = who && !/^(none|none seen|-|same|as above|see route|inherits caller|inherits|per parent)$/.test(who) ? `. Gate: ${who}` : "";
  if (/^(cmp|shell)\.|^retired$|\.home$/.test(screen) && !/^(orders|stock|products)\.home$/.test(screen)) return `Everyone who opens a screen that has it${gate}`;
  if (TAB[screen]) return rolesOf(...TAB[screen].split("|")) + gate;
  const card = screen === "orders.home" ? "warehouse" : up(screen); if (!card) return `Every signed-in person${gate}`;
  if (card === "returns") return `Nobody: its card was taken off the home on 29 Jul 2026${gate}`;
  return (rolesOf(cardName[card]) || `card ${card}`) + gate;
};
const AREA = { shop: "Shop", orders: "Orders", stock: "Stock", products: "Products", you: "You", cmp: "shared part", shell: "the frame", retired: "none" };

const HEAD = ["id", "capability", "roles who have it today", "old place", "new area", "new screen", "status (not built / built)", "tested (yes / no)", "note"];
const OLD_COLS = ["id", "package", "old_name", "old_code", "how_reached", "who", "actions", "states", "reads_and_writes"], NEW_COLS = ["roles_today", "new_area", "new_screen", "status", "tested", "note"];
const clean = (s) => String(s || "").replace(/[\t\n]+/g, " ").trim();
const first = new Map(SHORT && fs.existsSync(SHORT) ? fs.readFileSync(SHORT, "utf8").trimEnd().split("\n").slice(1).map((l) => l.split("\t")).map((r) => [r[0], { status: r[6], tested: r[7], note: r[8] }]) : []);
const tabOf = Object.fromEntries(Object.entries(PLACE).filter(([, p]) => /^T\d/.test(p.cap || "")).map(([k, p]) => [p.cap, k.split("|")]));
const rows = homes.map((h) => { const t = tabOf[h.id];
  const c = caps.get(h.id) || (t && { old_name: t.join(" > "), old_code: "a tab: see the line of its screen", how_reached: `Home > ${t.join(" > ")}`, who: "as its screen", actions: "as its screen", states: "as its screen", reads_and_writes: "as its screen" });
  if (!c) { console.log("NOT IN THE MAP", h.id); process.exit(1); }
  const keep = c.status ? c : first.get(h.id) || { status: "not built", tested: "no", note: h.note };
  return Object.fromEntries(Object.entries({ ...c, id: h.id, package: h.package, roles_today: t ? rolesOf(...t) : roles(h.screen, c.who), new_area: AREA[h.screen.split(".")[0]], new_screen: h.screen, status: keep.status, tested: keep.tested, note: keep.note }).map(([k, v]) => [k, clean(v)])); });
const write = (f, head, cols) => fs.writeFileSync(f, `${[head, ...rows.map((r) => cols.map((k) => r[k]))].map((r) => r.join("\t")).join("\n")}\n`);
write(at(MAP), [...OLD_COLS, ...NEW_COLS], [...OLD_COLS, ...NEW_COLS]);
if (SHORT) write(SHORT, HEAD, ["id", "old_name", "roles_today", "how_reached", "new_area", "new_screen", "status", "tested", "note"]);
const count = (k, v) => rows.filter((r) => r[k] === v).length;
// A live tab nobody has given a line or a home yet.
const bad = [...new Set(live.map((l) => `${l.tab}|${l.sub}`))].filter((k) => !PLACE[k]?.cap).concat(rows.filter((r) => !r.new_area).map((r) => `${r.id} ${r.old_name}`));
console.log(`${rows.length} lines: ${count("status", "built")} built, ${count("status", "not built")} not built, of those ${count("new_screen", "retired")} with nothing to build; ${count("tested", "yes")} tested; ${bad.length} without a home`);
bad.forEach((x) => console.log("NO HOME", x)); process.exit(bad.length ? 1 : 0);
