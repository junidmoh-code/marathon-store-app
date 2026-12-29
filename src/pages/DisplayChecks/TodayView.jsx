// ─── DISPLAY CHECKS — TODAY VIEW (PR 5, read-only feed) ──────────────────────
// The Today tab body: the live work feed for one store, assembled from the two
// sources in useTodayFeedSources and partitioned by feedModel.deriveFeed.
//
// Layout (design §10/§11):
//   • Stat strip   — Assigned · Completion (done/assigned + arc) · Outstanding.
//   • Outstanding  — open checks, a responsive card grid, the work you act on.
//   • Waiting on stock (N)  — held checks, collapsed, greyscale, no action.
//   • Confirmed (N)         — today's completed checks, collapsed, dimmed.
// Held checks stay OUT of the completion maths (§2). Tapping an outstanding card
// opens the confirm sheet (PR 7), which writes the completion server-side; the
// live listener then moves the card into Completed on its own.

import { useEffect, useMemo, useState } from "react";
import { FONT, MONO, BLUE, BLUE_SOFT, AMBER, INK, PANEL, META } from "./tokens";
import { deriveFeed, isOnlinePick } from "./feedModel";
import WebsiteOrdersStrip from "./WebsiteOrdersStrip";
import CheckCard from "./CheckCard";
import CheckSheet from "./CheckSheet";
import { styleCodeProgressForFootwear } from "../../utils/styleCodeCapture";

function StatTile({ label, value, sub }) {
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 4, minWidth: 0 }}>
      <div style={{ ...META, fontSize: 10 }}>{label}</div>
      <div style={{ fontFamily: MONO, fontSize: 22, fontWeight: 700, color: INK, fontVariantNumeric: "tabular-nums" }}>
        {value}
      </div>
      {sub != null && <div style={{ ...META, fontSize: 10, color: "rgba(233,238,255,.35)" }}>{sub}</div>}
    </div>
  );
}

function StatStrip({ stats }) {
  return (
    <div style={{ ...PANEL, padding: "16px 18px", marginBottom: 18,
                  display: "flex", gap: 24, alignItems: "flex-end", flexWrap: "wrap" }}>
      <StatTile label="Assigned" value={stats.assigned} />
      <div style={{ display: "flex", flexDirection: "column", gap: 6, flex: 1, minWidth: 160 }}>
        <div style={{ ...META, fontSize: 10 }}>Completion</div>
        <div style={{ fontFamily: MONO, fontSize: 22, fontWeight: 700, color: INK, fontVariantNumeric: "tabular-nums" }}>
          {stats.done} / {stats.assigned}
        </div>
        <div style={{ height: 4, borderRadius: 999, background: "rgba(255,255,255,.07)", overflow: "hidden" }}>
          <div style={{ height: "100%", width: `${stats.completionPct}%`, background: BLUE,
                        boxShadow: `0 0 10px ${BLUE}`, transition: "width .4s ease" }} />
        </div>
      </div>
      <StatTile label="Outstanding" value={stats.outstanding}
                sub={stats.waiting > 0 ? `${stats.waiting} WAITING` : null} />
    </div>
  );
}

// A collapsible section header + body. `defaultOpen` seeds the toggle.
function Section({ title, count, defaultOpen, children }) {
  const [open, setOpen] = useState(!!defaultOpen);
  return (
    <div style={{ marginTop: 20 }}>
      <button type="button" onClick={() => setOpen((o) => !o)}
              style={{ ...META, fontSize: 11, background: "none", border: "none", cursor: "pointer",
                       color: "rgba(233,238,255,.55)", padding: "8px 0", display: "flex",
                       alignItems: "center", gap: 8, width: "100%", textAlign: "left" }}>
        <span style={{ transform: open ? "rotate(90deg)" : "none", transition: "transform .15s", display: "inline-block" }}>›</span>
        {title} <span style={{ color: "rgba(233,238,255,.3)" }}>({count})</span>
      </button>
      {open && <div style={{ marginTop: 8 }}>{children}</div>}
    </div>
  );
}

// Responsive card grid — 1 col on a phone, up to 3 on desktop (auto-fill).
function CardGrid({ children }) {
  return (
    <div style={{ display: "grid", gap: 12,
                  gridTemplateColumns: "repeat(auto-fill, minmax(260px, 1fr))" }}>
      {children}
    </div>
  );
}

// Feed arrives as props from the module shell's ONE lifted listener — this view
// no longer opens its own subscription, so switching tabs never churns it.
export default function TodayView({ store, active, activeItems, completedItems, ready, error, products, off = false, storeLabel = "", onChanged = null }) {
  const feed = useMemo(() => deriveFeed(activeItems, completedItems), [activeItems, completedItems]);
  // Website rows live in their own strip at the top; the grid is display checks only.
  const websiteRows = useMemo(() => feed.outstanding.filter(isOnlinePick), [feed]);
  const gridRows = useMemo(() => feed.outstanding.filter((c) => !isOnlinePick(c)), [feed]);
  // The check whose confirm sheet is open (PR 7). Null = no sheet.
  const [sheetCheck, setSheetCheck] = useState(null);
  // Backfill progress, shown where the work happens so it has a finish line
  // rather than being an open-ended chore. Memoised off the products array the
  // module is already given — this adds no read.
  const codeProgress = useMemo(() => styleCodeProgressForFootwear(products), [products]);
  // This view stays mounted-but-hidden when another tab is active. Close any open
  // confirm sheet on leaving Today, so its document-level focus trap can't hijack
  // Tab/Escape on the visible tab (Kimi P2).
  useEffect(() => { if (active === false) setSheetCheck(null); }, [active]);

  if (!store) {
    return (
      <div style={{ ...PANEL, padding: "40px 24px", textAlign: "center",
                    ...META, color: "rgba(233,238,255,.4)" }}>
        NO STORE IN SCOPE
      </div>
    );
  }

  // Switched off for this store: one plain line, never a read error. Website
  // orders still reach a store whose checks are off, so their strip stays.
  if (off) {
    return (
      <div>
        <WebsiteOrdersStrip store={store} rows={websiteRows} onDone={onChanged} />
        <div data-testid="dc-store-off" style={{ ...PANEL, padding: "40px 24px", textAlign: "center", fontFamily: FONT, fontSize: 15, color: "rgba(233,238,255,.7)" }}>
          Display Checks is not switched on for {storeLabel || store}.
          {ready && error && <div style={{ marginTop: 10, fontSize: 13, color: AMBER }}>Its website orders could not be loaded just now.</div>}
        </div>
      </div>
    );
  }

  // A denied/failed read is NOT an empty day. Show it plainly rather than the
  // "nothing outstanding" state — an unreadable feed must never read as "all
  // caught up" in a compliance tool.
  if (ready && error) {
    return (
      <div style={{ ...PANEL, padding: "40px 24px", textAlign: "center",
                    display: "flex", flexDirection: "column", gap: 10 }}>
        <div style={{ ...META, color: AMBER }}>FEED UNAVAILABLE</div>
        <div style={{ fontFamily: FONT, fontSize: 14, color: "rgba(233,238,255,.5)" }}>
          Today's checks couldn't be read for this store. This isn't an empty day — it's a read
          error{typeof error === "string" ? ` (${error})` : ""}. It clears on its own once the feed is reachable.
        </div>
      </div>
    );
  }

  const nothingYet = ready && !error && feed.outstanding.length === 0
    && feed.waiting.length === 0 && feed.completed.length === 0;

  return (
    <div>
      {/* The ONLY place a shop sees its clothing website lines. The shop's shelf check has its own tab (Junid, 24 Nov
          2026 evening), so it never covers this strip or the display refills below. */}
      <WebsiteOrdersStrip store={store} rows={websiteRows} onDone={onChanged} />
      <StatStrip stats={feed.stats} />

      {!ready && (
        <div style={{ ...META, textAlign: "center", padding: "24px 0", color: "rgba(233,238,255,.35)" }}>
          LOADING FEED…
        </div>
      )}

      {nothingYet && (
        <div style={{ ...PANEL, padding: "40px 24px", textAlign: "center",
                      display: "flex", flexDirection: "column", gap: 10 }}>
          <div style={{ ...META, color: BLUE_SOFT }}>NOTHING OUTSTANDING</div>
          <div style={{ fontFamily: FONT, fontSize: 14, color: "rgba(233,238,255,.5)" }}>
            No clothing or perfume has sold today, or every display has been checked. New checks appear here the moment an item sells.
          </div>
        </div>
      )}

      {/* Outstanding — the work you can act on, always expanded */}
      {gridRows.length > 0 && (
        <div>
          <div style={{ ...META, fontSize: 11, color: "rgba(233,238,255,.55)", padding: "8px 0 12px" }}>
            OUTSTANDING <span style={{ color: "rgba(233,238,255,.3)" }}>({gridRows.length})</span>
          </div>
          <CardGrid>
            {gridRows.map((c) => (
              <CheckCard key={c.key} check={c} variant="outstanding" onOpen={setSheetCheck} />
            ))}
          </CardGrid>
        </div>
      )}

      {/* Waiting on stock — held, collapsed by default */}
      {feed.waiting.length > 0 && (
        <Section title="WAITING ON STOCK" count={feed.waiting.length}>
          <CardGrid>
            {feed.waiting.map((c) => (
              <CheckCard key={c.key} check={c} variant="waiting" />
            ))}
          </CardGrid>
        </Section>
      )}

      {/* Completed — today's resolved checks (confirmed AND no-stock, each card
          carries its own result tag), collapsed by default. Titled COMPLETED not
          CONFIRMED because a no-stock result is completed work too. */}
      {feed.completed.length > 0 && (
        <Section title="COMPLETED" count={feed.completed.length}>
          <CardGrid>
            {feed.completed.map((c) => (
              <CheckCard key={c.key} check={c} variant="completed" />
            ))}
          </CardGrid>
        </Section>
      )}

      {sheetCheck && (
        <CheckSheet store={store} check={sheetCheck} onClose={() => setSheetCheck(null)} onDone={onChanged}
                    styleCodeProgress={codeProgress}
                    product={(products || []).find((p) => p && p.id === sheetCheck.productId) || null} />
      )}
    </div>
  );
}
