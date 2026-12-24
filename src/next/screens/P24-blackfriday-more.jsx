// ─── P24-blackfriday-more (S145-REDESIGN): what the independent check (docs/newapp/P24-blackfriday-checklist.md)
// found the new Black Friday and BF Candidates screens did not show that today's cards do. Drawing only: every tap
// here is the old card's own engine function, handed in by the screen, behind the same switches as the rest of P24
// (tested / guard, P24-blackfriday-parts.jsx). Nothing here reads, saves, posts or makes a photo by itself.
import React from "react";
import { Group, Row } from "../kit";
import { FindBoxPanel, UploadBoxPanel, hasBoxTools, boxKindOf } from "./P19-catalogue-box.jsx";
import { isShoeRow } from "../../components/shared/FindBox";
import { plainFailure } from "../../utils/genLook";
import { NOT_TESTED, guard, tested } from "./P24-blackfriday-parts.jsx";

/** Today's words for a failed photo (BlackFridayScreen.jsx Row): the whole line is the retry. Pure. */
export function failedText(failed) {
  if (!failed) return "";
  return failed.aiRejected ? "AI photo rejected — app photo used · tap to retry" : `Failed: ${plainFailure(failed.reason)} · tap to retry`;
}

/**
 * C287 "failed retry": the old Row's red line is a button that tries the photo again (on.retry, which is Generate
 * with the last box). Shown exactly when the new row showed its plain line. Off with Generate (paid photos).
 */
export function BfFailedLine({ r, gen, still, onRetry }) {
  if (!r || !r.failed || r.tab === "approved" || gen || r.generating) return null;
  const ok = tested("generate");
  return (
    <button type="button" className="nx-t-fn nx-red nx-clip" data-testid={`failed-${r.pid}`} data-act="generate" title={ok ? r.failed.reason : `${NOT_TESTED} · ${r.failed.reason}`}
      disabled={!ok || !!still} onClick={guard("generate", () => onRetry && onRetry(r))}>
      {failedText(r.failed)}
    </button>
  );
}

/**
 * The old Save's rule for the album size (SchedulingPanel in BlackFridayScreen.jsx), copied exactly: its disabled is
 * `busy || !maxDraft || Number(maxDraft) === albumMax || !(Number(maxDraft) >= 5 && Number(maxDraft) <= 30)`;
 * busy is checked by the button. Pure.
 */
export function maxDraftOk(maxDraft, albumMax) {
  return !(!maxDraft || Number(maxDraft) === albumMax || !(Number(maxDraft) >= 5 && Number(maxDraft) <= 30));
}

/**
 * C294 "max per window input + save": the box and Save under "Max per window". S: useBfSchedulingEngine's values
 * (albumMax, maxDraft, setMaxDraft: the draft is only this box's own state). onSave(draft): the old Save's tap, which
 * is inside today's drawing and needs the lead's lift; until it is given, Save stays off. Posting settings stay off
 * (KEEP_OFF "schedule").
 */
export function BfMaxPerWindow({ S, busy, onSave = null }) {
  if (!S) return null;
  const ok = tested("schedule") && typeof onSave === "function";
  return (
    <>
      <Row title={`${S.albumMax} photos per album`} sub={ok ? null : NOT_TESTED} data-testid="scheduling-max" />
      <div className="nx-field">
        <span className="nx-t-sub">Most per album</span>
        <input data-testid="scheduling-max-input" aria-label="Most photos per album" type="number" min={5} max={30} step={1} inputMode="numeric"
          placeholder={String(S.albumMax)} value={S.maxDraft} disabled={!ok} onChange={(e) => S.setMaxDraft(e.target.value)} />
        <button type="button" className="nx-cap nx-cap--grey" data-testid="scheduling-max-save" data-act="schedule"
          disabled={!ok || busy || !maxDraftOk(S.maxDraft, S.albumMax)} onClick={guard("schedule", () => onSave && onSave(S.maxDraft))}>Save</button>
      </div>
    </>
  );
}

/**
 * C283 "find/upload boxes" on a BF Candidates row: today's Row has Find box and Upload box beside Generate for every
 * product that is not clothing (only when the card's api has boxFind), and "Generate with this box" for shoes. The
 * panels are P19's, each behind its own switch (box.find, box.upload, box.use, box.generate); Generate also needs
 * P24's (off). C: the P24 candidates host (useBfCandidates()).
 */
export function CandBoxTools({ r, C }) {
  if (!r || !C || !C.api || !C.api.boxFind || !hasBoxTools(r)) return null;
  const kind = boxKindOf(r), shoe = isShoeRow(r);
  // "Generate with this box" only while generate may write (it is on the never-on list): not drawn as live otherwise.
  const onGenerate = shoe && tested("generate") ? (row, boxKey) => { if (!tested("generate")) return; C.generate(row, null, boxKey); } : null;
  const offer = shoe ? (C.boxOffers && C.boxOffers[r.pid]) || null : null;
  return (
    <div data-testid={`cand-box-${r.pid}`}>
      <FindBoxPanel r={r} kind={kind} api={C.api} offer={offer} onGenerate={onGenerate} />
      <Group><UploadBoxPanel pid={r.pid} kind={kind} api={C.api} /></Group>
    </div>
  );
}
