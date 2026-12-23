// P20-add, products.add.saving with the write switch ON (as in the made-up-data build): Try Now asks the
// outbox to send that one product now, as today's button does. The outbox is a fake: no database, no network.
import React from "react";
import { act, create } from "react-test-renderer";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({ drafts: [], retryNow: null, A: null }));
vi.mock("../writes", () => ({ MADE_UP: true, writeSwitch: () => () => true }));
vi.mock("../hosts/P19-catalogue.jsx", () => ({ useAdmin: () => m.A, useSaveIssues: () => null }));
vi.mock("../nav", async (orig) => ({ ...(await orig()), useNav: () => ({ tab: "stock", stacks: {}, push: vi.fn(), pop: vi.fn() }), useScreen: () => ({ id: 1, top: true }) }));
vi.mock("../registry", () => ({ SCREENS: {}, openOldApp: vi.fn() }));
vi.mock("../../createProduct/outboxBrowser", () => ({ useSavingProducts: () => m.drafts, outbox: { retryNow: (...a) => m.retryNow(...a), dismiss: vi.fn() }, startProductOutbox: () => {} }));
vi.mock("../../update/updateChecker.js", () => ({ setUpdateBusy: () => {} }));
vi.mock("../../firebase", () => ({ functions: {} }));
vi.mock("firebase/functions", () => ({ httpsCallable: () => vi.fn() }));
vi.mock("./P19-catalogue-box.jsx", () => ({ FindBoxPanel: () => null, UploadBoxPanel: () => null, hasBoxTools: () => false, boxKindOf: () => "shoe" }));
vi.mock("../kit", () => {
  const Page = ({ children }) => <div>{children}</div>;
  const Group = ({ children }) => <section>{children}</section>;
  const Row = ({ title, sub, value, right, onClick, disabled, button, red, icon, ...p }) => (onClick ? <button type="button" onClick={onClick} disabled={disabled} {...p}>{title}{sub}</button> : <div {...p}>{title}{sub}</div>);
  const State = ({ title, text }) => <div>{title}{text}</div>;
  return { Page, Group, Row, State };
});

import { OUTBOX_OFF, SavingScreen, mayWrite } from "./P20-add-saving.jsx";

let root;
beforeEach(() => { vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true); m.retryNow = vi.fn(); root = null; });
afterEach(async () => { if (root) await act(async () => { root.unmount(); }); vi.unstubAllGlobals(); });

it("Try Now sends that product now, and says nothing about tests", async () => {
  expect(mayWrite("saving.trynow")).toBe(true);
  m.drafts = [{ key: "w1", name: "W", status: "queued", onDisk: true, error: { retrying: true }, sending: false }];
  await act(async () => { root = create(<SavingScreen />); });
  const b = root.root.find((n) => n.type === "button" && n.props["data-act"] === "try-now");
  expect(b.props.disabled).toBe(false);
  await act(async () => { b.props.onClick(); });
  expect(m.retryNow).toHaveBeenCalledWith("w1"); expect(m.retryNow).toHaveBeenCalledTimes(1);
  expect(JSON.stringify(root.toJSON())).not.toContain("Not tested yet");
});

it("the stock follow-up goes to AdminView's onDraftReceived with that product", async () => {
  m.A = { distribProduct: null, onFixDraft: vi.fn(), onDraftReceived: vi.fn() };
  m.drafts = [{ key: "k1", name: "R", status: "done", onDisk: true, result: { productId: "p1", sku: "S1", received: [{ size: "8", added: 1 }], recvLoc: "central", warnings: [] } }];
  await act(async () => { root = create(<SavingScreen />); });
  const b = root.root.find((n) => n.type === "button" && n.props["data-act"] === "received");
  expect(b.props.disabled).toBe(false);
  await act(async () => { b.props.onClick(); });
  expect(m.A.onDraftReceived).toHaveBeenCalledWith(m.drafts[0]);
});

it("with today's outbox started here (productOutbox on) and nothing in it: Nothing Saving, and no word about today's app", async () => {
  expect(mayWrite("productOutbox")).toBe(true);
  m.drafts = [];
  await act(async () => { root = create(<SavingScreen />); });
  const t = JSON.stringify(root.toJSON());
  expect(t).toContain("Nothing Saving");
  expect(t).not.toContain(OUTBOX_OFF);
});
