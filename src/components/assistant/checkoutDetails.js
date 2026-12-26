// ─── THE CHECKOUT'S OWN DETAILS (Junid, 26 Dec 2026) ─────────────────────────
// "You can't swipe down to close the cart." Closing the Checkout (a swipe, a flick, the X, a tap outside) only HIDES it:
// the items are the cart's, and the name, the phone and the deals tick stay here for when it is opened again. Nothing is
// written anywhere by closing. They are emptied in two cases only, so one customer's details never reach the next one:
//   • the order was placed (`finish`);
//   • the last customer line left the cart, by any way (removed, or the shop changed).
// While the order is being placed it cannot be closed.
import { useEffect, useRef, useState } from "react";

export function useCheckoutDetails({ hasCustomer, submitting }) {
  const [checkoutOpen, setOpen] = useState(false);
  const [customerName, setCustomerName] = useState("");
  const [customerPhone, setCustomerPhone] = useState("");
  // Ticked by default (Junid, 2026-10-20) — staff untick it for a customer who says no. Emptying ticks it again.
  const [marketingOptIn, setMarketingOptIn] = useState(true);
  const empty = () => { setCustomerName(""); setCustomerPhone(""); setMarketingOptIn(true); };
  const had = useRef(false);
  useEffect(() => { if (had.current && !hasCustomer) empty(); had.current = hasCustomer; }, [hasCustomer]);
  return {
    checkoutOpen, customerName, setCustomerName, customerPhone, setCustomerPhone, marketingOptIn, setMarketingOptIn,
    showCheckout: () => setOpen(true),
    hideCheckout: () => { if (!submitting) setOpen(false); },
    finishCheckout: () => { setOpen(false); empty(); },
  };
}
