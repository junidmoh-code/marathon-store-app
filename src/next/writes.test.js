import fs from "node:fs";
import { describe, expect, it } from "vitest";
import { MADE_UP, writeSwitch } from "./writes";

const files = (dir) => fs.readdirSync(dir, { recursive: true }).map(String).filter((f) => /\.jsx?$/.test(f) && !/\.test\.jsx?$/.test(f));

describe("a button that writes", () => {
  it("is off unless its own job has passed", () => {
    const may = writeSwitch({ sent: true, out: "yes" });
    expect([may("sent"), may("out"), may("other"), may("toString")]).toEqual([true, false, false, false]);
  });
  it("is on in the made-up-data build only", () => {
    expect(MADE_UP).toBe(false);
    expect(writeSwitch({}, true)("any")).toBe(true);
    expect(writeSwitch({}, "true")("any")).toBe(false);
  });
  it("the preview build says false, the made-up one says true, production knows nothing of it", () => {
    expect(fs.readFileSync("vite.next.config.mjs", "utf8")).toContain('__MADE_UP_DATA__: "false"');
    expect(fs.readFileSync("scripts/diag/newapp/vite.qa.mjs", "utf8")).toContain('__MADE_UP_DATA__: "true"');
    expect(fs.readFileSync("vite.config.js", "utf8")).not.toContain("MADE_UP");
  });
  it("the frame sends nothing by itself and shows no untested pop-up on live data", () => {
    const app = fs.readFileSync("src/next/App.jsx", "utf8");
    expect(app).toContain(`{mayWrite("productOutbox") && <PhotoQueuePill />}`);
    expect(app).toContain(`{mayWrite("intakePopup") && <IntakeRefillSheet />}`);
    expect(app.match(/<PhotoQueuePill|<IntakeRefillSheet/g)).toHaveLength(2);
    expect(app).toContain("const PASSED = {};");
    // The one text allowed is the option that switches it OFF; notes do not count.
    const code = (f) => fs.readFileSync(`src/next/${f}`, "utf8").replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|\s)\/\/.*$/gm, "$1").replaceAll("{ startProductOutbox: () => {} }", "OFF");
    const all = files("src/next").filter((f) => !/\.test\.jsx?$/.test(f));
    expect(all.filter((f) => /startProductOutbox|setOutboxSender|kickOutbox/.test(code(f)))).toEqual([]);
    // Today's Products engine starts the outbox when it opens: whoever starts it asks the switch.
    for (const f of all.filter((x) => /\buseAdminEngine\(/.test(code(x)))) expect(code(f), f).toMatch(/mayWrite\("productOutbox"\) \? (\{\}|undefined) : (OFF|NO_OUTBOX)/);
  });
  it("the slice's untested actions ask the switch where they act, not only on the button", () => {
    const shop = fs.readFileSync("src/next/screens/shop.jsx", "utf8"), hub = fs.readFileSync("src/next/screens/hub.jsx", "utf8");
    // Only these have a passed test and review (slice-off.mjs, 24 Dec); a new name here needs both.
    expect(shop).toContain("const PASSED = { displayPairSell: true };"); expect(hub).toContain("const PASSED = { sendFromOrder: true, sendNoSize: true, reprintFromOrder: true };");
    expect(hub).toContain("onClick: once(p.retry)");
    for (const s of [shop, fs.readFileSync("src/next/screens/shop-wide.jsx", "utf8")]) expect(s).toContain(`{canRetire && admin && mayWrite("productActions") && createPortal(<ProductActionSheet`);
    expect(shop).toContain("const mergeList = (S.isDesktop ? S.browse : app?.products) || [];"); expect(shop.match(/products=\{mergeList\}/g)).toHaveLength(2);
    // Find by Label is its own screen (P01): the photo reader is mounted only when "labelRead" may write.
    expect(shop).toContain(`nav.push("shop.label")`); expect(shop).not.toContain("setLabelFinderOpen(true)");
    const label = fs.readFileSync("src/next/screens/P01-shop.jsx", "utf8");
    expect(label).toContain("const PASSED = {};"); expect(label.match(/<TongueLabelReader/g)).toHaveLength(1); expect(label).toContain(`{mayWrite("labelRead") ? <TongueLabelReader`);
    expect(shop).not.toContain("LabelFinder");   // the finder is the shop.label screen now (P01-shop.jsx)
    expect(shop.match(/S\.placeRefillRequests\(\)/g)).toHaveLength(2);
    expect(shop.match(/if \(mayWrite\("refillRequest"\)\) S\.placeRefillRequests\(\)/g)).toHaveLength(2);
    expect(shop).toContain(`!d.outSize && !mayWrite("displayPairSell")`);
    expect(shop).toContain(`mayWrite("slipAgain") && <button`);
    expect(hub.match(/once\(\(\) => r\.off \? null : /g)).toHaveLength(2);
    expect(hub).toContain(`if (!off && fn()`);
    expect(hub).toContain(`p.retry && mayWrite("retry") ?`);
    expect(hub).toContain(`mayWrite("reprintFromOrder") ? <Menu`);
  });
  it("switching shop and going back are on; sending to the till and pairing are not", () => {
    // Only these two have passed jobs and a review (writes/lead-frame.mjs, 24 Dec); a new name here needs both.
    const own = fs.readFileSync("src/next/screens/lead-frame-banners.jsx", "utf8"), till = fs.readFileSync("src/next/till.js", "utf8");
    expect(own).toContain("const PASSED = { switchStore: true, backHome: true };"); expect(till).toContain("const PASSED = {};");
    expect(own).toContain(`if (mayWrite("switchStore")) confirmSwitch()`); expect(own).toContain(`if (mayWrite("backHome")) backToHome()`);
  });
  it("no screen looks at the page to decide it", () => {
    const own = files("src/next").filter((f) => /__qa|__madeUpBuild|__MADE_UP_DATA__/.test(fs.readFileSync(`src/next/${f}`, "utf8")) && f !== "writes.js");
    expect(own).toEqual([]);
  });
});
