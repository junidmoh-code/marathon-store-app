// ─── THE CAPABILITY MAP: WHAT TODAY'S APP DOES, WHERE IT WENT, WHAT IS DONE ───
// node scripts/diag/newapp/map.mjs [<map file>]      (exits 1 when a line has no home)
// One line for each of the 553 in docs/newapp/homes.tsv, then T lines for tabs of the live list
// (S152) that none of the 553 names. Homes and roles are made fresh each time; status, tested and
// note are KEPT from the file that is there, so a package changes them in the map itself.
// The judgements below are only for a first map: read line by line against src/next on 23 Dec 2026.
import fs from "node:fs";
import { SCREENS } from "../../../src/next/registry.js";
import { PLACE, liveLines } from "./live-tabs.mjs";
const OUT = process.argv[2] || "/Users/marathonclub/brain/workers/S145-REDESIGN/plan/capability-map.tsv";
const at = (f) => new URL(`../../../${f}`, import.meta.url);
const table = (t) => { const [h, ...l] = t.trimEnd().split("\n").map((x) => x.split("\t")); return l.map((r) => Object.fromEntries(h.map((k, i) => [k, r[i] ?? ""]))); };
const read = (f) => table(fs.readFileSync(at(f), "utf8"));
const homes = read("docs/newapp/homes.tsv"), caps = new Map(read("docs/newapp/capability-map.tsv").map((r) => [r.id, r]));
const ids = (s) => s.trim().split(/\s+/).flatMap((x) => { const m = /^([AC])(\d+)-(\d+)$/.exec(x); return m ? Array.from({ length: m[3] - m[2] + 1 }, (_, i) => m[1] + String(+m[2] + i).padStart(3, "0")) : [x]; });

// ── First judgements. In doubt: not built. ──
const BUILT = new Set(ids(`A002-004 A011-013 A052 A054-057 A059-065 A067 A068 A070-073 A076-078 A126 A127 A133 A138 A139 A156 A159-161
  C002 C028 C169 C173 C175 C176 C182 C183 C236 C241 C264 C266 C316 C318 C354 C358 C377`));
const NOTE = {};
const note = (list, words) => ids(list).forEach((i) => { NOTE[i] = words; });
note("A052 A054 A055", "The computer version uses the same new sheet as the phone. Read in the code, not looked at on a wide screen.");
note("A011 A012 A139", "Replaced by the tab bar and each area's list of jobs.");
note("A068", "By tapping the active tab again, as on an iPhone.");
note("A156 A159-161", "Who may open it: the same people as today (access test).");
note("A001", "The new photo viewer swipes only: no previous and next, no row of small photos.");
note("A016 A023 C015 C025 C100 C127 C185", "Its own photo viewer goes with a screen that is not built yet.");
note("A066 C174", "Works, but opens today's old finder inside the new app.");
note("A069 C256 C257 C258 C262 C360 C361 A125 C260", "Works, but it is drawn by the old part.");
note("A074 C233", "Missing layby parcels are only named in the hub's lists; there is no banner and no list of them.");
note("A128", "The Android install chip on today's home is not in the new app.");
note("A129", "The iPhone install tooltip on today's home is not in the new app.");
note("A092-094 A134-136 C267 C271-273 C344 C345 C390 C391", "Stays in today's app by decision: the customer TV does not change.");
note("C368-376", "Styling: replaced by the new app's own values. Not a job anyone does.");
note("A144 C285", "Not built. Its address opens for any signed-in person today, in the new app only for people who take orders.");
note("A155 A157 A158 A162", "Who may open it is the same as today (access test), but most of these screens are not built.");
note("C157 C255 C362 C353", "The new app has its own error and loading states on the screens that are built; not compared one by one.");
note("C095", "Hub Count has a row; Duplicates has none.");
note("C158", "Has a row, without the number of waiting shipments.");
note("C160 C161", "The Stock tab lists the jobs, but Adjust, Count, Counted, Duplicates and Display Records have no row.");
note("C001", "No row of its own: it is a tab beside Set Quantity in today's app.");
note("C020-024 C035 C026 C027", "No row for it in the new app: see the tab check.");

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
const clean = (s) => String(s || "").replace(/[\t\n]+/g, " ").trim();
const kept = new Map(fs.existsSync(OUT) ? fs.readFileSync(OUT, "utf8").trimEnd().split("\n").slice(1).map((l) => l.split("\t")).map((r) => [r[0], r.slice(6, 9)]) : []);
const line = (id, what, who, old, screen, words, built) => [id, what, who, old, AREA[screen.split(".")[0]] || "", screen, ...(kept.get(id) || [built ? "built" : "not built", "no", words])].map(clean);
const rows = homes.map((h) => { const c = caps.get(h.id);
  const words = [NOTE[h.id], h.screen === "retired" ? `Nothing to build: ${h.note}` : ""].filter(Boolean).join(" ");
  return line(h.id, c.old_name, roles(h.screen, c.who), c.how_reached, h.screen, words, BUILT.has(h.id) && h.screen !== "retired"); });
let t = 0;
for (const key of [...new Set(live.map((l) => `${l.tab}|${l.sub}`))]) { const p = PLACE[key]; if (p?.cap) continue; const [tab, sub] = key.split("|");
  const words = !p ? "New on the live app: give it a home in live-tabs.mjs." : p.gone || (p.saved ? "Only on a device that already has Hub C saved; no hub picker offers it." : "S152 lists it as a tab of its own; the 553 only have the tab it is in.");
  rows.push(line(`T${String(++t).padStart(3, "0")}`, `${tab} > ${sub}`, rolesOf(tab, sub), `Home > ${tab} > ${sub}`, p?.at || "", words, !!p?.saved)); }
fs.writeFileSync(OUT, `${[HEAD, ...rows].map((r) => r.join("\t")).join("\n")}\n`);
const bad = rows.filter((r) => !r[5] || !r[4]); const count = (i, v) => rows.filter((r) => r[i] === v).length;
console.log(`${rows.length} lines (${homes.length} + ${t} T lines): ${count(6, "built")} built, ${count(6, "not built")} not built, of those ${count(5, "retired")} with nothing to build; ${count(7, "yes")} tested; ${bad.length} without a home`);
bad.forEach((r) => console.log("NO HOME", r[0], r[1])); process.exit(bad.length ? 1 : 0);
