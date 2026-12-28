import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import React from "react";
import TestRenderer, { act } from "react-test-renderer";
import { FullPhoto } from "./FullPhoto.jsx";
import { noteShown, _resetCardPhotoForTests } from "../../utils/cardPhoto";

const FULL = "https://x/full.jpg", SMALL = "https://x/small.webp";
let decoded;
const draw = (props) => { let t; act(() => { t = TestRenderer.create(<FullPhoto src={FULL} {...props} />); }); return t; };
const img = (t) => t.root.findByType("img");
beforeEach(() => {
  _resetCardPhotoForTests();
  vi.stubGlobal("Image", class { decode() { return new Promise((ok) => { decoded = ok; }); } });
});
afterEach(() => vi.unstubAllGlobals());

describe("<FullPhoto>", () => {
  it("the card's small copy at once, then the full photo when it is decoded", async () => {
    noteShown(SMALL, FULL, [], {});
    const t = draw(); expect(img(t).props.src).toBe(SMALL);
    await act(async () => { decoded(); });
    expect(img(t).props.src).toBe(FULL);
  });
  it("a small copy that fails is replaced by the full photo; the caller hears nothing", () => {
    noteShown(SMALL, FULL, [], {});
    const onError = vi.fn(), t = draw({ onError });
    act(() => { img(t).props.onError({}); });
    expect(img(t).props.src).toBe(FULL); expect(onError).not.toHaveBeenCalled();
    act(() => { img(t).props.onError({}); });
    expect(onError).toHaveBeenCalledTimes(1);               // the full one failing is the caller's, as before
  });
  it("no small copy on the phone: the full photo straight away", () => { expect(img(draw()).props.src).toBe(FULL); });
});
