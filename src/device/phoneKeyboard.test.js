import { describe, it, expect } from "vitest";
import { isPhone, moveFor } from "./phoneKeyboard.js";
const dev = (userAgent, width, height, maxTouchPoints = 5) => ({ navigator: { userAgent, maxTouchPoints }, screen: { width, height } });
const AND = (m, mobile) => `Mozilla/5.0 (Linux; Android 13; ${m}) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 ${mobile ? "Mobile " : ""}Safari/537.36`;
const IPHONE = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148 Safari/604.1", MAC = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 Safari/605.1.15";

describe("isPhone", () => {
  it.each([
    ["iPhone SE", dev(IPHONE, 320, 568)], ["iPhone Pro Max", dev(IPHONE, 440, 956)], ["iPhone, desktop site", dev(MAC, 402, 874)],
    ["Galaxy A", dev(AND("SM-A155F", true), 384, 854)], ["old 16:9 Android", dev(AND("SM-J500", true), 360, 640)], ["Galaxy Ultra, small text", dev(AND("SM-S928B", true), 480, 1040)],
  ])("%s is a phone, upright and sideways", (_n, w) => {
    expect(isPhone(w)).toBe(true);
    expect(isPhone(dev(w.navigator.userAgent, w.screen.height, w.screen.width))).toBe(true);
  });
  it.each([
    ["iPad", dev(MAC, 744, 1133)], ["iPad in the old style", dev("Mozilla/5.0 (iPad; CPU OS 12_0 like Mac OS X) Mobile/15E148", 768, 1024)],
    ["wall tablet", dev(AND("SM-X200", false), 800, 1280)], ["small tablet", dev(AND("SM-T220", false), 600, 960)],
    ["TV box 1080p that says Mobile", dev(AND("X96 mini", true), 960, 540)], ["TV box 720p that says Mobile", dev(AND("TX3", true), 854, 480)],
    ["Android TV", dev(AND("BRAVIA 4K", true), 960, 540)], ["Windows touch till", dev("Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/131.0", 1024, 768, 10)],
    ["Linux panel", dev("Mozilla/5.0 (X11; Linux armv7l) Chrome/120.0", 800, 480, 5)], ["Mac", dev(MAC, 1440, 900, 0)],
  ])("%s keeps the app's own keyboard rule", (_n, w) => {
    expect(isPhone(w)).toBe(false);
    expect(isPhone(dev(w.navigator.userAgent, w.screen.height, w.screen.width, w.navigator.maxTouchPoints))).toBe(false);
  });
  it("is false where there is no window", () => expect(isPhone(null)).toBe(false));
});

describe("moveFor", () => {
  const view = { from: 60, to: 500 };
  it("leaves a box that is in view", () => expect(moveFor({ top: 200, bottom: 240 }, view)).toBe(0));
  it("lifts a box out from under the keyboard", () => expect(moveFor({ top: 600, bottom: 640 }, view)).toBe(152));
  it("brings down a box hidden by the header", () => expect(moveFor({ top: 20, bottom: 60 }, view)).toBe(-52));
  it("never pushes the top of a tall box out of view", () => expect(moveFor({ top: 100, bottom: 900 }, view)).toBe(28));
});
