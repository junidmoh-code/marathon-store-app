import { useEffect, useMemo, useState } from "react";
import { ref, onValue } from "firebase/database";
import { database } from "../../firebase";
import { stockSizeKey } from "../../utils/sizeKey";
import { reservedByHubFromCells } from "./reservedSizes";

// Live reservations for the sizes of the product(s) whose size sheet is open
// ONLY: two exact size-cell listeners per size (online_reservations/{pid}/{sk},
// customer_order_holds/{pid}/{sk}) — never a product or hub subtree. An error
// (customer_order_holds has no client read rule yet; permission denied) reads as
// "no holds", same as the submit guard. `entries`: [{ pid, sizes: [size, ...] }].
// Returns { [hub]: { [promisedKey]: { held, readyHeld, holders } } } (stable
// identity until a listener delivers something that changes the answer).
const EMPTY = {};
export function useReservedSizes(entries) {
  const spec = (entries || []).filter((e) => e && e.pid && e.sizes?.length)
    .map((e) => `${e.pid}|${[...new Set(e.sizes.map((s) => stockSizeKey(String(s))))].join(",")}`).join(";");
  const [cells, setCells] = useState(EMPTY);
  useEffect(() => {
    setCells(EMPTY);
    if (!spec) return undefined;
    const unsubs = [];
    for (const part of spec.split(";")) {
      const [pid, sks] = part.split("|");
      for (const sk of sks.split(",")) {
        for (const [node, field] of [["online_reservations", "web"], ["customer_order_holds", "store"]]) {
          const set = (val) => setCells((cur) => {
            const key = `${pid}/${sk}`;
            const prev = cur[key]?.[field] ?? null;
            if (JSON.stringify(prev) === JSON.stringify(val ?? null)) return cur;
            return { ...cur, [key]: { ...(cur[key] || {}), [field]: val ?? null } };
          });
          try {
            unsubs.push(onValue(ref(database, `${node}/${pid}/${sk}`), (snap) => set(snap.val()), () => set(null)));
          } catch { /* treat as no holds */ }
        }
      }
    }
    return () => unsubs.forEach((u) => { try { u(); } catch { /* noop */ } });
  }, [spec]);
  return useMemo(() => reservedByHubFromCells(cells), [cells]);
}
