// ─── ENGINE: Customers: one customer's orders and returns (CustomerDrillModal) ───
// Moved out of App.jsx word for word by scripts/diag/newapp/lift.mjs (S145-REDESIGN,
// 23 Dec 2026). The old screens and the new app both run THIS code. The text
// between "@lift" and "@end" is the original; lift.test.js proves nothing changed.


export function useCustomerDrillEngine({ drill, detail, onClose, fmt }) {/*@lift useCustomerDrillEngine*/
  const orders = detail?.orders || [];
  const rets = detail?.rets || [];/*@end useCustomerDrillEngine*/
  return {
    orders, rets,
  };
}
