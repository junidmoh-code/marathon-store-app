// ─── P29-cards hosts: which of today's engines run, and when ──
// Card machines' engine runs for you.cards and you.cards.terminals; the terminal settings' engine only for the
// owner and only while Card Terminals is in the You stack (today: isOwner && settingsOpen). Cost Watch gets the
// signed-in person as authUser. The engines themselves are stand-ins here; what is checked is who runs them.
import { describe, it, expect, vi, afterEach } from "vitest";
import React from "react";
import TestRenderer, { act } from "react-test-renderer";

const s = vi.hoisted(() => ({ owner: true, stack: [], terms: 0, termArgs: null, cost: null, busy: false }));
vi.mock("../nav", () => ({ useNav: () => ({ stacks: { you: s.stack } }) }));
vi.mock("../../components/cardrecon/CardReconScreen.engine.jsx", () => ({
  useCardReconEngine: () => ({ isOwner: s.owner, terminals: { 1: {} }, assignTid: "T1", work: s.busy ? { 1: { phase: "busy" } } : {}, attaching: false }),
}));
vi.mock("../../components/cardrecon/TerminalSettings.engine.jsx", () => ({
  useTerminalSettingsEngine: (a) => { s.terms += 1; s.termArgs = a; return { busy: false }; },
}));
vi.mock("../../components/admin/CostWatchCard.engine.jsx", () => ({ useCostWatchEngine: (a) => { s.cost = a; return { engineReady: true }; } }));

const H = await import("./P29-cards.jsx");
const mounted = [];
const render = (el) => { let t; act(() => { t = TestRenderer.create(el); }); mounted.push(t); return t; };
afterEach(() => { act(() => { while (mounted.length) mounted.pop().unmount(); }); s.terms = 0; s.termArgs = null; s.busy = false; });

describe("P29-cards hosts", () => {
  it("you.cards alone: no terminal settings engine", () => {
    s.owner = true; s.stack = [{ key: "you.home" }, { key: "you.cards" }];
    render(<H.CardsHost onExit={() => {}} onHeld={() => {}} />);
    expect(s.terms).toBe(0);
  });
  it("Card Terminals open, the owner: it runs with today's props", () => {
    s.owner = true; s.stack = [{ key: "you.home" }, { key: "you.cards" }, { key: "you.cards.terminals" }];
    render(<H.CardsHost onExit={() => {}} onHeld={() => {}} />);
    expect(s.terms).toBeGreaterThan(0);
    expect(s.termArgs.terminals).toEqual({ 1: {} });
    expect(s.termArgs.assignTid).toBe("T1");
  });
  it("Card Terminals open, not the owner: it never runs", () => {
    s.owner = false; s.stack = [{ key: "you.home" }, { key: "you.cards" }, { key: "you.cards.terminals" }];
    render(<H.CardsHost onExit={() => {}} onHeld={() => {}} />);
    expect(s.terms).toBe(0);
  });
  it("a capture on its way holds the host", () => {
    s.owner = false; s.stack = [{ key: "you.cards" }]; s.busy = true;
    const held = vi.fn();
    render(<H.CardsHost onExit={() => {}} onHeld={held} />);
    expect(held).toHaveBeenLastCalledWith(true);
  });
  it("Cost Watch gets the signed-in person", () => {
    render(<H.CostHost app={{ authUser: { email: "owner@example.invalid" } }} onExit={() => {}} onHeld={() => {}} />);
    expect(s.cost.authUser).toEqual({ email: "owner@example.invalid" });
  });
  it("every write is off: the one switch (src/next/writes.js, not mocked here), nothing passed yet", () => {
    expect(H.PASSED).toEqual({});
    for (const j of ["capture-photo", "capture-typed", "typed-only", "replace-capture", "replace-typed", "terminal-add", "assign", "terminal-edit", "replace-tid", "move", "retire", "reinstate"]) {
      expect(H.mayWrite(j), j).toBe(false);
    }
  });
});
