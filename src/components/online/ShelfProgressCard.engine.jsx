// ─── ENGINE of ShelfProgressCard.jsx ───
// Moved out of ShelfProgressCard.jsx word for word by scripts/diag/newapp/lift.mjs (S145-REDESIGN).
// Made by the lifter: do not edit. The old screen and the new app both run THIS code. The text
// between "@lift" and "@end" is the original; src/engine/lift.test.js proves nothing changed.
// useShelfProgressEngine: the shelf checks progress, asked of the server when shown
import { useState } from "react";
import { httpsCallable } from "firebase/functions";
import { functions } from "../../firebase";

/*@lift core1*/

// Made when the card is opened, not when the module loads: Settings must render even where Functions is not set up.
const webShelfProgress = (data) => httpsCallable(functions, "webShelfProgress")(data);/*@end core1*/

export {
  webShelfProgress,
};

export function useShelfProgressEngine() {/*@lift useShelfProgressEngine*/
  const [state, setState] = useState({ status: "idle", data: null });
  const load = async () => {
    setState({ status: "loading", data: null });
    try { setState({ status: "ready", data: (await webShelfProgress({})).data }); }
    catch { setState({ status: "error", data: null }); }
  };/*@end useShelfProgressEngine*/
  return {
    state, setState, load,
  };
}
