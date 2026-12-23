// P12-count: the hub count (stock.count), and the stock take and counted stock review of today's Stock console.
import { screen } from "../lazy";
import { writeSwitch } from "../writes";

/** THE ONE WRITE SWITCH (src/next/writes.js). One key per write job; a key goes true here only with a named passed
 *  same-writes test AND review. Keys:
 *   hubSession   opening a hub's list (the old engine opens or resumes a count session and publishes its total)
 *   hubConfirm, hubAdjust, hubRecord, hubApply   the count writes (confirmCell / adjustCell / flagCell / apply)
 *   countMode, enginePause                       the Hub 3 counting switch and the Pine shop pause switch
 *   sessionCommit                                Stock Take: Commit Counts
 *   countedSave, countedMove, countedClear, countedUndo   Counted Stock */
const PASSED = {};
export const mayWrite = writeSwitch(PASSED);
export const NOT_TESTED = "Not tested yet";

export default {
  screens: {
    "stock.count": screen(() => import("../screens/P12-count.jsx"), "HubCount"),
    "stock.count.session": screen(() => import("../screens/P12-count-session.jsx"), "CountSessionScreen"),
    "stock.count.review": screen(() => import("../screens/P12-count-review.jsx"), "CountedReviewScreen"),
  },
  // stock.count.session / stock.count.review are in registry.js (card stock_admin, tabs count / recount): no `more` here.
  hosts: [
    { for: /^stock\.count$/, Host: screen(() => import("../hosts/P12-count.jsx"), "HubCountHost") },
    { for: /^stock\.count\.session$/, Host: screen(() => import("../hosts/P12-count.jsx"), "CountSessionHost") },
    { for: /^stock\.count\.review$/, Host: screen(() => import("../hosts/P12-count.jsx"), "CountedReviewHost") },
  ],
};
