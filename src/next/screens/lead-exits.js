// ─── LEAVING FOR TODAY'S APP WITH A CART (S145-REDESIGN, newapp/lead-exits) ───
// Going to today's app loads another page, and the cart is only in this one: so not while there is something in it,
// nor while an order is on its way.
//   const { held, leave } = useLeave();   held: draw the way out switched off, with CART_FIRST.
//   leave(key, hash): asks again at the moment of the tap, then opens that place in today's app.
import { shopNow, useShop } from "../engine";
import { openOldApp } from "../registry";

export const CART_FIRST = "Place the order or empty the cart first.";
const inHand = (S) => !!S && (S.cart?.length > 0 || S.submitting === true);
/** Asked at the moment of leaving. */
export const mayLeave = () => !inHand(shopNow());
const leave = (key, hash) => { if (mayLeave()) openOldApp(key, hash); };
export const useLeave = () => ({ held: inHand(useShop()), leave });
