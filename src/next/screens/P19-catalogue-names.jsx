// ─── NAME CLEAN-UP (P19-catalogue, products.names) ───────────────────────────
// Today's AI Studio > Name Cleanup (AdminReviewNamesTab): the suggested names the
// cleanProductNames function wrote, to approve (renames the product), edit first,
// or reject. The owner's only, as in AI Studio today. Every read and write is the
// engine's (engine/names.jsx, run by hosts/P19-catalogue.jsx). "Generate
// Suggestions" starts a paid AI run, exactly as today's button does.
import React from "react";
import { NAME_HIGH_CONFIDENCE } from "../../engine/core";
import { useRoot } from "../engine";
import { Button, Group, Page, Row, SkeletonRows, State } from "../kit";
import { Field, NumberField } from "../parts";
import { useNameReview } from "../hosts/P19-catalogue.jsx";
import { ProductPic, useGrow } from "./shared";

export function NameCleanup() {
  const app = useRoot(), N = useNameReview();
  if (app && !app.isSuperAdmin) return <Page title="Name Clean-up"><State icon="sparkle" title="For the Owner Only" text="Name suggestions are approved by the owner, in AI Studio." /></Page>;
  if (!N) return <Page title="Name Clean-up"><SkeletonRows n={5} photo={56} /></Page>;
  return <Names N={N} app={app} />;
}

// Junid, 22:55: every button that writes (or starts the paid AI run) is OFF, with "Not tested yet" beside it,
// until its same-writes test AND its review have passed. Switched on here, in one place.
export const writes = { on: false };
const Untested = () => <span className="nx-t-fn nx-l2" data-not-tested="">Not tested yet</span>;

function Names({ N, app }) {
  const off = !writes.on;
  const [n, end] = useGrow(N.pending.length, "names", 20);
  const byId = new Map((app?.products || []).map((p) => [p.id, p]));
  return (
    <Page title="Name Clean-up" context={<span className="nx-context nx-l2" data-testid="to-review">{N.pending.length} to review</span>}>
      <Group header="Suggestions" footer={<>
        {N.runMsg && <span role="status" style={{ display: "block" }} data-testid="run-msg">{N.runMsg}</span>}
        {N.decidedCount > 0 && <span style={{ display: "block" }}>{N.decidedCount} already decided (hidden).</span>}
        {off && <span style={{ display: "block" }}><Untested /></span>}
      </>}>
        <NumberField label="Run AI on Next" value={N.runN === "" || N.runN == null ? null : Number(N.runN)} onChange={(v) => N.setRunN(v == null ? "" : v)} min={1} max={500} suffix="products" />
        <Row button title={N.runBusy ? "Running…" : "Generate Suggestions"} value={off ? <Untested /> : undefined} disabled={off || N.runBusy} onClick={N.runAI} data-act="generate-names" />
        {N.highCount > 0 && <Row button title={N.bulkBusy ? "Approving…" : `Approve ${N.highCount} High-Confidence (85% or More)`} value={off ? <Untested /> : undefined} disabled={off || N.bulkBusy} onClick={N.approveAllHigh} data-act="approve-high" />}
        {N.pending.length > 0 && <Row button title={N.bulkBusy ? "Approving…" : `Approve All (${N.pending.length})`} value={off ? <Untested /> : undefined} disabled={off || N.bulkBusy} onClick={N.approveAll} data-act="approve-all" />}
      </Group>
      {N.pending.length === 0
        ? <State icon="sparkle" title="No Name Suggestions" text="No name suggestions to review. Use Generate Suggestions to run the AI over products that do not have a proposal yet." />
        : <>{N.pending.slice(0, n).map((row) => <Suggestion key={row.id} N={N} row={row} product={byId.get(row.id)} off={off} />)}{end}</>}
    </Page>
  );
}

function Suggestion({ N, row, product, off }) {
  const busy = N.busyId === row.id, c = row.confidence || 0, pct = Math.round(c * 100);
  const changed = (row.suggested || "") !== (row.current || "");
  return (
    <Group footer={<>{changed ? null : "No change suggested. "}{off && <Untested />}</>}>
      <div className="nx-item" style={{ "--nx-ph": "56px", minHeight: 72 }} data-suggestion={row.id}>
        <ProductPic product={product || { id: row.id, photoUrl: row.photoUrl }} size={56} />
        <span className="nx-row__t">
          <span className="nx-t-fn nx-l2 nx-clip2">{changed ? <s>{row.current || "(no name)"}</s> : row.current || "(no name)"}</span>
          <span className={c >= NAME_HIGH_CONFIDENCE ? "nx-t-fn nx-green" : c >= 0.6 ? "nx-t-fn nx-yellow" : "nx-t-fn nx-red"}>{pct}% sure</span>
        </span>
      </div>
      <Field label="New Name" value={N.edits[row.id] ?? row.suggested ?? ""} onChange={(t) => N.setEdits((s) => ({ ...s, [row.id]: t }))} disabled={busy} data-testid="suggested-name" title="Suggested name (editable)" />
      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8, padding: "10px 16px 12px" }}>
        <Button kind="tint" busy={busy} disabled={off || !N.finalName(row)} data-act="approve-name" onClick={() => N.approve(row)}>Approve</Button>
        <Button kind="grey" disabled={off || busy} data-act="reject-name" onClick={() => N.reject(row)}>Reject</Button>
      </div>
    </Group>
  );
}
