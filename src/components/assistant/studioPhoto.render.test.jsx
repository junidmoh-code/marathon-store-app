import { describe, it, expect } from "vitest";
import React from "react";
import TestRenderer, { act } from "react-test-renderer";
import { StudioPhoto, studioThumbUrl, withStudioFirst } from "./StudioPhoto.jsx";

const url = (path) => `https://firebasestorage.googleapis.com/v0/b/marathon-club.firebasestorage.app/o/${encodeURIComponent(path)}?alt=media`;
const original = url("products/p1/photo.jpg");
const studio = url("products/p1/new_arrivals/gen_1.jpg");
const draw = (product) => {
  let r;
  act(() => { r = TestRenderer.create(<StudioPhoto product={product} fallback={<span>original</span>} />); });
  return r;
};

describe("StudioPhoto", () => {
  it("draws a thumbnail of the approved studio photo, never the master", () => {
    const img = draw({ id: "p1", photoUrl: original, studioPhotoUrl: studio }).root.findByType("img");
    expect(img.props.src).toBe(studioThumbUrl(studio));
  });
  it("falls back when there is none, or the product was re-shot since", () => {
    expect(draw({ id: "p1", photoUrl: original }).toJSON().children).toEqual(["original"]);
    const stale = { id: "p1", photoUrl: original, studioPhotoUrl: studio, studioPhotoSource: { at: 5 }, photoUpdatedAt: 9 };
    expect(draw(stale).toJSON().children).toEqual(["original"]);
  });
  it("falls back when the thumbnail fails to load", () => {
    const r = draw({ id: "p1", photoUrl: original, studioPhotoUrl: studio });
    act(() => { r.root.findByType("img").props.onError(); });
    expect(r.toJSON().children).toEqual(["original"]);
  });
  it("keeps the original in the lightbox, after the studio photo", () => {
    expect(withStudioFirst({ studioPhotoUrl: studio }, [original])).toEqual([studio, original]);
    expect(withStudioFirst({}, [original])).toEqual([original]);
  });
});
