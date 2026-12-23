// ─── ENGINE: Add Product: the style code gate is done (P20) ───
// Moved out of App.jsx word for word by scripts/diag/newapp/lift.mjs (S145-REDESIGN,
// 23 Dec 2026). The old screens and the new app both run THIS code. The text
// between "@lift" and "@end" is the original; lift.test.js proves nothing changed.


export function makeGateProceed({ setIntake, setForm }) {
  return /*@lift makeGateProceed*/(payload) => {
            setIntake(payload);
            if (payload.suggestedName) setForm((f) => ({ ...f, name: payload.suggestedName }));
          }/*@end makeGateProceed*/;
}
