// The two old cards write just by opening (the owner's saved selection, Find-box work, landed photos, the photo queue's
// clean-up), so their engines run only when "bf.open" / "bfc.open" may write. Off: the engine is never called.
import React from "react";
import { act, create } from "react-test-renderer";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const sw = { on: false };
vi.mock("../writes", () => ({ MADE_UP: false, writeSwitch: () => () => sw.on }));
const bfEngine = vi.fn(() => ({ busy: false, pending: new Set(), progress: null, d: null }));
const candEngine = vi.fn(() => ({ working: null }));
vi.mock("../../components/blackFriday/BlackFridayScreen.engine.jsx", () => ({ useBlackFridayEngine: (...a) => bfEngine(...a) }));
vi.mock("../../components/bfCandidates/BfCandidatesScreen.engine.jsx", () => ({ useBfCandidatesEngine: (...a) => candEngine(...a) }));
const { bfApi, candApi } = vi.hoisted(() => ({ bfApi: { name: "bf", selSave: vi.fn(), boxFind: vi.fn(), bfCampaignList: vi.fn(), genQueue: vi.fn() }, candApi: { name: "bfc", bfSaleList: vi.fn(), bfSaleSet: vi.fn(), photoLanded: vi.fn() } }));
vi.mock("../../components/blackFriday/blackFridayApi", () => ({ blackFridayApi: bfApi }));
vi.mock("../../components/bfCandidates/bfCandidatesApi", () => ({ bfCandidatesApi: candApi }));
import { BfCandidatesHost, BlackFridayHost, OFF, useBfCandidates, useBlackFriday } from "./P24-blackfriday.jsx";

let seen = {};
const Probe = () => { seen = { bf: useBlackFriday(), cand: useBfCandidates() }; return null; };
const mount = () => { let r; act(() => { r = create(<><BlackFridayHost onExit={() => {}} onHeld={() => {}} /><BfCandidatesHost onExit={() => {}} onHeld={() => {}} /><Probe /></>); }); return r; };

beforeEach(() => { vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true); bfEngine.mockClear(); candEngine.mockClear(); seen = {}; });
afterEach(() => { vi.unstubAllGlobals(); sw.on = false; });

describe("P24 hosts", () => {
  it("opening not tested yet: neither old engine runs, the screens get OFF", () => {
    const r = mount();
    expect(bfEngine).not.toHaveBeenCalled(); expect(candEngine).not.toHaveBeenCalled();
    expect(seen.bf).toBe(OFF); expect(seen.cand).toBe(OFF);
    for (const f of [...Object.values(bfApi), ...Object.values(candApi)]) if (f.mock) expect(f).not.toHaveBeenCalled();
    act(() => { r.unmount(); });
  });
  it("opening may write (its test passed, or the made-up-data build): both engines run with the old app's api", () => {
    sw.on = true;
    const r = mount();
    expect(bfEngine).toHaveBeenCalled(); expect(bfEngine.mock.calls[0][0].api).toBe(bfApi);
    expect(candEngine).toHaveBeenCalled(); expect(candEngine.mock.calls[0][0].api).toBe(candApi);
    expect(seen.bf.off).toBeUndefined(); expect(seen.cand.api).toBe(candApi);
    act(() => { r.unmount(); });
  });
});
