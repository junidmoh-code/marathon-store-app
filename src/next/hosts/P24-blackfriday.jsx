// ─── P24 BLACK FRIDAY: THE TWO OLD CARDS' ENGINES (S145-REDESIGN) ───────────
// Each runs the old card's own code (lifted word for word into *.engine.jsx), with the same api object
// the old app passes (App.jsx: blackFridayApi, bfCandidatesApi). Mounted only while its screen is open in
// the tab in front; held while a tap or a bulk action is on its way, so leaving never drops it half way.
import { useEffect } from "react";
import { createHost } from "../engine";
import { blackFridayApi } from "../../components/blackFriday/blackFridayApi";
import { bfCandidatesApi } from "../../components/bfCandidates/bfCandidatesApi";
import { useBlackFridayEngine } from "../../components/blackFriday/BlackFridayScreen.engine.jsx";
import { useBfCandidatesEngine } from "../../components/bfCandidates/BfCandidatesScreen.engine.jsx";

const bf = createHost(({ onExit, onHeld }) => {
  const v = useBlackFridayEngine({ api: blackFridayApi, onExit });
  const held = !!(v.busy || v.pending.size > 0 || v.progress);
  useEffect(() => { onHeld(held); }, [held, onHeld]);
  return { ...v, api: blackFridayApi };
});
export const BlackFridayHost = bf.Host, useBlackFriday = bf.use;

const cand = createHost(({ onExit, onHeld }) => {
  const v = useBfCandidatesEngine({ api: bfCandidatesApi, onExit });
  const held = !!v.working;
  useEffect(() => { onHeld(held); }, [held, onHeld]);
  return { ...v, api: bfCandidatesApi };
});
export const BfCandidatesHost = cand.Host, useBfCandidates = cand.use;
