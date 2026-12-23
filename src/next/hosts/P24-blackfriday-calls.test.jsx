// BF Candidates, what is asked for on opening and on "In store since" (cloud run 51449215751, "in store since May"):
// the new host runs today's own engine, so it asks for exactly today's lists. Today's card and the new host are run
// side by side on the same made-up answers and the same clock, and their bfSaleList calls (api.list) are counted.
// Opening asks for the first tab at "july" (today's default), once. A choice made within 1.2 s asks for that list,
// then the other two tabs ahead for it. A choice made after 1.2 s comes after today's own look-ahead at "july": the
// two extra calls the cloud saw are that look-ahead (the job's new path took longer than 1.2 s), the same in both.
import React from "react";
import { act, create } from "react-test-renderer";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../writes", () => ({ MADE_UP: true, writeSwitch: () => () => true }));
vi.mock("../../components/blackFriday/blackFridayApi", () => ({ blackFridayApi: {} }));
const { candApi } = vi.hoisted(() => ({ candApi: {} }));
vi.mock("../../components/bfCandidates/bfCandidatesApi", () => ({ bfCandidatesApi: candApi }));
import { BfCandidatesHost, useBfCandidates } from "./P24-blackfriday.jsx";
import BfCandidatesScreen from "../../components/bfCandidates/BfCandidatesScreen";
import { forgetKept } from "../../components/bfCandidates/BfCandidatesScreen.engine.jsx";

const answer = () => ({ rows: [], counts: { clothing: 0, sneakers: 0, onSale: 0, removed: 0 }, total: 0, more: false, cutoff: "july", cutoffs: [{ key: "may", label: "May" }, { key: "july", label: "July" }] });
function fill(api) {
  for (const k of Object.keys(api)) delete api[k];
  Object.assign(api, {
    thumb: (u) => u, list: vi.fn(async () => answer()), removed: vi.fn(async () => ({ ok: true, removed: [] })),
    photoMark: vi.fn(async () => ({ ok: true, since: 1 })), photoLanded: vi.fn(async () => ({ ok: false, pending: false })),
  });
  return api;
}
const later = (ms) => act(async () => { await vi.advanceTimersByTimeAsync(ms); });
const lists = (api) => api.list.mock.calls.map(([t, w, from]) => `${t}|${w}|${from}`);

let C = null;
const Probe = () => { C = useBfCandidates(); return null; };
async function openNew() { fill(candApi); let r; await act(async () => { r = create(<><BfCandidatesHost onExit={() => {}} onHeld={() => {}} /><Probe /></>); }); await later(0); return { r, api: candApi, pick: (w) => act(async () => { C.setCutoff(w); }) }; }
async function openOld() {
  const api = fill({}); let r;
  await act(async () => { r = create(<BfCandidatesScreen api={api} onExit={() => {}} />); }); await later(0);
  const sel = () => r.root.find((n) => n.type === "select" && n.props["aria-label"] === "In store since");
  return { r, api, pick: (w) => act(async () => { sel().props.onChange({ target: { value: w } }); }) };
}

beforeEach(() => { vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true); vi.useFakeTimers(); forgetKept(); C = null; });
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

describe("BF Candidates asks for today's lists", () => {
  for (const at of [900, 1500]) {
    it(`"In store since" May chosen ${at} ms after opening: the new host asks for exactly what today's card asks`, async () => {
      const got = {};
      for (const [k, open] of [["old", openOld], ["new", openNew]]) {
        forgetKept();
        const o = await open();
        expect(lists(o.api)).toEqual(["clothing|july|0"]);   // opening: today's first tab and default, once
        await later(at); await o.pick("may"); await later(2000);
        got[k] = lists(o.api);
        act(() => { o.r.unmount(); });
      }
      expect(got.new).toEqual(got.old);
      const ahead = ["sneakers|may|0", "onsale|may|0"];
      expect(got.new).toEqual(at < 1200 ? ["clothing|july|0", "clothing|may|0", ...ahead] : ["clothing|july|0", "sneakers|july|0", "onsale|july|0", "clothing|may|0", ...ahead]);
    });
  }
});
