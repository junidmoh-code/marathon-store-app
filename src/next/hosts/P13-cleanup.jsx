// ─── P13-cleanup hosts: the lifted engines, run only while their screen is open in the tab in front ──
// Today each of these screens lives only while it is open; its listeners (the locations registry, the identity
// stores, Hub Clean-up's hardware barcode listener) stop when it is left. A host gives the same: it is mounted
// while the screen is in the stack of the tab in front, and goes when the person goes to another tab.
// It stays only while a write is on its way (onHeld), so a save is never cut off.
import { useEffect } from "react";
import { createHost } from "../engine";
import { useDuplicatesReviewEngine } from "../../components/stock/DuplicatesReview.engine.jsx";
import { useDuplicatesTabEngine } from "../../components/stock/DuplicatesTab.engine.jsx";
import { useHubCleanupEngine } from "../../components/stock/HubCleanup.engine.jsx";
import { useLocations } from "../../components/stock/useStock";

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
const cleanup = createHost(({ app, onExit, onHeld }) => {
  const v = useHubCleanupEngine({
    products: app.products || [], actorRole: app.stockRole,
    viewer: { email: app.authUser?.email, stockRole: app.permRecord?.stockRole || null }, onExit,
  });
  useEffect(() => { onHeld(!!v.busy); }, [v.busy, onHeld]);
  return v;
});
export const CleanupHost = cleanup.Host, useCleanup = cleanup.use;
