// ─── P13-cleanup hosts: the lifted engines, run only while their screen is open in the tab in front ──
// Today each of these screens lives only while it is open; its listeners (the locations registry, the identity
// stores, Hub Clean-up's hardware barcode listener) stop when it is left. A host gives the same: it is mounted
// while the screen is in the stack of the tab in front, and goes when the person goes to another tab.
// It stays only while a write is on its way (onHeld), so a save is never cut off.
import React, { useEffect, useState } from "react";
import { createHost } from "../engine";
import { useDuplicatesReviewEngine } from "../../components/stock/DuplicatesReview.engine.jsx";
import { useDuplicatesTabEngine } from "../../components/stock/DuplicatesTab.engine.jsx";
import { useHubCleanupEngine } from "../../components/stock/HubCleanup.engine.jsx";
import { useLocations } from "../../components/stock/useStock";
import { rememberHub, rememberedHub } from "../../components/stock/hubCountStore";
import { countsAllCategories } from "../../components/stock/hubCountCore";
import { mayWrite } from "../screens/P13-cleanup-hub.jsx";

const review = createHost(({ app, onHeld }) => {
  const v = useDuplicatesReviewEngine({ products: app.products || [] });
  const busy = Object.values(v.busy || {}).some(Boolean); useEffect(() => { onHeld(busy); }, [busy, onHeld]);
  return v;
});
export const ReviewHost = review.Host, useReview = review.use;

// Today StockView reads the locations registry and passes it to DuplicatesTab: the same here.
const records = createHost(({ app }) => {
  const registry = useLocations();
  return { ...useDuplicatesTabEngine({ products: app.products || [], registry }), registry };
});
export const RecordsHost = records.Host, useRecords = records.use;

// Today: <DuplicatesHome products={products} actorRole={stockRole} viewer={{ email: authUser?.email, stockRole: permRecord?.stockRole || null }} onExit=…/>
// The engine opens a count session as soon as it starts on a remembered hub that counts everything (its tab starts
// on Count). That is a write (countSession, P13-cleanup-hub.jsx): while it is switched off, the remembered hub is
// forgotten before the engine's first render, so it starts on the hub list and nothing is opened. Only this
// device's own "last hub" note (sessionStorage) changes; no data is written. Choosing a hub (the engine's setHub)
// writes that same device note and nothing else.
// The engine installs the hardware barcode listener the moment it starts, and a scan can write (handleCode: an
// unknown code on the Count tab writes recordUnresolvedScan). While the "scanner" job has not passed, the engine is
// given a listener that listens to nothing (S145L's lift: the scanner functions are its second argument), so a
// hardware scan reaches nothing. Once "scanner" AND "link" have passed (a scan's own write, recordUnresolvedScan, is
// a link write, as the camera's onScan already checks), nothing is given and the engine keeps today's scanner.
const NO_SCANNER = Object.freeze({ installBarcodeListener: () => () => {}, subscribeBarcode: () => () => {} });
export const scannerFor = () => (mayWrite("scanner") && mayWrite("link") ? undefined : NO_SCANNER);
const cleanup = createHost(({ app, onExit, onHeld }) => {
  useState(() => { if (!mayWrite("countSession") && countsAllCategories(rememberedHub())) rememberHub(""); return null; });
  const v = useHubCleanupEngine({
    products: app.products || [], actorRole: app.stockRole,
    viewer: { email: app.authUser?.email, stockRole: app.permRecord?.stockRole || null }, onExit,
  }, scannerFor());
  useEffect(() => { onHeld(!!v.busy); }, [v.busy, onHeld]);
  return v;
});
// The screen opens for everyone who may open it today; every write on it stays behind its own key.
export const CleanupHost = cleanup.Host;
export const useCleanup = cleanup.use;
