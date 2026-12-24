// The app starts below today's away banner and the clock warning, at their real height; at the very top for everybody else.
import fs from "node:fs";
import { afterEach, describe, expect, it } from "vitest";
import { BANNER, CLOCK, measureOver, placeOver } from "./lead-frame-over";

const clockAt = (tall, folded = 32) => ({ style: {}, on: {}, get offsetHeight() { return this.on["data-fold"] ? folded : tall; }, get under() { return this.on["data-under"]; }, toggleAttribute(a, on) { this.on[a] = on; } });
const page = ({ banner, clock } = {}) => { globalThis.document = { querySelector: (q) => (q === BANNER ? (banner ? { getBoundingClientRect: () => banner } : null) : q === CLOCK ? clock || null : null) }; };
afterEach(() => { delete globalThis.document; });

describe("where the app starts", () => {
  it("nobody away and the clock right: at the top, nothing moves", () => { page(); expect(measureOver()).toBe(0); expect(measureOver(120)).toBe(0); });
  it.each([["one line", 52], ["wrapped to two", 95.5]])("away, banner on %s: right below it", (_, tall) => { page({ banner: { height: tall, bottom: tall } }); expect(measureOver()).toBe(tall); });
  it("on a phone with a status bar the banner stands below that bar: its lower edge counts, not its height", () => { page({ banner: { height: 52, bottom: 99 } }); expect(measureOver()).toBe(99); });
  it("a banner that is hidden (backHome passed, the new strip is drawn) counts for nothing", () => { page({ banner: { height: 0, bottom: 0 } }); expect(measureOver()).toBe(0); });
  it("a wrong clock: its warning stands under the banner, and the app under both", () => {
    const alone = clockAt(76); page({ clock: alone }); expect(measureOver()).toBe(76); expect(alone.style.top).toBe("0px"); expect(alone.under).toBe(false);
    const both = clockAt(56); page({ banner: { height: 52, bottom: 52 }, clock: both }); expect(measureOver()).toBe(108); expect(both.style.top).toBe("52px"); expect(both.under).toBe(true);
  });
  it("with the keyboard up the warning is one line, and whole again after it", () => { const c = clockAt(116); page({ banner: { height: 95, bottom: 95 }, clock: c }); expect(measureOver(0, true)).toBe(127); expect(measureOver()).toBe(211); });
  it("with the keyboard up and the page moved, the warning comes along and stays in sight", () => { expect(placeOver({ clock: 76, seen: 200 })).toEqual({ strip: 200, over: 276 }); expect(placeOver({ banner: 52, clock: 76, seen: 10 })).toEqual({ strip: 52, over: 128 }); });
});
it("looks for the name today's banner really has", () => { expect(fs.readFileSync(new URL("../../components/ActiveStoreLayer.jsx", import.meta.url), "utf8")).toContain('data-testid="store-away-banner"'); });
