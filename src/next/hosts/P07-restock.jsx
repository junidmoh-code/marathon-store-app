// ─── RESTOCK: THE SOURCE SCREEN'S LISTS (P07-restock) ────────────────────────
// useSourceEngine is the first part of SourceView in src/App.jsx, lifted word for
// word (scripts/diag/newapp/lift/P07-restock.json): which refill lists this person
// may see (sourceTabsFor with their sections) and which one is open (the same
// remembered tab, "tabState:source", that today's Source screen opens on).
//
// The lift stops at "tab" on purpose. The next lines of SourceView read the sale
// log and work out the sale rows and badges; those lines name what the
// junid-approved guard watches, and the Refill Queue that uses them is a guarded
// file. They stay in today's app until the owner says otherwise.
import { createHost } from "../engine";
import { useSourceEngine } from "../../engine/source";

const source = createHost(({ app, onExit }) =>
  useSourceEngine({ onExit, orders: app.orders, returnsLog: app.returnsLog, products: app.products }));

export const SourceHost = source.Host, useSource = source.use;
