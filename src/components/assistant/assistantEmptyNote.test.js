import { describe, it, expect, vi } from "vitest";
import { assistantEmptyText, NOTE_LOADING, NOTE_RETRYING } from "./AssistantEmptyNote";
import { markScreenReady, whenScreenReady, screenIsReady, resetScreenReadyForTests } from "../../offline/screenReady";

const base = { poolEmpty: false, slow: false, stockLoading: false, splitOn: false, searchTyped: false, wantsClothing: false };

describe("assistant empty note", () => {
  it("never says 'no match' on an untouched screen", () => {
    for (const poolEmpty of [true, false]) for (const slow of [true, false]) for (const wantsClothing of [true, false]) {
      expect(assistantEmptyText({ ...base, poolEmpty, slow, wantsClothing })).not.toMatch(/match/i);
    }
  });
  it("loading while the catalogue arrives, retrying when slow", () => {
    expect(assistantEmptyText({ ...base, poolEmpty: true, searchTyped: true })).toBe(NOTE_LOADING);
    expect(assistantEmptyText({ ...base, poolEmpty: true, slow: true })).toBe(NOTE_RETRYING);
  });
  it("'no match' only after the person typed or picked", () => {
    expect(assistantEmptyText({ ...base, searchTyped: true })).toBe("No products match your search.");
    expect(assistantEmptyText({ ...base, splitOn: true })).toBe("No products match this search.");
    expect(assistantEmptyText({ ...base, stockLoading: true, splitOn: true })).toBe("Checking stock…");
  });
});

describe("screenReady", () => {
  it("releases waiters on mark, and on the cap", async () => {
    resetScreenReadyForTests();
    const w = whenScreenReady(60000);
    expect(screenIsReady()).toBe(false);
    markScreenReady();
    await w;
    expect(screenIsReady()).toBe(true);
    resetScreenReadyForTests();
    vi.useFakeTimers();
    const c = whenScreenReady(1000);
    vi.advanceTimersByTime(1001);
    await c;
    vi.useRealTimers();
    resetScreenReadyForTests();
  });
});
