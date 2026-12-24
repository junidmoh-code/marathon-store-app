// ─── ONE PRODUCT LABEL (name · price · barcode) ───────────────────────────────
// The label Print Labels prints, shared so the Display check prints the SAME
// label through the SAME printer path (ensureBarcode · connectTransport ·
// printLabels). No second printer code.
import { ensureBarcode } from "./barcodeStore";
import { connectTransport, printLabels, defaultTransportId } from "./printers";

export const RANDS = (v) =>
  v == null || v === "" || isNaN(Number(v)) ? "" : `R${Number(v).toLocaleString("en-ZA")}`;

/** The print item Print Labels sends for one product. */
export const productLabelItem = (product, code, count = 1) =>
  ({ code, productName: product.name, price: RANDS(product.retailPrice), count });

/**
 * Open the printer NOW — call this synchronously inside the tap, so the Web
 * Bluetooth picker keeps its user gesture — and get back `print(product)`,
 * which resolves with printLabels' result or rejects with the reason. A
 * connection that is never used (the write it waited on failed) is harmless.
 */
// One label job at a time (CodeRabbit #1139): two quick taps must not
// interleave two rasters on the same Bluetooth characteristic. A failed job
// does not block the next.
let chain = Promise.resolve();

export function startLabelPrint(transport = defaultTransportId()) {
  const connP = connectTransport(transport);
  connP.catch(() => {});
  return (product) => {
    // The barcode is prepared OUTSIDE the queue (CodeRabbit #1140): its index
    // write can wait on the network, and must never hold another label.
    const codeP = ensureBarcode(product.id, null);
    // Only the PRINT is queued: a slow barcode waits on its own, and the label
    // behind it prints as soon as its own code is ready (review of #1141).
    return codeP.then(async ({ code }) => {
      const conn = await connP;
      const job = chain.then(async () => {
        const res = await printLabels({ items: [productLabelItem(product, code)], transport, conn });
        if (!res?.ok) throw new Error(res?.error || "the printer did not answer");
        return res;
      });
      chain = job.catch(() => {});
      return job;
    });
  };
}
