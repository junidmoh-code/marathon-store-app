// CameraCover with a stand-in for the reader (S145-REDESIGN): what it says after a read, and when it is opened again.
import React from "react";
import TestRenderer, { act } from "react-test-renderer";
import { afterAll, beforeAll, expect, it, vi } from "vitest";

globalThis.IS_REACT_ACT_ENVIRONMENT = true;
const h = vi.hoisted(() => ({ reader: null, starts: 0 }));
vi.mock("../../components/stock/CameraScanner", async () => { const { useEffect } = await import("react"); return { default: (p) => { useEffect(() => { h.reader = p; h.starts += 1; return () => { h.reader = null; }; }, []); return null; } }; });
// The real Cover keeps its content while it slides away; this one always keeps it, which is the harder case.
vi.mock("../kit", async (real) => ({ ...(await real()), Cover: ({ children }) => children }));
const had = { window: globalThis.window, document: globalThis.document }; let CameraCover;
beforeAll(async () => { globalThis.window = Object.assign(new EventTarget(), { matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }) }); globalThis.document = { getElementById: () => null }; ({ CameraCover } = await import("./camera")); });
afterAll(() => { globalThis.window = had.window; globalThis.document = had.document; });

it("many: says the last code and reads on; opened again it has forgotten it; closing takes the reader away", async () => {
  const read = vi.fn(); let tree; const see = (open) => act(async () => { const x = <CameraCover open={open} many onRead={read} onClose={() => {}} hint="Hold it still" />; if (tree) tree.update(x); else tree = TestRenderer.create(x, { createNodeMock: () => ({ querySelector: () => null }) }); await new Promise((r) => setTimeout(r, 20)); });
  const says = () => JSON.stringify(tree.root.findByProps({ role: "status", className: "nx-t-sub nx-cam__h" }).children.map((c) => (typeof c === "string" ? c : c.props.children)));
  await see(true); expect(h.reader).toBeTruthy(); expect(says()).toContain("Hold it still");
  const was = h.starts; await act(async () => { h.reader.onScan("6001234567890"); await new Promise((r) => setTimeout(r, 20)); });
  expect(read.mock.calls[0][0]).toBe("6001234567890"); expect(says()).toContain("6001234567890"); expect(h.starts).toBe(was + 1); expect(h.reader).toBeTruthy();
  await see(false); expect(h.reader).toBe(null);
  await see(true); expect(says()).toContain("Hold it still"); expect(says()).not.toContain("6001234567890"); expect(h.reader).toBeTruthy();
  await act(async () => { tree.unmount(); });
});
