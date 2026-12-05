// S25-FASTSAVE (Junid, 5 Dec 2026): every phone takes the new build by itself,
// at a safe moment — never mid-form, never with unsaved typing.
import { describe, it, expect, beforeEach } from "vitest";
import {
  shouldReloadAtSafeMoment, SAFE_IDLE_MS, SAFE_HIDDEN_MS, FORCED_MAX_ATTEMPTS,
  noteEdited, hasUnsavedInput, _resetEditedForTests,
} from "./updateChecker.js";

const base = { updateAvailable: true, busy: false, dirty: false, tvRoute: false, visible: true, msSinceActivity: SAFE_IDLE_MS, hiddenMs: 0 };

describe("shouldReloadAtSafeMoment", () => {
  it("reloads an open, untouched phone once a new build is out — any time of day", () => {
    expect(shouldReloadAtSafeMoment(base)).toBe(true);
  });
  it("never while someone is using it", () => {
    expect(shouldReloadAtSafeMoment({ ...base, msSinceActivity: SAFE_IDLE_MS - 1 })).toBe(false);
  });
  it("never mid-form or mid-save (anything registered busy)", () => {
    expect(shouldReloadAtSafeMoment({ ...base, busy: true })).toBe(false);
    expect(shouldReloadAtSafeMoment({ ...base, busy: true, visible: false, hiddenMs: 10 * SAFE_HIDDEN_MS })).toBe(false);
  });
  it("never with unsaved typing on screen", () => {
    expect(shouldReloadAtSafeMoment({ ...base, dirty: true })).toBe(false);
    expect(shouldReloadAtSafeMoment({ ...base, dirty: true, visible: false, hiddenMs: 10 * SAFE_HIDDEN_MS })).toBe(false);
  });
  it("reloads while the phone is away (hidden) for a minute, so nobody watches it", () => {
    expect(shouldReloadAtSafeMoment({ ...base, visible: false, msSinceActivity: 0, hiddenMs: SAFE_HIDDEN_MS })).toBe(true);
    expect(shouldReloadAtSafeMoment({ ...base, visible: false, msSinceActivity: 0, hiddenMs: SAFE_HIDDEN_MS - 1 })).toBe(false);
  });
  it("never the TV board (it has its own night rule)", () => {
    expect(shouldReloadAtSafeMoment({ ...base, tvRoute: true })).toBe(false);
  });
  it("nothing to take, nothing to do", () => {
    expect(shouldReloadAtSafeMoment({ ...base, updateAvailable: false })).toBe(false);
  });
  it("one attempt per build, so a lagging CDN cannot loop it; a mirrored device gets the forced floor", () => {
    expect(shouldReloadAtSafeMoment({ ...base, alreadyAttempted: true })).toBe(false);
    expect(shouldReloadAtSafeMoment({ ...base, forced: true, attempts: FORCED_MAX_ATTEMPTS - 1 })).toBe(true);
    expect(shouldReloadAtSafeMoment({ ...base, forced: true, attempts: FORCED_MAX_ATTEMPTS })).toBe(false);
  });
});

describe("hasUnsavedInput", () => {
  const el = (over) => ({ tagName: "INPUT", type: "text", value: "", isConnected: true, ...over });
  beforeEach(() => _resetEditedForTests());

  it("a field typed into and still showing counts", () => {
    const name = el({ value: "Nike tech fleece" });
    noteEdited(name);
    expect(hasUnsavedInput()).toBe(true);
  });
  it("stops counting when the form saved and cleared it", () => {
    const name = el({ value: "Nike tech fleece" });
    noteEdited(name);
    name.value = "";
    expect(hasUnsavedInput()).toBe(false);
  });
  it("stops counting when the screen closed (field gone)", () => {
    const qty = el({ value: "35" });
    noteEdited(qty);
    qty.isConnected = false;
    expect(hasUnsavedInput()).toBe(false);
  });
  it("ticks and radios are not typing; a chosen file is", () => {
    noteEdited(el({ type: "checkbox", value: "on" }));
    expect(hasUnsavedInput()).toBe(false);
    noteEdited(el({ type: "file", value: "", files: [{}] }));
    expect(hasUnsavedInput()).toBe(true);
  });
  it("a changed picker (<select>) is not typing", () => {
    noteEdited({ tagName: "SELECT", value: "central", isConnected: true });
    expect(hasUnsavedInput()).toBe(false);
  });
  it("contenteditable text counts", () => {
    noteEdited({ tagName: "DIV", isContentEditable: true, textContent: "note", isConnected: true });
    expect(hasUnsavedInput()).toBe(true);
  });
  it("textareas count, non-form elements are ignored", () => {
    noteEdited({ tagName: "DIV", value: "x", isConnected: true });
    expect(hasUnsavedInput()).toBe(false);
    noteEdited({ tagName: "TEXTAREA", value: "note", isConnected: true });
    expect(hasUnsavedInput()).toBe(true);
  });
});
