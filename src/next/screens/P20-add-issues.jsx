// ─── NEEDS A PERSON (P20-add, inside products.add.saving) ────────────────────
// Today's "NEEDS A PERSON" block (src/createProduct/SaveIssuesList.jsx, C347): products saved
// with the instant Save whose background steps are still missing 30 minutes later. The product
// itself is saved; each row says what is missing and what to do, in today's words (issueText).
//
// THE READ is not made here. The old list reads productSaveIssues on opening and every 10 minutes
// while in front; S145L's lift moves that read word for word into useSaveIssuesEngine
// (src/createProduct/SaveIssuesList.engine.jsx on newapp/lift-P20). That lift is reviewed but not
// joined yet, so the caller passes the list it already reads:
//     <NeedsPerson issues={useSaveIssues()} />                     today (P20-add-saving.jsx's copy)
//     <NeedsPerson issues={useSaveIssuesEngine({}).issues} />      once the lift is joined
// So this component itself reads nothing, writes nothing and calls no server function on opening.
//
// THE ONE OPTION of the old list is "Open" (onOpen(productId)), drawn only when the host gives an
// onOpen, as today (AdminView gives none, so nobody sees it today). It stays off: "Not ready yet"
// until the lift is joined, then "Not tested yet" until its same-writes test and review have passed
// (src/next/writes.js). The handler checks the same, so Enter or a double tap cannot get round it.
// The old list has no upload and no other button, so there is no file input here.
import React from "react";
import { Group, Row } from "../kit";
import { writeSwitch } from "../writes";
import { issueText } from "../../createProduct/SaveIssuesList.jsx";

const PASSED = {};                        // "issues.open": true  only with a named passed same-writes test AND review
const mayWrite = writeSwitch(PASSED);

/** S145L's lift-P20 (useSaveIssuesEngine) is joined into this branch. Until then every action says "Not ready yet". */
export const LIFT_READY = false;
export const NOT_READY = "Not ready yet";
export const NOT_TESTED = "Not tested yet";
export const JOBS = ["issues.open"];

/** Why an action is off, or null when it may run. */
export function offReason(job, ready = LIFT_READY) {
  if (!ready) return NOT_READY;
  if (!mayWrite(job)) return NOT_TESTED;
  return null;
}

// Same as SaveIssuesList.jsx (not exported there).
const hhmm = (ms) => { try { return new Date(ms).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }); } catch { return ""; } };

export function NeedsPerson({ issues, onOpen = null }) {
  const list = Array.isArray(issues) ? issues : [];
  if (!list.length) return null;
  const openOff = offReason("issues.open");
  const open = (productId) => {
    if (!mayWrite("issues.open")) return;
    if (offReason("issues.open")) return;
    if (onOpen) onOpen(productId);
  };
  return (
    <Group header={`Needs a Person · ${list.length}`}>
      {list.map((x) => (
        <React.Fragment key={x.productId}>
          <Row data-save-issue={x.productId} title={<span className="nx-clip">{x.name}</span>}
            sub={<>{x.sku ? `SKU ${x.sku} · ` : ""}saved {hhmm(x.savedAt)}<br /><span className="nx-yellow">Saved, but {issueText(x.missing)}.</span></>} />
          {onOpen && <Row button data-act="issue-open" data-product={x.productId} title="Open"
            sub={openOff || undefined} disabled={!!openOff} onClick={() => open(x.productId)} />}
        </React.Fragment>
      ))}
    </Group>
  );
}

export default NeedsPerson;
