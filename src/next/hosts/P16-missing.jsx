// ─── P16-missing: what Missing Products runs while it is open (S145-REDESIGN) ─
// Today MissingProductsScreen draws, in one pass: one <Engine> per division (the two guarded solve hooks,
// useProductSolve and useSneakerRequest, reached only through their `api`), then <Body>. This host does the
// same, in the same order, with the same props (MissingProductsScreen.jsx lines 303-312 before the lift; the
// pieces themselves are copied word for word into P16-missing-engine.jsx, MissingProductsScreen.jsx untouched). So the same reads start and
// stop with the job, the solve claim is taken and given back inside the same act.current.solve, and every
// write goes through the very same functions.
import { useCallback, useEffect, useRef } from "react";
import { createHost } from "../engine";
import { showToast } from "../kit";
import { NOT_TESTED, mayWrite, undoJob } from "../packages/P16-missing.js";
import { useNav } from "../nav";
import { SCREENS } from "../registry";
import { useLeave } from "../screens/lead-exits";
import { enginePolicyVisibleForViewer } from "../../config/enginePolicy";
import { Engine, useMissingProductsBody, useMissingProductsReads } from "./P16-missing-engine.jsx";

const body = createHost(({ props, onHeld }) => {
  const v = useMissingProductsBody(props);
  // A Solve, Hide, mark or Undo still on its way is a job in hand: kept while another tab is in front.
  useEffect(() => { onHeld(v.writing); }, [v.writing, onHeld]);
  // TODAY'S TOAST, shown by the app's toast: the engine keeps its own clock (TOAST_MS) and clears it, so it is shown
  // with no timer of its own (0) and taken away when the engine says so. Its Undo is the old drawing's button
  // (MissingProductsScreen.jsx lines 1210-1214 before the lift): one Undo at a time.
  const latest = useRef(v); latest.current = v;
  const t = v.toast;
  useEffect(() => {
    if (!t) { showToast(null); return; }
    // Which Undo this is: a card's by its done label; the Unmark of Not Listed has no card. Unknown: every card Undo must be on.
    const label = t.key ? latest.current.done[t.key]?.label : null;
    const allowed = () => (t.key && label == null ? ["undoSolve", "undoDivision", "undoHide"].every(mayWrite) : mayWrite(undoJob(label)));
    const undoOn = !!t.undo && allowed();
    showToast({
      text: `${t.text}${t.undo && !undoOn ? ` (Undo: ${NOT_TESTED})` : ""}`, bad: !t.ok, icon: t.ok ? "check" : "warning",
      action: undoOn ? { text: "Undo", onClick: () => { if (!allowed()) return; const L = latest.current; if (t.key && L.done[t.key]?.busy) return; L.runUndo(t.key, t.undo); } } : undefined,
    }, 0);
  }, [t]);
  useEffect(() => () => { if (latest.current.toast) showToast(null); }, []);
  // What the drawing needs besides the hook's own names: the props it was given.
  return { ...v, products: props.products, network: props.network, divisions: props.divisions, hiddenMap: props.hiddenMap };
});
export const useMissing = body.use;

export function MissingHost({ app, onExit, onHeld }) {
  const nav = useNav(), { leave } = useLeave();
  // Today's App.jsx: onOpenEnginePolicy is given only to the people who may open Engine Policy.
  const policyOk = enginePolicyVisibleForViewer({ email: app?.authUser?.email, permFlags: app?.permRecord?.permFlags });
  const openPolicy = useCallback(() => {
    if (SCREENS["stock.settings.engine"] && app?.access?.canOpen?.("stock.settings.engine")) nav.push("stock.settings.engine");
    else leave("stock.settings.engine");   // through lead-exits: never while a cart is held
  }, [nav, app?.access, leave]);
  const onOpenEnginePolicy = policyOk ? openPolicy : null;
  const rawProducts = app?.products || [];
  const R = useMissingProductsReads({ products: rawProducts, onExit, onOpenEnginePolicy });
  const {
    network, marksSettled, marksError, products, allStockLive, targetsState, hiddenMap, restocks, reqState, heldLines, cfgState, cfg, CENTRAL, divisions,
    seats, seatsSettled, seatsError, requestsLive, liveFix, setLiveFix, allStock, requests, stockReady, walked, cards, shared, apisBox, flags, report,
  } = R;
  // Body's props exactly as today's drawing passes them.
  const props = {
    apis: apisBox.current, flags, divisions, network, products, allStock, targets: targetsState,
    hiddenMap, restocks, requests, requestsSettled: reqState.settled && seatsSettled && marksSettled, requestsError: !!reqState.error || seatsError || marksError, seats, cfg, cfgSettled: cfgState.settled,
    heldLines, stockReady, walked, cards, central: CENTRAL, onExit, onOpenEnginePolicy,
    liveFix, setLiveFix, allStockFeed: allStockLive, requestsFeed: requestsLive, productsReady: rawProducts.length > 0,
  };
  return (
    <>
      {divisions.map((sec) => <Engine key={sec} section={sec} shared={shared} box={apisBox} report={report} />)}
      <body.Host props={props} onHeld={onHeld} />
    </>
  );
}
