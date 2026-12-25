// Junid, 25 Dec 2026: "just leave the names out." No text a person can read may name a real person; it names a role.
// Reads every string, template and JSX text in src (comments do not count), the page shell and the phone wraps.
import { describe, it, expect } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { parse } from "@babel/parser";
import traverseModule from "@babel/traverse";
import { roleWords } from "./utils/roleWords.js";
import { plainAnswer } from "./utils/callable.js";
const traverse = traverseModule.default || traverseModule;
const NAME = /\b(Junid|Jafer|Yasmin|Yusuf|Jamie|Amanda|MC)\b/;
// Not wording: each is saved, compared or sent, never shown as the app's own text.
const ALLOWED = [
  ["config/superAdmins.js", /^(Junid|Jafer)$/],                    // who changed something: data
  ["shipping/shippingConfig.js", /^Yusuf$/],                       // the courier's contact for returns
  ["utils/onlineOrders.js", /^Give to Yasmin at Marathon PE$/],    // saved on every pick; the app shows PACKER_ON_SCREEN
  ["utils/roleWords.js", /./],                                     // the list of phrases it replaces
];
const walk = (d) => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(d, e.name)) : [path.join(d, e.name)]));
const root = path.resolve(import.meta.dirname, "..");

describe("no real person's name in the app's own wording", () => {
  it("in any string or text of the app", () => {
    const found = [];
    for (const f of walk(path.join(root, "src")).filter((f) => /\.jsx?$/.test(f) && !/\.test\.|__tests__|[\\/](dev|test|tests)[\\/]/.test(f))) {
      const src = fs.readFileSync(f, "utf8"); if (!NAME.test(src)) continue;
      const rel = path.relative(path.join(root, "src"), f).split(path.sep).join("/");
      const see = (node, text) => {
        const t = String(text || "").replace(/\/\*[\s\S]*?\*\//g, "").trim();   // a CSS comment is a comment
        if (NAME.test(t) && !ALLOWED.some(([file, re]) => file === rel && re.test(t))) found.push(`${rel}:${node.loc.start.line} ${t.slice(0, 90)}`);
      };
      traverse(parse(src, { sourceType: "module", plugins: ["jsx"] }), {
        StringLiteral: (p) => see(p.node, p.node.value), TemplateElement: (p) => see(p.node, p.node.value.cooked), JSXText: (p) => see(p.node, p.node.value),
      });
    }
    expect(found).toEqual([]);
  }, 60000);
  it("in the page shell and the phone apps' own texts", () => {
    const files = ["index.html", "public/manifest.json", ...["ios/MarathonSky", "android/app/src/main"].flatMap((d) => (fs.existsSync(path.join(root, "mobile-sky", d)) ? walk(path.join(root, "mobile-sky", d)).map((f) => path.relative(root, f)) : []))]
      .filter((f) => /\.(html|json|swift|java|xml|plist|strings)$/.test(f) && !/assets\/|\/web\//.test(f));
    const bad = files.filter((f) => fs.existsSync(path.join(root, f)) && NAME.test(fs.readFileSync(path.join(root, f), "utf8").replace(/<!--[\s\S]*?-->|\/\*[\s\S]*?\*\/|^\s*\/\/.*$|\s\/\/ .*$/gm, "")));
    expect(bad).toEqual([]);
  });
});

describe("the server's messages are shown in roles", () => {
  it.each([
    ["This product has stock or sales, so only Junid, Jafer or MC can rename it. Ask one of them.", "This product has stock or sales, so only an owner or a manager can rename it. Ask one of them."],
    ["Only Junid or Jafer can pause or resume.", "Only an owner can pause or resume."], ["Junid and Jafer only.", "Owners only."],
    ["Only Junid can change the house styles.", "Only an owner can change the house styles."],
    ["Nothing was recorded. Tell Junid.", "Nothing was recorded. Tell the owner."], ["The BF Candidates card is Junid's.", "The BF Candidates card is for owners only."],
    ["Set to Email only. Junid can change this in settings.", "Set to Email only. The owner can change this in settings."],
    ["Nike to Hub 1, 9 of 10 (Junid's solves, 60 days)", "Nike to Hub 1, 9 of 10 (the owner's solves, 60 days)"], ["always go to Hub 1 (Junid, 11 Dec)", "always go to Hub 1 (the owner's rule, 11 Dec)"],
    ["Puma: Junid undid an auto-solve", "Puma: the owner undid an auto-solve"], ["Give to Yasmin at Marathon PE", "Give to the packer at Marathon PE"],
    ["Junid's and Jafer's accounts never need a device code.", "The owners' accounts never need a device code."],
    ["Ask Jafer first.", "Ask the owner first."],
  ])("%s", (was, now) => { expect(roleWords(was)).toBe(now); expect(NAME.test(roleWords(was))).toBe(false); });
  it("leaves every other text and every other field exactly as it came", () => {
    const d = { ok: false, reason: "Tell Junid.", byName: "Junid", by: { reason: "Tell Junid." }, count: 3 };
    expect(plainAnswer(d)).toEqual({ ok: false, reason: "Tell the owner.", byName: "Junid", by: { reason: "Tell Junid." }, count: 3 });
    const same = { ok: true, message: "Saved." }; expect(plainAnswer(same)).toBe(same);
    expect(roleWords("Paid by Sipho")).toBe("Paid by Sipho"); expect(roleWords(undefined)).toBe(undefined);
  });
});
