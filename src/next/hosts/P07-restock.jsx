// ─── RESTOCK: TODAY'S SOURCE SCREEN, RUN FOR THE NEW ONE (P07-restock) ───────
// Runs, while stock.restock is open:
//   - useSourceEngine: the head of SourceView, lifted from App.jsx word for word
//     (scripts/diag/newapp/lift/P07-restock.json): the lists this person sees and
//     the remembered tab;
//   - useSourceRest: the rest of SourceView, copied word for word
//     (P07-restock-source.jsx): the Sneakers / Clothing choice, the sale rows, the
//     badges and the answers to sale rows.
//   - for the open list, the Refill Queue (P07-restock-queue.jsx, copied word for
//     word from RefillQueue.jsx) with exactly the props SourceView gives it
//     (P07-restock-glue.js). Only the open list runs, as only the open pane of
//     today's Source is drawn.
// Refill History (stock.restock.history) is another builder's.
import React, { useEffect } from "react";
import { createHost } from "../engine";
import { useSourceEngine } from "../../engine/source";
import { useSourceRest } from "./P07-restock-source";
import { sendingNow, useRefillQueueEngine } from "./P07-restock-queue";
import { queueOf, queuePropsOf } from "./P07-restock-glue";

// SourceView's props, as App.jsx gives them; then its lifted head and its copied rest, in its own order.
const source = createHost(({ app, onExit }) => {
  const props = { onExit, orders: app.orders, returnsLog: app.returnsLog, products: app.products };
  const head = useSourceEngine(props);
  const rest = useSourceRest(props, head);
  return { ...head, ...rest };
});

const queue = createHost(({ app, S, onHeld }) => {
  const props = queuePropsOf(S, app.products);
  const v = useRefillQueueEngine(props);
  // A send on its way keeps the job alive whatever tab is in front, as a send in today's app outlives its screen.
  const busy = v.sending.size > 0 || sendingNow() > 0;
  useEffect(() => { onHeld(busy); }, [busy, onHeld]);
  useEffect(() => () => onHeld(false), [onHeld]);
  return { ...v, tab: S.tab, mode: props.mode };
});

function Parts({ app, onHeld }) {
  const S = source.use();
  if (!S || !queueOf(S)) return null;
  return <queue.Host key={S.tab} app={app} S={S} onHeld={onHeld} />;
}

export function RestockHost({ app, onExit, onHeld }) {
  return <><source.Host app={app} onExit={onExit} /><Parts app={app} onHeld={onHeld} /></>;
}
export const useSource = source.use, useQueue = queue.use;
