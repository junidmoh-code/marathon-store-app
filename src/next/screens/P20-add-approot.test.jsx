// P19/P20 (S145-REDESIGN): AdminHost mounted the way App.jsx mounts it. App.jsx hands every host
// app = { ...useAppEngine(), stockHoldAllowed } (no `access`), and puts access only into the root (useRootHost).
// The real ../engine (createHost, useRootHost, useRoot) is used here; only the old engines are counters.
// No read, no write, no network.
import React, { useCallback } from "react";
import { act, create } from "react-test-renderer";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({ nav: null, adminStarts: 0, issues: 0 }));
vi.mock("../nav", () => ({ useNav: () => m.nav }));
vi.mock("../../firebase", () => ({ functions: { fake: true } }));
vi.mock("firebase/functions", () => ({ httpsCallable: (f, name) => async () => { if (name === "productSaveIssues") m.issues += 1; return { data: { issues: [] } }; } }));
vi.mock("../../createProduct/outboxBrowser", () => ({ startProductOutbox: vi.fn() }));
vi.mock("../../engine/admin", async () => {
  const { useEffect } = await import("react");
  return { useAdminEngine: () => { useEffect(() => { m.adminStarts += 1; }, []); return { addFormBusy: false, saving: false, insightsLog: [], receivePrefill: null, setReceivePrefill() {} }; } };
});
vi.mock("../../engine/productDetail", () => ({ useProductDetailEngine: (args) => ({ product: args.product }) }));
vi.mock("../../engine/names", () => ({ useNameReviewEngine: () => ({ pending: [] }) }));
vi.mock("../../components/admin/duplicateGate", () => ({ prefillIsFresh: () => false }));
vi.mock("../../utils/serverTime", async (orig) => ({ ...(await orig()), serverNowMs: () => 0 }));

const { AdminHost } = await import("../hosts/P19-catalogue.jsx");
const { useRootHost } = await import("../engine");

// App.jsx:77-82 and :160-164, in small: the root gets access, the host gets the app engine without it.
function HostSlot({ app }) {
  const onHeld = useCallback(() => {}, []);
  return <AdminHost app={app} onExit={() => {}} onHeld={onHeld} />;
}
function AppLike({ access, uid = "made-up-admin-1" }) {
  const app = { products: [], orders: [], authUser: React.useMemo(() => ({ uid }), [uid]), stockHoldAllowed: false };
  useRootHost(React.useMemo(() => ({ ...app, access }), [access, app.authUser]));   // eslint-disable-line react-hooks/exhaustive-deps
  return <HostSlot app={app} />;
}
const ADMIN = { canOpen: () => true }, NO_LIST = { canOpen: (k) => k !== "products.list" };

let r = null;
beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  m.adminStarts = 0; m.issues = 0;
  m.nav = { tab: "products", stacks: { products: [{ key: "products.home", params: {} }, { key: "products.list", params: {} }] }, pop: vi.fn() };
});
afterEach(async () => { if (r) await act(async () => { r.unmount(); }); r = null; vi.unstubAllGlobals(); });

it("mounted as App.jsx mounts it (no access on the host's app, access in the root): the engine starts on products.list", async () => {
  await act(async () => { r = create(<AppLike access={ADMIN} />); });
  await act(async () => { await new Promise((res) => setTimeout(res, 10)); });
  expect(m.adminStarts).toBe(1);
  expect(m.issues).toBe(1);
});

it("another person signs in who may not open the list (the root still holds the last person for one draw): nothing more starts", async () => {
  await act(async () => { r = create(<AppLike access={ADMIN} />); });
  await act(async () => { await new Promise((res) => setTimeout(res, 10)); });
  expect(m.adminStarts).toBe(1); expect(m.issues).toBe(1);
  await act(async () => { r.update(<AppLike access={NO_LIST} uid="made-up-staff-2" />); });
  await act(async () => { await new Promise((res) => setTimeout(res, 10)); });
  expect(m.adminStarts).toBe(1); expect(m.issues).toBe(1);
});
