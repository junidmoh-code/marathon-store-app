// ─── P19-catalogue: the engines behind the product list, one product, and the name clean-up ───
// The old AdminView, AdminProductDetail and AdminReviewNamesTab keep their reads,
// sums and saves in src/engine/ (lifted word for word). Here each runs ONCE, only
// while one of its screens is open in the Products tab, and hands what it returns to
// the screens. Nothing here reads or writes by itself.
import React, { useEffect, useRef, useState } from "react";
import { createHost, useRoot } from "../engine";
import { writeSwitch } from "../writes";
import { useNav } from "../nav";
import { useAdminEngine } from "../../engine/admin";
import { useProductDetailEngine } from "../../engine/productDetail";
import { useNameReviewEngine } from "../../engine/names";
import { prefillIsFresh } from "../../components/admin/duplicateGate";
import { serverNowMs } from "../../utils/serverTime";
import { useSaveIssuesEngine } from "../../createProduct/SaveIssuesList.engine.jsx";

const NONE = [];

// "Needs a person" (src/createProduct/SaveIssuesList.jsx, C347): today's Products list draws <SaveIssuesList />
// (App.jsx, AdminView), which reads productSaveIssues when the list opens and every 10 minutes while it is in
// front. That read is lifted word for word (lift-P20: useSaveIssuesEngine). It runs ONCE, with the AdminHost
// (open while the list, a product, Add or Share Out is open, as AdminView is today); the list and P20's Still
// Saving both read it with useSaveIssues, so it is never read twice.
const saveIssues = createHost(() => useSaveIssuesEngine({}).issues);

// The list's engine (AdminView): search, category, counts, the all-time sales line, and P20's add flow.
// Each engine reports "busy" up as a plain true/false (onBusy), so the host itself never subscribes to the
// engines it draws: a host that read admin.use() while drawing <admin.Host> would draw again on every new
// value and loop ("Maximum update depth exceeded").
const useBusy = (busy, onBusy) => { useEffect(() => { onBusy?.(busy); }, [busy, onBusy]); };
// Today's AdminView starts sending this device's unsent products (startProductOutbox) when it opens. That writes,
// so here it is off until its same-writes job AND review pass: the same switch and key as the base shell's
// PhotoQueuePill ("productOutbox"). While off, the engine is given a start that does nothing (lift-L's 2nd argument).
const PASSED = {};   // "productOutbox": true only with a named passed same-writes job AND review
const mayWrite = writeSwitch(PASSED);
const NO_OUTBOX = { startProductOutbox: () => {} };
const admin = createHost(({ app, onExit, onBusy }) => {
  const A = useAdminEngine({ products: app.products || NONE, orders: app.orders || NONE, onExit }, mayWrite("productOutbox") ? {} : NO_OUTBOX);
  useBusy(!!(A && (A.addFormBusy || A.saving)), onBusy);   // P20's half-typed or saving product
  return A;
});

// One product (AdminProductDetail), given the props AdminView gives it today.
const detail = createHost(({ app, product, onBack, onBusy }) => {
  const A = admin.use();
  const p = A?.receivePrefill;
  const D = useProductDetailEngine({
    product,
    allProducts: app.products || NONE,
    insightsLog: A?.insightsLog || NONE,
    receivePrefill: p && p.productId === product.id && prefillIsFresh(p, serverNowMs()) ? p : null,
    onPrefillConsumed: () => A?.setReceivePrefill(null),
    onBack,
  });
  // A receive, a save, a photo going up, or the after-receive steps: kept while another tab is in front.
  useBusy(!!(D && (D.recvBusy || D.priceSaving || D.photoUploading || D.boxUploading || D.typeBusy || D.savingPrintedBarcode || D.distribOpen || D.printOpen)), onBusy);
  return D;
});

// The name suggestions (AdminReviewNamesTab): the owner's only, as in AI Studio today.
const names = createHost(({ app }) => useNameReviewEngine({ products: app.products || NONE }));

export const useAdmin = admin.use, useProductDetail = detail.use, useNameReview = names.use;
/** The saved products that need a person (productSaveIssues): a list, empty until read; null before the host is up. */
export const useSaveIssues = saveIssues.use;

/** The one admin host, for P19 and P20 alike (products.list, .detail, .add, .add.saving, .distribute): the
 *  list's and add flow's engine, run once, and the detail's for the product on top. P20 reads it with useAdmin. */
export function AdminHost({ app, onExit, onHeld }) {
  const nav = useNav();
  const stack = nav.stacks[nav.tab]?.some((s) => s.key === "products.detail") ? nav.stacks[nav.tab] : nav.stacks.products || NONE;
  const id = stack.filter((s) => s.key === "products.detail").pop()?.params?.productId;
  const product = id ? (app.products || NONE).find((x) => x.id === id) : null;
  const [busyA, setBusyA] = useState(false), [busyD, setBusyD] = useState(false);
  useEffect(() => { onHeld(busyA || busyD); }, [busyA, busyD, onHeld]);
  useEffect(() => { if (!product) setBusyD(false); }, [product]);
  // The host answers for the Products home too (packages/P19-catalogue.js), so tapping the Products tab while in
  // Products does not restart the engine. But the home is under every Products screen, and today nothing starts
  // until Admin opens on its list. So the engines (and their reads and saves) START only with the list, a product,
  // Add Product (Still Saving included) or Share Out on top, for a person who may open the list. Engines already
  // up are KEPT while such a screen is anywhere in the stack (Missing Prices, Assign Categories … opened from the
  // list, then Back: search and category are still there, as in today's AdminView), and on the home, while
  // Products is the open tab. Never started under AI Studio, Marketing or Photo Replacement, nor by the home.
  // Work in flight (busy) keeps a running engine, but never starts one. Another person: a fresh start (key = uid
  // only, so a permission change does not empty a half-typed product; losing the list stops it unless busy).
  const MAIN = /^products\.(list|detail|add|distribute)/;
  const top = stack[stack.length - 1]?.key || "";
  const uid = app.authUser?.uid || "";
  // Access comes from the root (useRoot, as the screens read it): App.jsx hands hosts the app engine without it.
  // The root is set after this draw (a layout effect), so for one draw after a sign-in or permission change it is
  // still the old one: only a root for THIS person as now (uid, role, owner, permissions) is trusted, to start
  // or to stop; a stale root neither starts nor stops anything.
  const whoOf = (a) => `${a?.authUser?.uid || ""}|${a?.permRecord?.stockRole || ""}|${a?.isSuperAdmin ? 1 : 0}|${JSON.stringify(a?.permRecord?.permissions || null)}`;
  const root = useRoot();
  const fresh = whoOf(root) === whoOf(app);
  const may = fresh && !!root?.access?.canOpen("products.list"), lost = fresh && !may;
  const here = stack === nav.stacks[nav.tab] && (top === "products.home" || stack.some((s) => MAIN.test(s.key)));
  const up = useRef(false), seen = useRef(uid);
  if (seen.current !== uid) { seen.current = uid; up.current = false; }
  up.current = (MAIN.test(top) && may) || (up.current && ((here && !lost) || busyA || busyD));
  const on = up.current;
  // A stopped engine reports nothing more, so its last "busy" is cleared here (else the tab stays held).
  useEffect(() => { if (!on) { setBusyA(false); setBusyD(false); } }, [on]);
  if (!on) return null;
  return (
    <React.Fragment key={uid}>
      <admin.Host app={app} onExit={onExit} onBusy={setBusyA} />
      <saveIssues.Host />
      {product && <detail.Host key={product.id} app={app} product={product} onBack={() => nav.pop()} onBusy={setBusyD} />}
    </React.Fragment>
  );
}

export const CatalogueHost = AdminHost;

/** Mounted while products.names is open, and only for the owner. */
export function NamesHost({ app }) {
  return app.isSuperAdmin ? <names.Host app={app} /> : null;
}
