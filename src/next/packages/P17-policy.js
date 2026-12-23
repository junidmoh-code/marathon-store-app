// P17-policy: the screens for the numbers. Engine Policy, one category, Seating and Arming, and one product's
// targets. THEY NEVER CHANGE A NUMBER, A DEFAULT, A LIMIT, A CHECK OR A FORMULA (CLAUDE.md, Junid's two rules):
// every value, plan and write comes from today's code, imported, lifted, or (for the guarded files) copied word
// for word and proven by src/next/hosts/P17-policy.copy.test.js.
import { screen } from "../lazy";

/** Buttons that write stay off on the preview (live data) until their same-writes test and review pass
 *  (Junid's all-out brief, 23 Dec). The test build runs on made-up data (window.__qa is its fake database),
 *  so the buttons work there and the tests can prove them. Set a job to true only after both have passed. */
export const TESTED = { product: false, seating: false, targets: false, policy: false };
export const writesOn = (job) => TESTED[job] === true || (typeof window !== "undefined" && !!window.__qa);
export const NOT_TESTED = "Not tested yet";

/** The viewer today's app hands Engine Policy (App.jsx, the ENGINE_POLICY route): the Auth email, the permission
 *  flags and the stock role of the /users record. */
export const viewerOf = (app) => ({ email: app?.authUser?.email, permFlags: app?.permRecord?.permFlags, stockRole: app?.permRecord?.stockRole });

export default {
  screens: {
    "stock.product": screen(() => import("../screens/P17-policy-product.jsx"), "ProductStock"),
    "stock.settings.engine": screen(() => import("../screens/P17-policy.jsx"), "EnginePolicy"),
    "stock.settings.engine.category": screen(() => import("../screens/P17-policy.jsx"), "EngineCategory"),
    "stock.settings.seating": screen(() => import("../screens/P17-policy-seats.jsx"), "SeatingArming"),
  },
  more: {
    "stock.settings.engine": { title: "Engine Policy", job: "What each kind of product should have, and where.", card: "engine_policy", role: "engine_policy" },
    "stock.settings.engine.category": { title: "Category", job: "One category's numbers.", card: "engine_policy", role: "engine_policy" },
    "stock.settings.seating": { title: "Seating and Arming", job: "Which shops a product is placed in.", card: "engine_policy", role: "engine_policy" },
    "stock.product": { title: "Product Stock", job: "One product's targets and history.", card: "health", role: "health" },
  },
  // One engine (the census and every policy write) for the list and the category screens above it.
  hosts: [{ for: /^stock\.settings\.engine/, Host: screen(() => import("../hosts/P17-policy-engine.jsx"), "EnginePolicyHost") }],
};
