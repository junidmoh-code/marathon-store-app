// ─── ENGINE of StyleCodeBypass.jsx ───
// Moved out of StyleCodeBypass.jsx word for word by scripts/diag/newapp/lift.mjs (S145-REDESIGN).
// Made by the lifter: do not edit. The old screen and the new app both run THIS code. The text
// between "@lift" and "@end" is the original; src/engine/lift.test.js proves nothing changed.
// useStyleCodeBypassEngine: adding a shoe without a style code: name, duplicate search, reason
import { useEffect, useMemo, useState } from "react";
import { EXEMPT_REASON_KEYS } from "../../config/styleCode";
import { bypassReadiness, BYPASS_READY } from "./styleCodeGateLogic";
import { searchProducts } from "../../utils/productSearch";


export function useStyleCodeBypassEngine({ products, onCancel, onConfirm }) {/*@lift useStyleCodeBypassEngine*/
  const [name, setName] = useState("");
  const [searchedName, setSearchedName] = useState("");
  const [duplicatesShown, setDuplicatesShown] = useState(false);
  const [reason, setReason] = useState(null);

  const trimmed = name.trim();

  // Typing on after a search invalidates it — the results no longer describe
  // the product being created.
  useEffect(() => {
    if (trimmed !== searchedName) setDuplicatesShown(false);
  }, [trimmed, searchedName]);

  const matches = useMemo(() => {
    if (!searchedName) return [];
    try {
      return (searchProducts(products || [], searchedName) || []).slice(0, 8);
    } catch {
      return [];
    }
  }, [products, searchedName]);

  const readiness = bypassReadiness({
    name, duplicatesShown, searchedName, reason, validReasons: EXEMPT_REASON_KEYS,
  });
  const ready = readiness === BYPASS_READY;

  function runSearch() {
    if (trimmed.length < 3) return;
    setSearchedName(trimmed);
    setDuplicatesShown(true);
  }/*@end useStyleCodeBypassEngine*/
  return {
    name, setName, searchedName, setSearchedName, duplicatesShown, setDuplicatesShown, reason, setReason, trimmed, matches, readiness, ready, runSearch,
  };
}
