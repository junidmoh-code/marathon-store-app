// ─── MAY THIS HUB LIST BE DRAWN? ─────────────────────────────────────────────
// Asked first by every list of a hub, before anything sets the hub engine's tab. The engine puts a tab its hub does not
// have back to the queue; a screen that then asks for it again goes round for ever (P04-hublists.test.jsx).
//   const gate = useHubGate("clothing", "Clothing Refills", "Clothing refills are kept at the hubs that send clothing.");
//   if (gate) return gate;        // useHub() is there now, at a hub with this list
import React from "react";
import { useHub, useRoot } from "../engine";
import { Page, SkeletonRows, State } from "../kit";
import { useNav } from "../nav";

export const hasTab = (H, tab) => !!H?.tabDefs?.some(([key]) => key === tab);
export function useHubGate(tab, title, where, { photo = 60, large = true } = {}) {
  const H = useHub(), hub = useRoot()?.hub, nav = useNav();
  const page = (body) => <Page title={title} large={large}>{body}</Page>;
  if (!hub) return page(<State icon="tray" title="Pick a Hub" text="This list belongs to one hub. Pick the hub first, then open it again." action={{ text: "Pick a Hub", onClick: () => nav.popToRoot("orders") }} />);
  if (!H) return page(<SkeletonRows n={5} photo={photo} />);
  return hasTab(H, tab) ? null : page(<State icon="tray" title="Not at This Hub" text={where} />);
}
