// ─── ENGINE: Add Product: this shoe exists already, open its page to add stock ───
// Moved out of App.jsx word for word by scripts/diag/newapp/lift.mjs (S145-REDESIGN,
// 23 Dec 2026). The old screens and the new app both run THIS code. The text
// between "@lift" and "@end" is the original; lift.test.js proves nothing changed.


export function makeAddStockInstead({ setShowAdd, setIntake, setCategoryChosen }) {
  return /*@lift makeAddStockInstead*/(productId) => {
            setShowAdd(false); setIntake(null); setCategoryChosen(false);
            if (productId) window.location.hash = "product/" + productId;
          }/*@end makeAddStockInstead*/;
}
