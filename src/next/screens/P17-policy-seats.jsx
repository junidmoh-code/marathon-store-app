// P17-policy: stock.settings.seating, Engine Policy's Seating and Arming tabs, as two segments.
// Drawing only. Seating runs the Seating tab's own logic (useSeatingTabEngine, lifted out of SeatingTab.jsx); Arming
// runs the Arming tab's (useArmingTabEngine and useProductSeatingEngine, lifted out of ArmingTab.jsx). The actions on
// one location are the shared SeatSheet (useSeatingActions, the guarded SeatingActions.jsx copied word for word).
// GATE: the card is engine_policy; each segment asks enginePolicyVisibleForViewer again, as the old tabs did (Gate 2c,
// Gate 2d). Each segment's reads start when it is drawn and stop when it is left, as the old tabs' did.
import React, { useCallback, useEffect, useRef, useState } from "react";
import { enginePolicySeatingMovable, enginePolicySeatingWritable, enginePolicyVisibleForViewer } from "../../config/enginePolicy";
import { BUCKET, BUCKET_ORDER, BUCKET_TITLE, FLAG, FLAG_LABEL } from "../../components/stock/armingCore";
import { labelFor } from "../../components/stock/locations";
import { useSeatingTabEngine } from "../../components/stock/SeatingTab.engine.jsx";
import { useArmingTabEngine, useProductSeatingEngine, PAGE } from "../../components/stock/ArmingTab.engine.jsx";
import { mb } from "../../components/stock/ArmingTab.jsx";
import CameraScanner from "../../components/stock/CameraScanner";
import { sectionName } from "../../utils/networkRegistry";
import { useRoot } from "../engine";
import { Button, Cover, Group, IconButton, NavRow, Page, Row, Search, Segmented, Sheet, SkeletonRows, State, Warn } from "../kit";
import { CurrentAppRow } from "../parts";
import { useScreen } from "../nav";
import { SCREENS } from "../registry";
import { Photos, ProductPic } from "./shared";
import { viewerOf } from "../packages/P17-policy.js";
import { SeatLine, SeatSheet, Tags, maySeat, plural, useArmingListEffects } from "./P17-policy-parts.jsx";
import { flashToast } from "./P17-policy-product.jsx";

/** The seat sheet's jobs this person has (as useSeatingActions asks): moving, and what writes a target row. */
const seatJobs = (viewer) => [...(enginePolicySeatingMovable(viewer) ? ["seat-move"] : []), ...(enginePolicySeatingWritable(viewer) ? ["seat-switch-off", "seat-reseat", "target-save", "target-clear"] : [])];
const SeatsInCurrentApp = ({ viewer }) => <CurrentAppRow screen="stock.settings" may={seatJobs(viewer).map((j) => maySeat(j))} />;

export function SeatingArming({ seg: first, productId }) {
  // Draws while this screen is in front, on whichever tab it was opened (as stock.product, b9848e72).
  const app = useRoot(), front = useScreen().active;
  const [seg, setSeg] = useState(first === "arming" ? "arming" : "seating");
  // The product passed in from Product Stock is picked once, the first time this screen opens with it: the ref lives
  // here, not in the Seating pane, which is drawn again on every Arming → Seating switch or return to the screen.
  const picked = useRef("");
  const viewer = viewerOf(app);
  const ok = !!app && enginePolicyVisibleForViewer(viewer);
  if (!ok) return <Page title="Where Products Sit" large={false}><State icon="warning" title="You Don't Have Access to Engine Policy" text="Ask an admin if you need it." /></Page>;
  const segs = <Segmented label="Tab" options={[["seating", "By Product"], ["arming", "By Hub"]]} value={seg} onChange={setSeg} />;
  return front ? (seg === "seating" ? <SeatingPane segs={segs} app={app} viewer={viewer} productId={productId} picked={picked} /> : <ArmingPane segs={segs} app={app} viewer={viewer} />)
    : <Page title="Where Products Sit" under={segs}><SkeletonRows n={5} /></Page>;
}

// ═══ SEATING: one product, every location ═══
function SeatingPane({ segs, app, viewer, productId, picked }) {
  const E = useSeatingTabEngine({ products: app.products, viewer, flash: flashToast });
  const { query, setQuery, matches, product, rows, loading, error, registry, choose } = E;
  // Opened from Product Stock's "Where It Sits" with a product: it is picked, as a tap on it in the search would
  // (choose, the old tab's own pick), and only then is it read. Only once (picked); a later search is left alone.
  useEffect(() => { if (productId && picked.current !== productId) { picked.current = productId; choose(productId); } }, [productId]); // eslint-disable-line react-hooks/exhaustive-deps
  const [open, setOpen] = useState("");
  const [photo, setPhoto] = useState(null);
  // SeatingTab.jsx:304: a done action says so, closes the row and reads again.
  const done = useCallback((msg) => { flashToast("ok", msg); setOpen(""); E.refresh(); }, [E]);
  const seat = rows.find((r) => r.loc === open) || null;
  const pick = (p) => { setQuery(""); choose(p.id); };
  return (
    <>
      <Page title="Where Products Sit" stick={108}
        under={<div style={{ display: "grid", gap: 8 }}>{segs}
          <Search value={query} onChange={(t) => { setQuery(t); E.setError(""); }} placeholder="Search a product, or scan" aria-label="Search a product">
            <IconButton icon="scan" label="Scan" onClick={() => E.setCamera(true)} data-act="scan" />
          </Search></div>}>
        <SeatsInCurrentApp viewer={viewer} />
        {error && <Group footer={<Warn text={error} />}><Row title="Search or Scan Again" /></Group>}
        {query.trim() && !matches.length && <State icon="search" title="No Product Matches That" />}
        {query.trim() && matches.length > 0 && (
          <div>
            {matches.map((p) => (
              <div key={p.id} className="nx-item" style={{ "--nx-ph": "56px" }}>
                <button type="button" className="nx-live" aria-label={`Photo of ${p.name}`} disabled={!p.photoUrl} onClick={() => setPhoto([p.photoUrl])}><ProductPic product={p} size={56} /></button>
                <button type="button" className="nx-item__tap nx-row__t" onClick={() => pick(p)} data-pick={p.id} aria-current={p.id === E.pid ? "true" : undefined}>
                  {/* SeatingTab.jsx:130: the product already open reads bolder in the list. */}
                  <span className="nx-clip2" style={p.id === E.pid ? { fontWeight: 800 } : undefined}>{p.name}</span>
                </button>
              </div>
            ))}
          </div>
        )}
        {/* SeatingTab.jsx:140: the open product stays drawn under the results while a new search is typed. */}
        {product && (
          <>
            <div style={{ display: "flex", gap: 14, alignItems: "center", padding: "12px var(--m-side) 16px" }}>
              <button type="button" className="nx-live" aria-label="View full photo" disabled={!product.photoUrl} onClick={() => setPhoto([product.photoUrl])}><ProductPic product={product} size={76} /></button>
              <div style={{ display: "grid", gap: 6, minWidth: 0 }}>
                <h2 className="nx-t-h nx-clip2" style={{ margin: 0 }}>{product.name}</h2>
                <Tags items={[{ text: `${E.seatedCount} seated`, tone: E.seatedCount ? "nx-green" : "nx-yellow" }, ...((product.sizes || []).length ? [{ text: plural(product.sizes.length, "size") }] : [])]} />
              </div>
            </div>
            <Group header={loading ? "Where It Sits · reading…" : "Where It Sits"}>
              {!E.full && loading ? <SkeletonRows n={4} photo={0} /> : rows.map((s) => (
                <SeatLine key={s.loc} seat={s} label={labelFor(s.loc, registry)} onOpen={() => setOpen(s.loc)} />
              ))}
              <Row title={loading ? "Reading…" : "Refresh"} button disabled={loading} onClick={E.refresh} data-act="refresh" />
            </Group>
            {SCREENS["stock.product"] && <Group><NavRow to="stock.product" params={{ productId: product.id, title: product.name }} title="Product Stock" /></Group>}
          </>
        )}
        {!product && !query.trim() && <State icon="pin" title="Where a Product Sits" text="Search or scan a product to see where it is seated." />}
      </Page>
      <SeatSheet open={!!seat} onClose={() => setOpen("")} seat={seat} product={product} label={seat ? labelFor(seat.loc, registry) : ""}
        registry={registry} locations={E.contextLocations} destinations={E.rowLocations} ctx={E.full} viewer={viewer}
        onDone={done} onFail={(msg) => flashToast("bad", msg)} />
      <Cover open={E.camera} onClose={() => E.setCamera(false)} title="Scan a Product">
        {E.camera && <div className="nx-cam" data-reader="code"><div className="nx-cam__pic">
          <CameraScanner title="Scan a product" hint="Point the camera at the barcode." onScan={(code) => { E.setCamera(false); E.onCode(code); }} onClose={() => E.setCamera(false)} />
        </div></div>}
      </Cover>
      <Photos photos={photo} onClose={() => setPhoto(null)} />
    </>
  );
}

// ═══ ARMING: which hub holds what ═══
const FLAG_CLASS = { [FLAG.NOT_SEATED]: "nx-yellow", [FLAG.UNDECIDED]: "nx-amber" };
function ArmingPane({ segs, app, viewer }) {
  const E = useArmingTabEngine({ products: app.products, viewer, flash: flashToast });
  const { pairSections, section, network, titles, index, rows, page, tab, setTab, query, setQuery, loading, error, configError, configSettled, ctx, settling, openPid, setOpenPid, byId } = E;
  const [photo, setPhoto] = useState(null);
  // These two stay in the old ArmingTab component after the lifted part (ArmingTab.jsx:254 and 262-264): a new tab or
  // search starts the list from the top, and a row that leaves the list is no longer open. Copied word for word.
  useArmingListEffects({ tab, query, rows, openPid, setOpenPid, setShown: E.setShown });
  const open = openPid ? byId[openPid] : null;
  const under = (
    <div style={{ display: "grid", gap: 8 }}>{segs}
      {pairSections.length > 1 && <Segmented label="Section" options={pairSections.map((s) => [s, sectionName(network, s)])} value={section}
        onChange={(s) => { E.setSectionPick(s); E.setCtx(null); setOpenPid(""); }} />}
      <Segmented label="List" options={BUCKET_ORDER.map((b) => [b, titles[b] || BUCKET_TITLE[b], index ? index.counts[b] : "…"])} value={tab} onChange={setTab} />
      <Search value={query} onChange={setQuery} placeholder="Search this list" aria-label="Search armed products" />
    </div>
  );
  return (
    <>
      <Page title="Where Products Sit" under={under} trail={<IconButton icon="returns" label="Refresh" disabled={loading} onClick={E.load} data-act="refresh" />}>
        <SeatsInCurrentApp viewer={viewer} />
        {error && <Group footer={<Warn text={error} />}><Row title="Refresh to Try Again" /></Group>}
        {configError && <Group footer={<Warn text="The engine policy could not be read. Every count above is against an empty policy." />}><Row title="Policy Not Read" /></Group>}
        {!index && (loading || !configSettled) && <><div className="nx-note nx-t-fn">{loading ? "Reading both hubs…" : "Reading the policy…"}</div><SkeletonRows n={6} photo={56} /></>}
        {index && (
          <>
            <div className="nx-t-fn nx-l2" style={{ padding: "0 var(--m-side) 8px" }}>
              {`${rows.length} shown · ${ctx.readCount} scoped reads · ≈${mb(ctx.bytes)}` + (settling ? ` · checking ${settling.done}/${settling.total}` : "") + (index.deactivatedSkipped > 0 ? ` · ${index.deactivatedSkipped} deactivated` : "")}
            </div>
            {rows.length === 0 && <State icon={query.trim() ? "search" : "check"} title={query.trim() ? "No Match in This List" : "Nothing Here"} />}
            <div>
              {page.map((r) => (
                <div key={r.pid} className="nx-item" style={{ "--nx-ph": "56px" }} data-arm={r.pid}>
                  <button type="button" className="nx-live" aria-label={`Photo of ${r.name}`} disabled={!r.photoUrl} onClick={() => setPhoto([r.photoUrl])}><ProductPic product={byId[r.pid]} size={56} /></button>
                  <button type="button" className="nx-item__tap nx-row__t" aria-expanded={openPid === r.pid} onClick={() => setOpenPid(openPid === r.pid ? "" : r.pid)}>
                    <span className="nx-clip">{r.name}</span>
                    <span className="nx-t-fn nx-l2 nx-clip">{`${r.category || "No category"}${r.categoryKey ? ` · ${r.categoryKey}` : ""}`}</span>
                    <Tags items={[
                      ...(r.hub1.armed ? [{ text: `${titles.hub1_only} · ${r.hub1.units}`, tone: "nx-green" }] : []),
                      ...(r.hub2.armed ? [{ text: `${titles.hub2_only} · ${r.hub2.units}`, tone: "nx-green" }] : []),
                      ...r.flags.map((f) => ({ text: FLAG_LABEL[f], tone: FLAG_CLASS[f] })),
                    ]} />
                  </button>
                </div>
              ))}
            </div>
            {rows.length > page.length && <div style={{ padding: "8px var(--m-side)" }}><Button kind="grey" onClick={() => E.setShown((n) => n + PAGE)} data-act="more">{`${rows.length - page.length} More`}</Button></div>}
          </>
        )}
      </Page>
      <Sheet open={!!open} onClose={() => setOpenPid("")} title={open?.name || "Product"} detent="large">
        {open && <ProductSeatingView product={open} E={E} viewer={viewer} />}
      </Sheet>
      <Photos photos={photo} onClose={() => setPhoto(null)} />
    </>
  );
}

// ── One product of the Arming list: the Seating tab's own rows, for every location (ArmingTab.jsx ProductSeating) ──
function ProductSeatingView({ product, E, viewer }) {
  const S = useProductSeatingEngine({ product, registry: E.registry, locations: E.contextLocations, destinations: E.destinations, config: E.config, viewer, onChanged: E.applyOne, flash: flashToast });
  const { loading, ctx, error, rows, openLoc, setOpenLoc, pid, load, fullCtx } = S;
  // ArmingTab.jsx:499-509: say it, close the row, read this product again, and hand that read up to the list.
  const done = async (msg) => { flashToast("ok", msg); setOpenLoc(""); const next = await load(); if (next) E.applyOne(pid, next); };
  const seat = rows.find((r) => r.loc === openLoc) || null;
  return (
    <>
      <Group header="Where It Sits" footer={error ? <Warn text={error} /> : null}>
        {loading && !ctx ? <Row title="Reading every location…" /> : rows.map((s) => (
          <SeatLine key={s.loc} seat={s} label={labelFor(s.loc, E.registry)} onOpen={() => setOpenLoc(s.loc)} />
        ))}
      </Group>
      <SeatSheet open={!!seat} onClose={() => setOpenLoc("")} seat={seat} product={product} label={seat ? labelFor(seat.loc, E.registry) : ""}
        registry={E.registry} locations={E.contextLocations} destinations={E.destinations} ctx={fullCtx} viewer={viewer}
        onDone={done} onFail={(msg) => flashToast("bad", msg)} />
    </>
  );
}

export { BUCKET };
