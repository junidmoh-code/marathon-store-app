// The way to today's app: there while any job is off, gone when all have passed, and every screen that uses it names a place today's app has.
import fs from "node:fs";
import React from "react";
import { act, create } from "react-test-renderer";
import { expect, it, vi } from "vitest";

const old = vi.hoisted(() => vi.fn());
vi.mock("../registry", async (real) => ({ ...(await real()), openOldApp: old }));
import { SCREENS } from "../registry";
import { CurrentAppRow } from "./currentapp";

globalThis.IS_REACT_ACT_ENVIRONMENT = true;
const draw = (may) => { let r; act(() => { r = create(<CurrentAppRow screen="orders.layby" may={may} />); }); return r; };

it("is shown while any job is off, and opens that screen in today's app", () => {
  const r = draw([true, false]); act(() => r.root.findByType("button").props.onClick());
  expect(old).toHaveBeenCalledWith("orders.layby");
});
it("is gone when every job has passed", () => { expect(draw([true, true]).toJSON()).toBe(null); });
it("every screen that uses it names a screen today's app can open", () => {
  const dir = "src/next/screens/", keys = fs.readdirSync(dir).filter((f) => /\.jsx$/.test(f) && !/\.test\./.test(f)).flatMap((f) => [...fs.readFileSync(dir + f, "utf8").matchAll(/<CurrentAppRow screen="([^"]+)"/g)].map((m) => m[1]));
  expect(keys.length).toBeGreaterThan(0);
  for (const k of keys) expect([k, !!(SCREENS[k]?.role || SCREENS[k]?.hash)]).toEqual([k, true]);
});
