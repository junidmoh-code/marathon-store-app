// AI Spend (S145-REDESIGN, P22): what paid AI runs cost. Today: AI Studio > Spend (AiSpendTab), the owner only.
// The read and every sum are the old screen's (AiSpendTab.engine.jsx); this file only draws them.
import React from "react";
import { useAiTool } from "./P22-photos-tab.js";
import { DAYS, KIND_LABEL, costOf, whoOf } from "../../components/AiSpendTab.engine.jsx";
import { useRoot } from "../engine";
import { Group, Page, Row, SkeletonRows, State } from "../kit";
import { useGrow } from "./shared";
import { useSpend } from "../hosts/P22-photos.jsx";

const usd = (n) => "$" + (Math.round(n * 100) / 100).toFixed(2);   // the old screen's own way of writing dollars

export function AiSpend() {
  const app = useRoot(), E = useSpend();
  useAiTool("spend", !!app?.isSuperAdmin);   // today: Spend is an owner tool (AI_TOOLS has no photoPerm on it)
  const rows = E?.rows || [], shown = rows.slice(0, 200);
  const [n, end] = useGrow(shown.length);
  if (app && !app.isSuperAdmin) return <Page title="AI Spend"><State icon="warning" title="Owner Only" text="Only the owner can see what AI costs." /></Page>;
  return (
    <Page title="AI Spend">
      {!E || E.days === null ? <SkeletonRows n={5} photo={0} />
        : E.error ? <State icon="warning" title="Can’t Read the Spend Log" text={`${E.error}. The usage log needs a read rule before this screen can load.`} />
        : !rows.length ? <State icon="coins" title={`Nothing Spent in the Last ${DAYS} Days`} text="Every paid AI run writes a line here as it happens." />
        : <>
          <Group>
            <Row title="This month" value={usd(E.totals.month)} />
            <Row title={`Last ${DAYS} days`} value={usd(E.totals.all)} />
            <Row title="Images made" value={String(E.totals.images)} />
          </Group>
          <Group header="By Person">{E.totals.byPerson.map(([who, c]) => <Row key={who} title={who} value={usd(c)} />)}</Group>
          <Group header="By Tool">{E.totals.byKind.map(([k, c]) => <Row key={k} title={k} value={usd(c)} />)}</Group>
          <Group header="Every Run, Newest First" footer={rows.length > 200 ? `Showing the most recent 200 of ${rows.length} runs. The totals above count all ${rows.length}.` : null}>
            {shown.slice(0, n).map((r) => (
              <Row key={r.date + r.id} title={`${whoOf(r)} · ${KIND_LABEL[r.kind] || r.kind || "—"}`}
                sub={`${r.date} · ${Number(r.imagesGenerated) || 0} image${Number(r.imagesGenerated) === 1 ? "" : "s"}`} value={usd(costOf(r))} />
            ))}
            {end}
          </Group>
        </>}
    </Page>
  );
}
