// P09-intake: a small way to draw a screen and tap it in a unit test without a browser document
// (this repository has react-test-renderer, not jsdom). Only for P09-intake's own tests.
import React from "react";
import TestRenderer, { act } from "react-test-renderer";

/** What the kit's overlays and screens touch of the page, made harmless. */
export function fakePage() {
  const el = () => ({ focus() {}, contains: () => true, addEventListener() {}, removeEventListener() {}, toggleAttribute() {}, getBoundingClientRect: () => ({ top: 0, left: 0, right: 390, bottom: 844, width: 390, height: 844 }), style: {}, scrollTop: 0, offsetHeight: 0 });
  globalThis.document = globalThis.document || { getElementById: () => el(), querySelectorAll: () => [], activeElement: null, body: el() };
  globalThis.window = globalThis.window || { innerWidth: 390, innerHeight: 844, addEventListener() {}, removeEventListener() {}, location: { pathname: "/new.html", assign() {} }, history: {} };
  globalThis.requestAnimationFrame = globalThis.requestAnimationFrame || ((f) => setTimeout(f, 0));
  globalThis.cancelAnimationFrame = globalThis.cancelAnimationFrame || ((t) => clearTimeout(t));
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  return { createNodeMock: el };
}

const tick = () => new Promise((r) => setTimeout(r, 0));
const text = (n) => (n == null || typeof n === "boolean" ? "" : typeof n === "string" || typeof n === "number" ? String(n) : Array.isArray(n) ? n.map(text).join("") : text(n.children));

export async function draw(element) {
  const opts = fakePage(); let r;
  await act(async () => { r = TestRenderer.create(element, opts); await tick(); });
  const hosts = () => r.root.findAll((n) => typeof n.type === "string");
  const api = {
    /** the first drawn element whose props pass the test */
    find: (test) => hosts().find((n) => test(n.props)) || null,
    /** a button by its words (a regular expression) */
    button: (re) => hosts().find((n) => n.type === "button" && re.test(nodeText(n).trim())) || null,
    text: () => text(r.toJSON()),
    tap: async (node) => { if (!node) throw new Error("nothing to tap"); await act(async () => { node.props.onClick?.({ preventDefault() {}, stopPropagation() {} }); await tick(); await tick(); }); },
    again: async (el) => { await act(async () => { r.update(el); await tick(); }); },
    done: async () => { await act(async () => { r.unmount(); await tick(); }); },
  };
  return api;
}
// The words inside a drawn element, from the renderer's own tree.
function nodeText(n) { return n.children.map((c) => (typeof c === "string" ? c : nodeText(c))).join(""); }
export { React };
