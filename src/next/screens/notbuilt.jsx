// A job that is not in the new app yet: says so, and opens that same job in the app staff use today.
import React from "react";
import { Button, Icon, Page } from "../kit";
import { useNav, useScreen } from "../nav";
import { AREAS, SCREENS, areaOf } from "../registry";
import { CART_FIRST, useLeave } from "./lead-exits";

export function NotBuilt({ screenKey, hash }) {
  const nav = useNav(), scr = useScreen(), { held, leave } = useLeave();
  const x = SCREENS[screenKey] || { title: "Not Here", job: "" };
  return (
    <Page title={x.title}>
      <div className="nx-state" data-testid="not-built" style={{ minHeight: "54vh" }}>
        <Icon name={AREAS.find((a) => a.key === areaOf(screenKey))?.icon || "box"} size={44} />
        <div className="nx-t-t3">Not in the new app yet</div>
        <div className="nx-t-sub nx-l2" style={{ maxWidth: 290 }}>{x.job} This still lives in the current app. Your work and data are the same in both.</div>
        <Button disabled={held} data-act="current-app" onClick={() => leave(screenKey, hash)} style={{ width: "100%", maxWidth: 358 }}>Open in the Current App</Button>
        <div className="nx-t-fn nx-l2" role="status" style={{ minHeight: 18 }}>{held ? CART_FIRST : ""}</div>
        {scr.canBack && <Button kind="plain" onClick={() => nav.pop()} style={{ marginTop: 0 }}>Back</Button>}
      </div>
    </Page>
  );
}
