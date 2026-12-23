// ─── ENGINE: Add Product: Continue after the category (P20) ───
// Moved out of App.jsx word for word by scripts/diag/newapp/lift.mjs (S145-REDESIGN,
// 23 Dec 2026). The old screens and the new app both run THIS code. The text
// between "@lift" and "@end" is the original; lift.test.js proves nothing changed.
import { isCategoryEnforced } from "../components/admin/styleCodeGateLogic";

export function makeCategoryContinue({ setCategoryChosen, form, styleCodeConfig, setIntake }) {
  return /*@lift makeCategoryContinue*/() => {
            setCategoryChosen(true);
            // NOT ENFORCED → straight to the product form, no gate and no
            // style-code fields, exactly as before this feature existed.
            if (!isCategoryEnforced(form.categoryKey, styleCodeConfig.enforced)) {
              setIntake({ styleCode: "", styleCodeNormalised: "", exempt: null,
                          suggestedName: "", suggestedBrand: null, suggestedImageUrl: null, model: null });
            }
          }/*@end makeCategoryContinue*/;
}
