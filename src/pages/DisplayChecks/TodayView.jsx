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

import { useKept } from "../../components/sky/wayBack.js";
import { useEffect, useMemo, useState } from "react";
import { FONT, MONO, BLUE, BLUE_SOFT, AMBER, INK, PANEL, META } from "./tokens";
import { deriveFeed, isOnlinePick } from "./feedModel";
import WebsiteOrdersStrip from "./WebsiteOrdersStrip";
import CheckCard from "./CheckCard";
import CheckSheet from "./CheckSheet";
import { styleCodeProgressForFootwear } from "../../utils/styleCodeCapture";

function StatTile({ label, value, sub }) {
  return (
    <div className="id-tile">
      <span className="id-tile__l">{label}</span>
      <span className="id-tile__n">{value}</span>
      {sub != null && <span className="id-tile__s">{sub}</span>}
    </div>
  );
}

function StatStrip({ stats }) {
  return (
    <div className="id-bento" style={{ marginBottom: 14 }}>
      <div className="id-tile">
        <span className="id-tile__l">Done of {stats.assigned} assigned</span>
        <span className="id-tile__n">{stats.done}</span>
        <span role="progressbar" aria-label="Completion" aria-valuenow={stats.completionPct} aria-valuemin={0} aria-valuemax={100} style={{ display: "block", height: 5, marginTop: 10, borderRadius: 999, background: "var(--id-switch-off)", overflow: "hidden" }}>
          <span style={{ display: "block", height: "100%", width: `${stats.completionPct}%`, borderRadius: 999, background: "var(--sky-fill)", transition: "width .4s ease" }} />
        </span>
      </div>
      <StatTile label="Outstanding" value={stats.outstanding}
                sub={stats.waiting > 0 ? `${stats.waiting} waiting on stock` : null} />
    </div>
  );
}

// A collapsible section header + body. `defaultOpen` seeds the toggle.
function Section({ title, count, defaultOpen, children }) {
  const [open, setOpen] = useKept(`TodayView.${title}`, !!defaultOpen);
  return (
    <div style={{ marginTop: 14 }}>
      <button type="button" className="id-chip" aria-expanded={open} onClick={() => setOpen((o) => !o)}>
        {title} <small>{count}</small>
        <svg className="id-chev" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" style={{ transform: open ? "rotate(180deg)" : "none", transition: "transform .15s" }}><path d="M6 9l6 6 6-6" /></svg>
      </button>
      {open && <div style={{ marginTop: 12 }}>{children}</div>}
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
export default function TodayView({ store, active, activeItems, completedItems, ready, error, products }) {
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
                    ...META, color: "var(--id-quiet)" }}>
        NO STORE IN SCOPE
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
        <div style={{ ...META, color: AMBER }}>Feed unavailable</div>
        <div style={{ fontFamily: FONT, fontSize: 14, color: "var(--id-quiet)" }}>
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
      <WebsiteOrdersStrip store={store} rows={websiteRows} />
      <StatStrip stats={feed.stats} />

      {!ready && (
        <div style={{ ...META, textAlign: "center", padding: "24px 0", color: "var(--id-quiet)" }}>
          Loading…
        </div>
      )}

      {nothingYet && (
        <div style={{ ...PANEL, padding: "40px 24px", textAlign: "center",
                      display: "flex", flexDirection: "column", gap: 10 }}>
          <div style={{ ...META, color: BLUE_SOFT }}>Nothing outstanding</div>
          <div style={{ fontFamily: FONT, fontSize: 14, color: "var(--id-quiet)" }}>
            No clothing or perfume has sold today, or every display has been checked. New checks appear here the moment an item sells.
          </div>
        </div>
      )}

      {/* Outstanding — the work you can act on, always expanded */}
      {gridRows.length > 0 && (
        <div>
          <div style={{ font: "500 18px/1.2 var(--sky-font)", color: "var(--sky-ink-deep)", padding: "6px 2px 12px" }}>
            Outstanding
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
        <Section title="Waiting on stock" count={feed.waiting.length}>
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
        <Section title="Completed" count={feed.completed.length}>
          <CardGrid>
            {feed.completed.map((c) => (
              <CheckCard key={c.key} check={c} variant="completed" />
            ))}
          </CardGrid>
        </Section>
      )}

      {sheetCheck && (
        <CheckSheet store={store} check={sheetCheck} onClose={() => setSheetCheck(null)}
                    styleCodeProgress={codeProgress}
                    product={(products || []).find((p) => p && p.id === sheetCheck.productId) || null} />
      )}
    </div>
  );
}
