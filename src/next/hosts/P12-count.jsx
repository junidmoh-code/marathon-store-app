// P12-count hosts: each runs the lifted engine of one old count screen while its new screen is open in the tab in front,
// so it reads exactly what the old screen reads, once.
import { useEffect } from "react";
import { createHost } from "../engine";
import { useLocations } from "../../components/stock/useStock";
import { useHubCountEngine } from "../../components/stock/HubSneakerCount.engine.jsx";
import { useCountSessionEngine } from "../../components/stock/CountSession.engine.jsx";
import { useCountedReviewEngine } from "../../components/stock/CountedStockReview.engine.jsx";
import { mayWrite } from "../packages/P12-count.js";

const NO_PRODUCTS = [];

// Today App.jsx gives the hub count actorRole={stockRole} (widened for the owner) and
// viewer={{ email, stockRole: permRecord?.stockRole || null }}: the STORED role decides Confirm / Record / Adjust.
const hubCount = createHost(({ app, onExit, onHeld }) => {
  const v = useHubCountEngine({
    // Opening a hub writes (a count session). Until "hubSession" may write: no catalogue, so the engine never opens one.
    products: mayWrite("hubSession") ? app.products || NO_PRODUCTS : NO_PRODUCTS, actorRole: app.stockRole,
    viewer: { email: app.authUser?.email, stockRole: app.permRecord?.stockRole || null }, onExit,
  });
  // A typed count lives only here (the old screen blocks the app update for it too); a write on its way must answer.
  const held = v.hasTyped || !!v.busyCell || !!v.busyVariance;
  useEffect(() => { onHeld(held); }, [held, onHeld]);
  return v;
});
export const HubCountHost = hubCount.Host, useHubCount = hubCount.use;

// Today StockView gives Count and Counted { products, registry: useLocations(), actorRole: isSuperAdmin ? "admin" : stockRole }:
// that is app.stockRole.
const session = createHost(({ app, onHeld }) => {
  const registry = useLocations();
  const v = useCountSessionEngine({ products: app.products || NO_PRODUCTS, registry, actorRole: app.stockRole });
  const held = v.hasUncommitted || v.busy;
  useEffect(() => { onHeld(held); }, [held, onHeld]);
  return { ...v, registry };
});
export const CountSessionHost = session.Host, useCountSession = session.use;

const review = createHost(({ app, onHeld }) => {
  const registry = useLocations();
  const v = useCountedReviewEngine({ products: app.products || NO_PRODUCTS, registry, actorRole: app.stockRole });
  const held = !!v.busyKey || !!v.editKey || !!v.undo;
  useEffect(() => { onHeld(held); }, [held, onHeld]);
  return { ...v, registry };
});
export const CountedReviewHost = review.Host, useCountedReview = review.use;
