// ─── TRANSFER (P08-transfer) ─────────────────────────────────────────────────
// Today: components/stock/Transfer.jsx. It is a guarded file (.github/scripts/junid-approved-guard.sh) and
// keeps its logic inside the component: the cart, the scan listener, the source and destination checks, the
// per-line transfer_out writes, the transit record, manualTransferClear, the refill-request close and the
// saved draft (Transfer.jsx lines 94-564). That may not be changed, lifted or copied, so the transfer itself
// opens in today's app. What this screen does on its own: it says whether an unsent cart is waiting on this
// device, read with the exported loadDraft() (the same read Transfer.jsx makes when it opens, line 337), and
// never writes the draft.
import React, { useState } from "react";
import { loadDraft } from "../../components/stock/transferDraft";
import { labelFor } from "../../components/stock/locations";
import { Button, Group, Page, Row } from "../kit";
import { openOldApp } from "../registry";

const plural = (n, w) => `${n} ${w}${n === 1 ? "" : "s"}`;

export function StockTransfer() {
  const [draft] = useState(() => loadDraft());
  const lines = draft ? Object.values(draft.basket || {}).filter((l) => l.qty > 0) : [];
  const units = lines.reduce((s, l) => s + l.qty, 0);
  return (
    <Page title="Transfer" footer={<Button onClick={() => openOldApp("stock.transfer")} data-act="open-transfer">{draft ? "Open Transfer to Restore" : "Open Transfer"}</Button>}>
      {draft && (
        <Group header="Unsent Transfer" footer="Saved on this device. Transfer offers to restore it or discard it.">
          <Row icon="swap" title={`${plural(lines.length, "line")}, ${plural(units, "unit")}`} sub={draft.from ? `From ${labelFor(draft.from)}` : undefined} />
        </Group>
      )}
      <Group footer="Scan or search items into a cart, choose where they go, and confirm. Transfer opens in the current app: same sign-in, same data.">
        <Row icon="scan" title="Scan and Cart" sub="Pick the source first" />
        <Row icon="swap" title="Destination and Confirm" sub="Across buildings it goes through In Transit" />
      </Group>
    </Page>
  );
}
