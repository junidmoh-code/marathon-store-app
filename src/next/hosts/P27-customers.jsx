// ─── CUSTOMERS AND GROUP BROADCAST, THE ENGINES (P27-customers) ─────────────
// Two hosts, each running one old screen's logic, lifted word for word from
// App.jsx (scripts/diag/newapp/lift/P27-customers.json):
//   useCustomersEngine        CustomersView: the all-time log window, /customers, /broadcasts,
//                             returns_log, the tab, the period, the drilled-in customer
//   useBroadcastGroupsEngine  BroadcastGroupsView: getBroadcastGroups on mount, /broadcastHistory,
//                             caption, media, sendBroadcast
// Each is mounted only while one of its screens is open in the tab in front, so
// these are read then and not otherwise, as today. you.customers and
// you.customers.detail share one CustomersView engine, as the old list and its
// drill-in sheet did.
//
// "Has it answered?" The old hooks keep no loading or error state for us: each
// starts from an empty value and replaces it once its read answers (an empty
// node answers too, with a new empty value). So a value that is still the very
// one the engine started with has not answered yet, and the screens say so
// instead of drawing an empty list. Nothing more is read for this.
import { useEffect, useRef } from "react";
import { createHost } from "../engine";
import { useCustomersEngine } from "../../engine/customers";
import { useBroadcastGroupsEngine } from "../../engine/broadcastGroups";

/** Buttons that send or write. Off, with "Not tested yet" beside them, until their same-writes job
 *  (scripts/diag/newapp/writes/P27-customers.mjs) AND a review have passed (Junid, 22:55).
 *  The one exception is the local test build, whose database, storage and server functions are all fakes
 *  (scripts/diag/signal-studio: it alone sets window.__qa): there they are on, so that the same-writes job
 *  can prove them. On the preview and in the real app there is no window.__qa, so they stay off. */
// Read once, when this file loads: setting window.__qa afterwards (a console) changes nothing.
const FAKES = typeof window !== "undefined" && typeof window.__qa?.set === "function";
export const LIVE = {
  optIn: FAKES,        // customers/{key} optedIn (setCustomerOptIn)
  customerSend: FAKES, // sendWhatsApp per opted-in customer, then /broadcasts (the old Broadcast tab)
  groupMedia: FAKES,   // uploadBroadcastMedia: Storage
  groupSend: FAKES,    // sendBroadcast, then /broadcastHistory
};

/** Which of `names` still hold the value the engine started with. */
function useAnswered(v, names) {
  const first = useRef(null);
  if (first.current === null) first.current = Object.fromEntries(names.map((n) => [n, v[n]]));
  const out = {};
  for (const n of names) out[n] = v[n] !== first.current[n];
  return out;
}

const customers = createHost(({ onExit }) => {
  const v = useCustomersEngine({ onExit });
  const answered = useAnswered(v, ["insightsLog", "customersDb", "broadcasts", "returnsLog"]);
  return { ...v, answered };
});

const groups = createHost(({ app, onExit, onHeld }) => {
  const v = useBroadcastGroupsEngine({ authUser: app.authUser, onExit });
  const answered = useAnswered(v, ["history"]);
  // Only a send or an upload on its way keeps the engine (and its /broadcastHistory listener) alive
  // after the screen is left or another tab comes in front: its answer and its history record must not be
  // lost. A typed caption is not held: holding it would keep the listener open after leaving, which the
  // old screen never did.
  const held = !!(v.sending || v.anyMediaPending);
  useEffect(() => { onHeld(held); }, [held, onHeld]);
  return { ...v, answered };
});

export const CustomersHost = customers.Host, useCustomers = customers.use;
export const BroadcastHost = groups.Host, useBroadcast = groups.use;
