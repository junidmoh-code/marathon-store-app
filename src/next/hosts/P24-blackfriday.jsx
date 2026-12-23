// ─── P24 BLACK FRIDAY: THE TWO OLD CARDS' ENGINES (S145-REDESIGN) ───────────
// Each runs the old card's own code (lifted word for word into *.engine.jsx), with the same api object
// the old app passes (App.jsx: blackFridayApi, bfCandidatesApi). Mounted only while its screen is open in
// the tab in front; held while a tap or a bulk action is on its way, so leaving never drops it half way.
// OPENING WRITES (S145M-MERGE gate 3): the old cards save the owner's selection, queue Find-box work, record landed
// photos and clean the photo queue just by opening. So the engine is not run at all until "bf.open" / "bfc.open"
// may write (src/next/writes.js: its same-writes test and review passed, or the made-up-data build): the screen then
// says "Not tested yet" and opens the current app instead. The switch never changes while the app runs, so the
// hooks below are always called in the same order.
import { useEffect } from "react";
import { createHost } from "../engine";
import { blackFridayApi } from "../../components/blackFriday/blackFridayApi";
import { bfCandidatesApi } from "../../components/bfCandidates/bfCandidatesApi";
import { useBlackFridayEngine } from "../../components/blackFriday/BlackFridayScreen.engine.jsx";
import { useBfCandidatesEngine } from "../../components/bfCandidates/BfCandidatesScreen.engine.jsx";
import { tested } from "../screens/P24-blackfriday-parts.jsx";

/** What the screen gets while its opening is not tested yet: nothing read, nothing written. */
export const OFF = Object.freeze({ off: true });

function useBf({ onExit, onHeld }) {
  const v = useBlackFridayEngine({ api: blackFridayApi, onExit });
  const held = !!(v.busy || v.pending.size > 0 || v.progress);
  useEffect(() => { onHeld(held); }, [held, onHeld]);
  return { ...v, api: blackFridayApi };
}
const bf = createHost((props) => (tested("bf.open") ? useBf(props) : OFF));   // eslint-disable-line react-hooks/rules-of-hooks
export const BlackFridayHost = bf.Host, useBlackFriday = bf.use;

function useCand({ onExit, onHeld }) {
  const v = useBfCandidatesEngine({ api: bfCandidatesApi, onExit });
  const held = !!v.working;
  useEffect(() => { onHeld(held); }, [held, onHeld]);
  return { ...v, api: bfCandidatesApi };
}
const cand = createHost((props) => (tested("bfc.open") ? useCand(props) : OFF));   // eslint-disable-line react-hooks/rules-of-hooks
export const BfCandidatesHost = cand.Host, useBfCandidates = cand.use;
