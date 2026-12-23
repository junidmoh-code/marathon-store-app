// ─── WHEN DOES THE ORDER ENGINE START? (S145-REDESIGN) ───────────────────────
// Opening today's Order screen also repairs display slots (a write) and reads stock and customers. So it starts
// when a person opens Order, or a screen that works with it, and not when Display Checks, Card Slip or the re-tag
// list is opened from a link or the search. Once started it stays while the Shop area is in front, or while a cart
// or an order on its way holds it.
import { useRef } from "react";

const ALONE = /^shop\.(checks|cardslip|retag)(\.|$)/;
export const orderStarts = ({ inShop, top, held, was }) => (inShop && !!top && !ALONE.test(top)) || ((inShop || held) && was);
export function useOrderStart(inShop, top, held) {
  const was = useRef(false);
  was.current = orderStarts({ inShop, top, held, was: was.current });
  return was.current || held;
}
