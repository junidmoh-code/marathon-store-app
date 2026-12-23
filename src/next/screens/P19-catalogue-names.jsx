// ─── NAME CLEAN-UP (P19-catalogue, products.names) ───────────────────────────
// Today's AI Studio > Name Cleanup (AdminReviewNamesTab): the suggested names the cleanProductNames function
// wrote, to approve (renames the product), edit first, or reject. The owner's only, as in AI Studio today.
// Every read and write is the engine's (engine/names.jsx, run by hosts/P19-catalogue.jsx). "Generate
// Suggestions" starts a paid AI run, exactly as today's button does.
import React, { useEffect } from "react";
import { NAME_HIGH_CONFIDENCE, usePersistedTab } from "../../engine/core";
import { useRoot } from "../engine";
import { Group, Page, Row, SkeletonRows, State } from "../kit";
import { Field, NumberField } from "../parts";
import { useNameReview } from "../hosts/P19-catalogue.jsx";
import { NOT_TESTED, guard, tested } from "./P19-catalogue.jsx";
import { ProductPic, useGrow } from "./shared";
import { NAMES_EMPTY, SUGGESTED_FIELD } from "./P19-catalogue-more.jsx";

const why = (k) => (tested(k) ? undefined : NOT_TESTED);

export function NameCleanup() {
  const app = useRoot(), N = useNameReview();
  // Today, opening Name Cleanup in AI Studio remembers it on this phone (usePersistedTab("aistudio") → tabState:aistudio
  // = "names"), so today's AI Studio opens on it next time. The same helper, the same value; the owner only, as today.
  const [, rememberTool] = usePersistedTab("aistudio", "photos");
  const owner = !!app?.isSuperAdmin;
  useEffect(() => { if (owner) rememberTool("names"); }, [owner]);   // eslint-disable-line react-hooks/exhaustive-deps
  if (app && !app.isSuperAdmin) return <Page title="Name Clean-up"><State icon="sparkle" title="For the Owner Only" text="Name suggestions are approved by the owner, in AI Studio." /></Page>;
  if (!N) return <Page title="Name Clean-up"><SkeletonRows n={5} photo={56} /></Page>;
  return <Names N={N} app={app} />;
}

function Names({ N, app }) {
  const [n, end] = useGrow(N.pending.length, "names", 20);
  const byId = new Map((app?.products || []).map((p) => [p.id, p]));
  const foot = [N.runMsg, N.decidedCount > 0 ? `${N.decidedCount} already decided (hidden).` : ""].filter(Boolean).join(" ");
  return (
    <Page title="Name Clean-up" context={<span className="nx-context nx-l2" data-testid="to-review">{N.pending.length} to review</span>}>
      <Group header="Suggestions" footer={foot ? <span role="status" data-testid="run-msg">{foot}</span> : undefined}>
        <NumberField label="Run AI on Next" value={N.runN === "" || N.runN == null ? null : Number(N.runN)} onChange={(v) => N.setRunN(v == null ? "" : v)} min={1} max={500} />
        <Row button title={N.runBusy ? "Running…" : "Generate Suggestions"} sub={why("names-run")} disabled={!tested("names-run") || N.runBusy} onClick={guard("names-run", N.runAI)} data-act="generate-names" />
        {N.highCount > 0 && <Row button title={N.bulkBusy ? "Approving…" : `Approve ${N.highCount} High-Confidence (85% or More)`} sub={why("names-bulk")} disabled={!tested("names-bulk") || N.bulkBusy} onClick={guard("names-bulk", N.approveAllHigh)} data-act="approve-high" />}
        {N.pending.length > 0 && <Row button title={N.bulkBusy ? "Approving…" : `Approve All (${N.pending.length})`} sub={why("names-bulk")} disabled={!tested("names-bulk") || N.bulkBusy} onClick={guard("names-bulk", N.approveAll)} data-act="approve-all" />}
      </Group>
      {N.pending.length === 0
        ? <State icon="sparkle" title="No Name Suggestions" text={NAMES_EMPTY} />
        : <>{N.pending.slice(0, n).map((row) => <Suggestion key={row.id} N={N} row={row} product={byId.get(row.id)} />)}{end}</>}
    </Page>
  );
}

function Suggestion({ N, row, product }) {
  const busy = N.busyId === row.id, c = row.confidence || 0, pct = Math.round(c * 100);
  const changed = (row.suggested || "") !== (row.current || "");
  const off = !tested("names-decide");
  const tone = c >= NAME_HIGH_CONFIDENCE ? "nx-green" : c >= 0.6 ? "nx-yellow" : "nx-red";
  return (
    <Group footer={[changed ? "" : "No change suggested.", why("names-decide") || ""].filter(Boolean).join(" ") || undefined}>
      <div className="nx-item" data-suggestion={row.id}>
        <ProductPic product={product || { id: row.id, photoUrl: row.photoUrl }} size={56} />
        <span className="nx-row__t">
          <span className="nx-t-fn nx-l2 nx-clip2">{changed ? <s>{row.current || "(no name)"}</s> : row.current || "(no name)"}</span>
          <span className={`nx-t-fn ${tone}`}>{pct}% sure</span>
        </span>
      </div>
      <Field label="New Name" {...SUGGESTED_FIELD} value={N.edits[row.id] ?? row.suggested ?? ""} onChange={(t) => N.setEdits((s) => ({ ...s, [row.id]: t }))} disabled={busy} data-testid="suggested-name" title="Suggested name (editable)" />
      {/* A long name is cut in the one-line field (320 px): the name Approve saves, whole and wrapping. */}
      {!!N.finalName(row) && <Row title={<span className="nx-t-sub nx-l2" style={{ overflowWrap: "anywhere", minWidth: 0 }} data-testid="new-name-whole">Approve saves: “{N.finalName(row)}”</span>} />}
      <Row button title={busy ? "Saving…" : "Approve"} disabled={off || busy || !N.finalName(row)} data-act="approve-name" onClick={guard("names-decide", () => N.approve(row))} />
      <Row red title="Reject" disabled={off || busy} data-act="reject-name" onClick={guard("names-decide", () => N.reject(row))} />
    </Group>
  );
}
