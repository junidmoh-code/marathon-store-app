// ─── P15-health: the reads behind Inventory Health and Attention (S145-REDESIGN) ─
// Unseen components that call today's read hooks, so the list and its detail share
// one listener, and the reads stop when the job is closed (BUILDING.md step 5).
//
// Inventory Health reads only a PART of what HealthView.jsx (guarded) opens on its
// first screen, with the same hooks and the same arguments: the scan's snapshot, the
// stranded-transit report, the last 8 runs, the engine's config, the retry list, and
// (owner only, exactly as HealthView: useRefusalWriteoffs(isSuperAdmin)) the
// write-offs and the digest status. It does NOT open the shadow, open-intent,
// request, whole-stock, targets or transfer reads: what those feed is computed inside
// HealthView itself, so those cards open the current app (see the hand-in).
//
// Attention runs AttentionView.jsx's own lifted engine: the stock tree, the two
// picked-product lists, and the movements of the period while Dead Stock is open.
import {
  useEngineConfig, useEngineRuns, useRefusalWriteoffDigestStatus, useRefusalWriteoffs,
  useRetryState, useStockExceptions, useStrandedTransit,
} from "../../components/stock/useStock";
import { useAttentionEngine } from "../../components/stock/AttentionView.engine.jsx";
import { createHost } from "../engine";

const health = createHost(({ app }) => {
  const owner = !!app?.isSuperAdmin;
  const exceptions = useStockExceptions();
  const stranded = useStrandedTransit();
  const runs = useEngineRuns(8);
  const config = useEngineConfig();
  const retry = useRetryState();
  const writeoffs = useRefusalWriteoffs(owner);
  const digest = useRefusalWriteoffDigestStatus(owner);
  return { exceptions, stranded, runs, config, retry, writeoffs, digest, owner };
});
export const HealthHost = health.Host, useHealth = health.use;

// AttentionView's own first part, lifted word for word (AttentionView.engine.jsx): the same reads, the same filter
// state, the same rows, totals and paging, the same movement read for Dead Stock and its Refresh.
const attention = createHost(({ app, onExit }) => useAttentionEngine({ products: app?.products, onExit }));
export const AttentionHost = attention.Host, useAttention = attention.use;
