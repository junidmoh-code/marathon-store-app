// Perf harness entry: seed the fake database, THEN start the real app
// (src/main.jsx, untouched). Local only; never deployed.
import { seed, NET, _dump, _serverApply } from "./fakeDb.js";
import { CALLABLES } from "./fakeFirebase.js";

// A stand-in for the createProduct Cloud Function: the SAME shared core the
// real function runs (createProductCore.js), applied to the fake database as
// a server write. (import.meta.glob so this entry still builds on a tree that
// has no src/createProduct — the baseline.)
const coreMods = import.meta.glob("../../../src/createProduct/createProductCore.js");
const coreLoad = Object.values(coreMods)[0];
if (coreLoad) {
  const done = new Map();
  CALLABLES.createProduct = async (data) => {
    const core = await coreLoad();
    const cleaned = core.cleanCreatePayload(data);
    if (!cleaned.ok) throw Object.assign(new Error(cleaned.message), { code: `functions/${cleaned.code}` });
    const payload = cleaned.payload;
    if (done.has(payload.key)) return { ...done.get(payload.key), repeated: true };
    const now = Date.now();
    const args = { taxonomy: core.resolveTaxonomy(_dump(core.TAXONOMY_PATH)), payload, uid: "harness", nowMs: now, nowIso: new Date(now).toISOString(), canStock: true, printedOwners: null, locationExists: true };
    const r = core.reserveCounters(_dump("products_meta"), core.sizeCodesNeeded(args));
    const plan = core.buildCreatePlan({ ...args, reserved: r });
    if (!plan.ok) throw Object.assign(new Error(plan.message), { code: `functions/${plan.code}` });
    _serverApply({ products_meta: r.meta, ...plan.updates });
    const result = core.normaliseResult(plan.result);
    done.set(payload.key, result);
    return result;
  };
}
(async () => {
  // ?perfnet=off answers at once: for finding selectors, never for a measurement.
  if (/[?&]perfnet=off/.test(location.search)) NET.on = false;
  const t0 = performance.now();
  const root = await (await fetch("/__seed.json")).json();
  seed(root);
  window.__perfSeedMs = Math.round(performance.now() - t0);
  window.__perfAppStart = performance.now();
  await import("../../../src/main.jsx");
})();
