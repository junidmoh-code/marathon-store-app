// ─── ENGINE of DisplayRecordsTab.jsx ───
// Moved out of DisplayRecordsTab.jsx word for word by scripts/diag/newapp/lift.mjs (S145-REDESIGN).
// Made by the lifter: do not edit. The old screen and the new app both run THIS code. The text
// between "@lift" and "@end" is the original; src/engine/lift.test.js proves nothing changed.
// useDisplayRecordsEngine: display records the shop floor contradicts
import { useMemo, useState } from "react";
import { classifyDisplayRecords, retirePlan, retireKey, ACTIONABLE_CLASSES, findUnregisteredDisplays, registerKey } from "./displayRecordCleanup";
import { removeDisplayFact, recordDisplayFact } from "./displayRegistrationStore";
import { useDisplaySlots, useDisplayRegister } from "./useStock";
import { cleanupHubs } from "./hubCleanupCore";
import { useNetwork } from "../../utils/useNetwork";
import { wallAllows, locationOf } from "../../utils/networkRegistry";


export function useDisplayRecordsEngine({ products = [], isAdmin = false, mode = "records" }) {/*@lift useDisplayRecordsEngine*/
  const { registry: network } = useNetwork();
  const HUBS = useMemo(() => cleanupHubs(network), [network]);
  const [hubPick, setHub] = useState(null);
  const hub = hubPick && HUBS.includes(hubPick) ? hubPick : (HUBS[0] || "hub1");
  const [open, setOpen] = useState(() => new Set(["replaced", "sold", "gone"]));
  const [confirm, setConfirm] = useState(null);     // retireKey awaiting a second tap
  const [bulk, setBulk] = useState(false);          // the bulk confirm is showing
  const [busy, setBusy] = useState(null);           // retireKey | "bulk"
  const [done, setDone] = useState(() => new Set()); // retired this session
  const [note, setNote] = useState(null);           // { tone, text }

  const slots = useDisplaySlots(true);
  const register = useDisplayRegister(hub, true);
  // The unregistered lane judges every floor at once, so it needs the OTHER
  // hub's register too — a slot booked at hub2 must not read as unregistered
  // just because this screen is looking at hub1.
  // "The other hub" is another hub IN THE SAME SECTION — a display is
  // never booked across the section wall.
  const otherHub = HUBS.find((h) => h !== hub && wallAllows(network, hub, h)) || null;
  const otherRegister = useDisplayRegister(otherHub, mode === "unregistered");

  // EVERY product, deliberately NOT filtered to footwear. An earlier cut passed
  // a footwear-only map, and this map is what tells "the record is gone" from
  // "the record is here" — so a shoe whose category was edited away from
  // footwear (a data correction, a mis-tag) vanished from it and was offered
  // for retirement as "no longer exists", while its display could be standing
  // on a wall (senior-architect review). Existence is existence; the register
  // only ever holds footwear anyway, because Display Registration is the only
  // thing that writes it and that screen is footwear-only.
  const productsById = useMemo(() => {
    const m = new Map();
    for (const p of products || []) if (p && p.id) m.set(p.id, p);
    return m;
  }, [products]);

  // A HALF-LOADED CATALOGUE MUST NOT MAKE ROWS ACTIONABLE. With no products in
  // hand every pid looks deleted, and a bulk retire would wipe the register.
  const catalogueComplete = (products || []).length > 0;
  const registerLoaded = register != null;
  const slotsLoaded = slots != null;

  const { byClass, counts, actionableCount } = useMemo(
    () => classifyDisplayRecords({ register, slots, hub, productsById, catalogueComplete }),
    [register, slots, hub, productsById, catalogueComplete]
  );

  // ── THE UNREGISTERED LANE ─────────────────────────────────────────────────
  const unregistered = useMemo(() => {
    if (mode !== "unregistered") return [];
    // The floors on THIS hub's side of the section wall, judged against the
    // registers of THIS side's hubs. Pine and Concrete's slots are Hub 3's, and
    // are listed on the Hub 3 tab — not as "keeps no display register" under
    // Hub 1 (Junid, 7 Nov 2026: Hub 3 keeps a register like the others).
    // A slot under a store the registry does not know (retired, misspelt) is
    // kept: it was listed before and must not vanish from every tab.
    const sideSlots = Object.fromEntries(Object.entries(slots || {})
      .filter(([store]) => wallAllows(network, hub, store) || !locationOf(network, store)));
    return findUnregisteredDisplays({
      slots: sideSlots,
      registerByHub: { [hub]: register, ...(otherHub ? { [otherHub]: otherRegister } : {}) },
      hubs: [hub, otherHub].filter(Boolean),
      productsById,
    });
  }, [mode, slots, register, otherRegister, hub, otherHub, productsById, network]);
  const unregPending = unregistered.filter((r) => !done.has(registerKey(r)));

  const registerOne = async (row) => {
    const k = registerKey(row);
    setBusy(k); setNote(null);
    try {
      // FACT ONLY — recordDisplayFact writes no movement for a pair that was
      // already booked when it was received. The unit does not move; the
      // register simply learns what the shop floor already shows.
      const res = await recordDisplayFact({
        hub: row.bookedHub,
        product: { id: row.productId, name: row.productName },
        size: row.size, store: row.store, slots,
      });
      if (!res || res.ok !== true) {
        setNote({ tone: "err", text: `Could not register ${row.productName}: ${res?.message || "write failed"}` });
        setBusy(null); return false;
      }
      setDone((d) => new Set(d).add(k));
      setBusy(null); setConfirm(null);
      if (res.warning) setNote({ tone: "err", text: res.warning });
      return true;
    } catch (err) {
      setNote({ tone: "err", text: `Could not register ${row.productName}: ${String(err?.message || err)}` });
      setBusy(null); return false;
    }
  };

  const pending = (cls) => (byClass[cls] || []).filter((r) => !done.has(retireKey(hub, r)));
  const allActionable = useMemo(
    () => [...ACTIONABLE_CLASSES].flatMap((c) => pending(c)),
    [byClass, done, hub]
  );

  const retire = async (row) => {
    const k = retireKey(hub, row);
    setBusy(k); setNote(null);
    const plan = retirePlan(row, hub);
    // A plan that would move nothing is not a write. Belt and braces with the
    // `actionable` gate on the button itself.
    if (!(plan.times > 0)) { setBusy(null); setConfirm(null); return false; }
    try {
      // ONE GUARDED TRANSACTION, not one call per unit. An over-registered row
      // retires only its surplus, and `expectQty` makes that safe against a
      // stale view: if someone else has already changed the row, this aborts
      // rather than taking a legitimate record down with the surplus.
      const res = await removeDisplayFact({
        hub: plan.hub, product: plan.product, sizeKey: plan.sizeKey,
        slotStores: plan.slotStores, units: plan.times, expectQty: plan.expectQty,
      });
      if (res && res.ok === true && res.superseded) {
        // NOT done — the row stays, and the subscription will re-classify it.
        setNote({ tone: "err", text: res.message || `${row.productName} changed while it was open — look again.` });
        setBusy(null); setConfirm(null); return false;
      }
      if (!res || res.ok !== true) {
        setNote({ tone: "err", text: `Could not retire ${row.productName}: ${res?.message || "write failed"}` });
        setBusy(null); return false;
      }
      setDone((d) => new Set(d).add(k));
      setBusy(null); setConfirm(null);
      return true;
    } catch (err) {
      setNote({ tone: "err", text: `Could not retire ${row.productName}: ${String(err?.message || err)}` });
      setBusy(null); return false;
    }
  };

  const retireAll = async () => {
    setBusy("bulk"); setBulk(false); setNote(null);
    let ok = 0, failed = 0;
    for (const row of allActionable) {
      // eslint-disable-next-line no-await-in-loop
      const good = await retire(row);
      if (good) ok++; else { failed++; break; }   // stop on the first failure — do not hammer a broken write, and do not
                                                  // walk on past a row somebody else is editing
    }
    setBusy(null);
    setNote(failed
      ? { tone: "err", text: `Retired ${ok}, then stopped at a failure. Nothing else was touched — try again when it is fixed.` }
      : { tone: "ok", text: `Retired ${ok} display record${ok === 1 ? "" : "s"}. No stock moved.` });
  };

  const toggle = (c) => setOpen((s) => { const n = new Set(s); n.has(c) ? n.delete(c) : n.add(c); return n; });/*@end useDisplayRecordsEngine*/
  return {
    network, HUBS, hubPick, setHub, hub, open, setOpen, confirm, setConfirm, bulk, setBulk, busy, setBusy, done, setDone, note, setNote, slots, register,
    otherHub, otherRegister, productsById, catalogueComplete, registerLoaded, slotsLoaded, byClass, counts, actionableCount, unregistered, unregPending,
    registerOne, pending, allActionable, retire, retireAll, toggle,
  };
}
