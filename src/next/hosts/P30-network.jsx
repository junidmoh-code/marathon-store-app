// ─── P30-network: THE OWNER'S NETWORK, SHIPPING, OFFLINE COPIES, WEBSITE ORDERS AND TV SCREENS ──
// Each host runs the very hook today's card runs (lifted word for word out of the old
// card by scripts/diag/newapp/lift.mjs), so the reads, listeners and writes are today's
// code. A host is mounted only while its screen is in front, as the old card was only
// mounted while it was open. Each card's own owner check is inside its hook and is kept:
// for someone else the hook stops early, reads nothing, and the screen says so.
import React, { useEffect, useRef } from "react";
import { createHost } from "../engine";
import { useOnlineOrdersSettingsEngine } from "../../components/admin/OnlineOrdersSettingsCard.engine.jsx";
import { useNetworkSettingsEngine } from "../../components/admin/NetworkSettingsCard.engine.jsx";
import { useShippingEngine } from "../../components/admin/ShippingCard.engine.jsx";
import { useMirrorFleetEngine } from "../../components/admin/MirrorFleetCard.engine.jsx";
import { useTvAdEngine } from "../../components/TvAdSettingsCard.engine.jsx";
import { useTvBackgroundsChoiceEngine, useDivisionBackgroundsEngine } from "../../components/TvBackgroundsSection.engine.jsx";
import { useTvPromoEngine } from "../../components/TvPromoSection.engine.jsx";
import { mayWrite } from "../screens/P30-network-bits.jsx";

const ready = (v) => v?.engineReady === true;
/** Keep the host alive (whatever tab is in front) while `held` is true: a save or an upload on its way. */
function useHeld(onHeld, held) { useEffect(() => { onHeld?.(!!held); }, [held, onHeld]); }

// orders.online: the switch, needs attention, escalations, open orders (props as App.jsx gives them).
const online = createHost(({ app, onExit, onHeld }) => {
  const v = useOnlineOrdersSettingsEngine({ authUser: app?.authUser, onExit });
  useHeld(onHeld, ready(v) && v.busy != null);
  return v;
});
export const OnlineOrdersHost = online.Host, useOnlineOrders = online.use;

// you.network: the registry card.
const network = createHost(({ app, onExit, onHeld }) => {
  const v = useNetworkSettingsEngine({ authUser: app?.authUser, products: app?.products, onExit });
  useHeld(onHeld, ready(v) && v.busy);
  return v;
});
export const NetworkHost = network.Host, useNetworkSettings = network.use;

// you.shipping: the numbers, their save, and the order test. Numbers changed and not saved
// are kept while the person looks at another tab, as are a save or a quote on their way.
const shipping = createHost(({ app, onExit, onHeld }) => {
  const v = useShippingEngine({ authUser: app?.authUser, products: app?.products, onExit });
  const first = useRef(null);
  const cfg = ready(v) ? v.cfg : null;
  if (cfg && first.current === null) first.current = cfg;
  const edited = !!cfg && cfg !== first.current && v.saveState !== "saved";
  useHeld(onHeld, ready(v) && (edited || v.saveState === "saving" || v.quote?.state === "waiting"));
  return v;
});
export const ShippingHost = shipping.Host, useShipping = shipping.use;

// you.mirror: the fleet, the switch, per-device off and quarantine.
const mirror = createHost(({ app, onExit, onHeld }) => {
  const v = useMirrorFleetEngine({ authUser: app?.authUser, onExit });
  useHeld(onHeld, ready(v) && (v.flipping || v.offBusy != null || v.flagBusy != null));
  return v;
});
export const MirrorHost = mirror.Host, useMirrorFleet = mirror.use;

// you.screens: the TV ad, the backgrounds of the TV chosen, and the promo banner. Today these
// are three parts of one card; here one host runs the three hooks. The backgrounds hook is
// keyed by the TV chosen, as today (a switch starts its list afresh).
const tvAd = createHost(({ onExit }) => useTvAdEngine({ onExit }));
const choice = createHost(({ v }) => v);
const division = createHost(({ division: d, onBusy }) => useDivisionBackgroundsEngine({ division: d, onBusy }));
const promo = createHost(() => useTvPromoEngine());
function TvHeld({ onHeld }) {
  const a = tvAd.use(), p = promo.use(), c = choice.use();
  useHeld(onHeld, !!(a?.uploading || a?.removing || (ready(p) && p.uploading) || c?.busy));
  return null;
}
export function ScreensHost({ onExit, onHeld }) {
  const c = useTvBackgroundsChoiceEngine();
  return (
    <>
      <tvAd.Host onExit={onExit} />
      <choice.Host v={c} />
      {/* Opening today's backgrounds makes the missing thumbnails and saves them (TvBackgroundsSection.engine.jsx, the
          backfillThumbs effect): a write with no tap. So nothing of it mounts until its job "tv-backgrounds" may write. */}
      {mayWrite("tv-backgrounds") && <division.Host key={c.division} division={c.division} onBusy={c.setBusy} />}
      <promo.Host />
      <TvHeld onHeld={onHeld} />
    </>
  );
}
export const useTvAd = tvAd.use, useTvChoice = choice.use, useTvBackgrounds = division.use, useTvPromo = promo.use;
