// A screen or host that is fetched the first time it is opened, with today's rules for a weak line
// (utils/lazyScreen.jsx): tried three times, and fetched in the background soon after the app starts.
//   screen(() => import("../screens/P08-transfer.jsx"), "Transfer")
// If it still cannot be fetched, the screen says so and Try Again fetches it afresh (boundary.jsx).
import { createElement, lazy, useState } from "react";
import { lazyScreen, retryingLoader } from "../utils/lazyScreen.jsx";

export function screen(load, name) {
  const get = retryingLoader(() => load().then((m) => { if (!m[name]) throw new Error(`${name} is not exported by its file`); return { default: m[name] }; }));
  lazyScreen(get, name);   // only to join the background fetch
  let current; const fresh = () => { current = lazy(() => get().catch((e) => { fresh(); throw e; })); }; fresh();
  function Late(props) { const [Inner] = useState(() => current); return createElement(Inner, props); }
  Late.displayName = `Late(${name})`;
  return Late;
}
