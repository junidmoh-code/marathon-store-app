// ─── P20-add: the engine behind Share Out (products.distribute) ───
// Today's InitialDistributionWizard keeps its reads and transfers in
// InitialDistributionWizard.engine.jsx (lifted word for word). Here it runs ONCE,
// for the product of the products.distribute screen on top of the Products tab,
// and only while that screen is open. It reads nothing and writes nothing itself.
//
// Held while transfers are on their way, while the person is choosing numbers,
// and while failed lines wait: going to another tab never loses them, as today
// the wizard stays open until it is closed. A batch already on its way finishes
// even if the screen is gone: the engine keeps the product it started with.
import React, { useCallback, useEffect, useRef, useState } from "react";
import { createHost } from "../engine";
import { useNav } from "../nav";
import { useAdmin } from "./P19-catalogue.jsx";
import { useInitialDistributionEngine } from "../../components/stock/InitialDistributionWizard.engine.jsx";

const NONE = [];
const noop = () => {};

/** What makes the host stay while another tab is in front. */
export const isHeld = (v) => !!(v && (v.busy || v.step === "edit" || (v.step === "done" && v.result?.failed?.length > 0)));

const dist = createHost(({ product, onHeld }) => {
  const v = useInitialDistributionEngine({ product, onClose: noop });
  const held = isHeld(v);
  useEffect(() => { onHeld(held); }, [held, onHeld]);
  return { productId: product.id, product, ...v };
});
export const useDistribution = dist.use;

/** products.distribute is opened with { productId }, or by an address that ends in the product's id (#…/<id>). */
export function productIdOf(params) {
  if (!params) return null;
  if (params.productId) return String(params.productId);
  const h = typeof params.hash === "string" ? params.hash : "";
  const last = h.replace(/^#/, "").split("/").filter(Boolean).slice(1).pop();
  return last ? decodeURIComponent(last) : null;
}

/** The product for an id: from the product list, or the one the add flow just saved
 *  (AdminView's distribProduct, which may not be in the list yet). */
export function productFor(id, products, distribProduct) {
  if (!id) return null;
  const listed = (products || NONE).find((x) => x.id === id);
  if (listed) return listed;
  return distribProduct && distribProduct.id === id ? distribProduct : null;
}

export function DistributeHost({ app, onHeld }) {
  const nav = useNav(), A = useAdmin();
  const open = (nav.stacks.products || []).filter((s) => s.key === "products.distribute").pop();
  // Opened with no product (products.add pushes it bare when the engine asks): the add flow's own.
  const found = open ? productFor(productIdOf(open.params) || A?.distribProduct?.id, app.products, A?.distribProduct) : null;
  // Not dist.use() here: this host would draw again each time its own engine answers, without end.
  const [held, setHeld] = useState(false);
  const hold = useCallback((on) => { setHeld(on); onHeld(on); }, [onHeld]);
  // While held, the engine keeps its product even when the screen is gone (a batch on its way finishes).
  const last = useRef(null);
  if (held && last.current && (!found || found.id !== last.current.id)) { /* keep the batch's own product */ }
  else last.current = found;
  const product = last.current;
  useEffect(() => () => onHeld(false), [onHeld]);
  // The two hosts mount in no fixed order: nothing starts before AdminView's engine (P19's AdminHost) has answered
  // once. After that a batch on its way keeps going even if AdminHost is gone (another tab, nothing of its own held).
  const adminSeen = useRef(false); if (A) adminSeen.current = true;
  if (!adminSeen.current) return null;
  return product ? <dist.Host key={product.id} product={product} onHeld={hold} /> : null;
}
