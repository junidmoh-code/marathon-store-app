// Which P10-moves buttons that WRITE have passed their same-writes job (scripts/diag/newapp/writes/P10-moves.mjs)
// and their review. Until a name is set true here, its button shows switched off with "Not tested yet" beside it
// (ALL-OUT brief, 23 Dec 2026). Set one true only in the commit that names the passing job's last line.
export const TESTED = {
  "transit.receive": false,       // writes: "transit: receive a transfer in full" / "… one short …" / warehouse
  "transit.switch": false,        // writes: "transit: admin switches the transit lanes off"
  "transit.closeShort": false,    // stays off: a copy from a non-guarded drawing, waiting on S145-REDESIGN; no job yet
  "excess.transfer": false,       // writes: "excess: move a store's surplus to Central" / "… one fewer …"
  "central.transfer": false,      // writes: "excess to central: send a card's whole excess" / "… then undo"
  "shipment.release": false,      // writes: "shipment: the box arrived, release it" / "… one line did not arrive …"
  "shipment.holding": false,      // writes: "shipment: the owner turns holding off"
  "shipment.delegate": false,     // writes: "shipment: the owner names a delegate"
  "shelf.answer": false,          // stays off: a copy from P02's non-guarded Row, waiting on S145-REDESIGN; no rows in the made-up data
};
import { createElement } from "react";

// The made-up-data build (scripts/diag/newapp/vite.qa.mjs on signal-studio's config, fake firebase) is where the
// same-writes and press jobs run: there the buttons are on, so they can be tested at all. Decided when the app is
// BUILT: that config alone defines __BUILD_VERSION__ as "qa.0" (vite.config.js gives "<sha>.<time>"), so nothing
// on a page (an element named __qa, the console) can switch a button on over live data.
// eslint-disable-next-line no-undef
const madeUpData = () => typeof __BUILD_VERSION__ !== "undefined" && __BUILD_VERSION__ === "qa.0";
export const tested = (name) => TESTED[name] === true || madeUpData();
export const NOT_TESTED = "Not tested yet";
/** The words beside a switched-off button; nothing once it is tested. */
export const Untested = ({ name }) => (tested(name) ? null : createElement("span", { className: "nx-t-fn nx-l2", "data-untested": name }, NOT_TESTED));
