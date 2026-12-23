// ─── P19-catalogue: the engines behind the product list, one product, and the name clean-up ───
// The old AdminView, AdminProductDetail and AdminReviewNamesTab keep their reads,
// sums and saves in src/engine/ (lifted word for word). Here each runs ONCE, only
// while one of its screens is open in the Products tab, and hands what it returns to
// the screens. Nothing here reads or writes by itself.
import React, { useEffect } from "react";
import { createHost } from "../engine";
import { useNav } from "../nav";
import { useAdminEngine } from "../../engine/admin";
import { useProductDetailEngine } from "../../engine/productDetail";
import { useNameReviewEngine } from "../../engine/names";
import { prefillIsFresh } from "../../components/admin/duplicateGate";
import { serverNowMs } from "../../utils/serverTime";

const NONE = [];

// The list's engine (AdminView): search, category, counts, the all-time sales line, and P20's add flow.
const admin = createHost(({ app, onExit }) => useAdminEngine({ products: app.products || NONE, orders: app.orders || NONE, onExit }));

// One product (AdminProductDetail), given the props AdminView gives it today.
const detail = createHost(({ app, product, onBack }) => {
  const A = admin.use();
  const p = A?.receivePrefill;
  return useProductDetailEngine({
    product,
    allProducts: app.products || NONE,
    insightsLog: A?.insightsLog || NONE,
    receivePrefill: p && p.productId === product.id && prefillIsFresh(p, serverNowMs()) ? p : null,
    onPrefillConsumed: () => A?.setReceivePrefill(null),
    onBack,
  });
});

// The name suggestions (AdminReviewNamesTab): the owner's only, as in AI Studio today.
const names = createHost(({ app }) => useNameReviewEngine({ products: app.products || NONE }));

export const useAdmin = admin.use, useProductDetail = detail.use, useNameReview = names.use;

/** The one admin host, for P19 and P20 alike (products.list, .detail, .add, .add.saving, .distribute): the
 *  list's and add flow's engine, run once, and the detail's for the product on top. P20 reads it with useAdmin. */
export function AdminHost({ app, onExit, onHeld }) {
  const nav = useNav();
  const stack = nav.stacks[nav.tab]?.some((s) => s.key === "products.detail") ? nav.stacks[nav.tab] : nav.stacks.products || NONE;
  const open = stack.filter((s) => s.key === "products.detail").pop();
  const id = open?.params?.productId;
  const product = id ? (app.products || NONE).find((x) => x.id === id) : null;
  const A = admin.use(), D = detail.use();
  // A save on its way, a receive, a photo going up, or P20's half-typed or saving product: kept while another tab is in front.
  const busy = !!(A && (A.addFormBusy || A.saving)) || !!(D && (D.recvBusy || D.priceSaving || D.photoUploading || D.boxUploading || D.typeBusy || D.savingPrintedBarcode || D.distribOpen || D.printOpen));
  useEffect(() => { onHeld(busy); }, [busy, onHeld]);
  return (
    <>
      <admin.Host app={app} onExit={onExit} />
      {product && <detail.Host key={product.id} app={app} product={product} onBack={() => nav.pop()} />}
    </>
  );
}

export const CatalogueHost = AdminHost;

/** Mounted while products.names is open, and only for the owner. */
export function NamesHost({ app }) {
  return app.isSuperAdmin ? <names.Host app={app} /> : null;
}
