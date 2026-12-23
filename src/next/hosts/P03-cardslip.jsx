// ─── CARD SLIP: WHICH TILLS ARE MINE, WHILE THE SCREEN IS IN FRONT (P03-cardslip) ──
// The same hook today's Card Slip screen runs (lifted word for word out of
// CardSlipScreen.jsx): the till registry listen, the server's "slipTills" answer,
// the clock read every minute, and asking the server again when its answer is
// for another trading day (that effect is lifted too, so it runs once, here).
// A host, so that all of it runs only while shop.cardslip is the screen in
// front, as the old screen did while it was open.
import { createHost } from "../engine";
import { useCardSlipEngine } from "../../components/cardrecon/CardSlipScreen.engine.jsx";

const slip = createHost(({ onExit }) => useCardSlipEngine({ onExit }));
export const CardSlipHost = slip.Host, useCardSlip = slip.use;
