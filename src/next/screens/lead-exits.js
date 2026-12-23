// ─── LEAVING FOR TODAY'S APP WITH A CART (S145-REDESIGN, newapp/lead-exits) ───
// Going to today's app loads another page, and the cart is only in this one: so not while there is something in it,
// nor while an order is on its way. The same question as OldAppRow asks (lead-settings.jsx, newapp/lead-settings).
//   const { held, leave } = useLeave();   held: draw the way out switched off, with CART_FIRST. leave: looks again.
import { useShop } from "../engine";
import { openOldApp } from "../registry";

export const CART_FIRST = "Place the order or empty the cart first.";
export function useLeave() {
  const S = useShop(), held = !!S && (S.cart?.length > 0 || S.submitting === true);
  return { held, leave: (key, hash) => { if (!held) openOldApp(key, hash); } };
}
