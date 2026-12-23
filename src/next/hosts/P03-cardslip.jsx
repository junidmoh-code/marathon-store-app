// ─── CARD SLIP: WHICH TILLS ARE MINE, WHILE THE SCREEN IS IN FRONT (P03-cardslip) ──
// The same hook today's Card Slip screen runs (lifted word for word out of
// CardSlipScreen.jsx): the till registry listen, the server's "slipTills" answer
// and the clock read every minute. A host, so that all of it runs only while
// shop.cardslip is the screen in front, as the old screen did while it was open.
import { useEffect } from "react";
import { createHost } from "../engine";
import { useCardSlipEngine } from "../../components/cardrecon/CardSlipScreen.engine.jsx";

const slip = createHost(({ onExit }) => {
  const v = useCardSlipEngine({ onExit });
  // Today's screen asks the server again when its answer is for another trading
  // day (left open past 06:00). That effect sits in the old drawing, after the
  // lifted piece; the lifted recheck is the same call (fetchServerTills, force).
  const { stale, recheck } = v;
  useEffect(() => { if (stale) recheck(); }, [stale, v.uid]);   // eslint-disable-line react-hooks/exhaustive-deps
  return v;
});
export const CardSlipHost = slip.Host, useCardSlip = slip.use;
