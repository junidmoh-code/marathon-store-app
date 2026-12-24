// The reads of the open-request mirror (S68) — per shop / division, never the
// whole node. displayOpenIndex (functions/displayOnArrival) is the only writer.
import { useEffect, useState } from "react";
import { ref, get, onValue } from "firebase/database";
import { database } from "../../firebase";
import { OPEN_REQUEST_MIRROR_ROOT } from "./displayRequestCore";
import { requestClashKeys } from "./displayRowCore";
import { listLocations } from "../../utils/networkRegistry";

/** The keys of one shop's wall: its own and its division's. */
export function useOpenDisplayIndex(store, network) {
  return useOpenDisplayKeys(requestClashKeys({ store }, network));
}

/** Explicit keys — a division screen reads the division's key and both its shops'. */
export function useOpenDisplayKeysFor(list) {
  return useOpenDisplayKeys(list);
}

/** Every wall's keys — the warehouse, whose feed is one hub's orders only. */
export function useAllOpenDisplayIndex(network) {
  return useOpenDisplayKeys([...new Set(listLocations(network, { type: "store" })
    .flatMap((l) => requestClashKeys({ store: l.id }, network)))]);
}

/** Live { [key]: { [productId]: { [orderId]: entry } } }. A refused or failed
 *  read leaves that key empty, and the screen's own /orders feed still guards. */
function useOpenDisplayKeys(list) {
  const keys = list.join(",");
  const [index, setIndex] = useState({});
  useEffect(() => {
    setIndex({});
    const offs = keys.split(",").filter(Boolean).map((k) =>
      onValue(ref(database, `${OPEN_REQUEST_MIRROR_ROOT}/${k}`),
        (s) => setIndex((i) => ({ ...i, [k]: s.val() || {} })),
        (err) => console.warn(`Open display requests for ${k} not read:`, err?.message || err)));
    return () => offs.forEach((off) => typeof off === "function" && off());
  }, [keys]);
  return index;
}

/** The same shape, read NOW for one product — the check at the tap. THROWS if
 *  any key cannot be read: half an answer must not read as "nothing open". */
export async function readOpenIndexNow({ store = null, division = null }, productId, network) {
  const out = {};
  await Promise.all(requestClashKeys({ store, division }, network).map(async (k) => {
    const ids = (await get(ref(database, `${OPEN_REQUEST_MIRROR_ROOT}/${k}/${productId}`))).val();
    if (ids) out[k] = { [productId]: ids };
  }));
  return out;
}

/** The same read for a path that must not stall or fail on it (a customer's
 *  checkout, offline): after `ms`, or on an error, answers "nothing more". */
export function readOpenIndexSoon(target, productId, network, ms = 2500) {
  let timer;
  return Promise.race([
    readOpenIndexNow(target, productId, network),
    new Promise((resolve) => { timer = setTimeout(() => resolve({}), ms); }),
  ]).catch((err) => {
    console.warn("Open display requests not read:", err?.message || err);
    return {};
  }).finally(() => clearTimeout(timer));
}
