// ── THE PRODUCT'S LABEL NUMBER, FROM THE MAC (Junid, 17 Dec 2026) ───────────────────────────────────────────────────
// The same number Print Labels prints: ensureBarcode(productId, null) in src/components/stock/barcodeStore.js, whose
// steps these are, run with the Admin SDK instead of the browser's:
//   1. /products/{id}/barcodes/_ already holds one → that one, always;
//   2. else the next number from the ONE shared counter (/products_meta.lastBarcode), in a transaction;
//   3. claim the slot in a transaction that never overwrites: if a label printer or another channel got there first, its
//      number is used and ours is a gap in the sequence;
//   4. the /barcodes/{code} reverse index, create-only.
// So two channels, a retry, or the app printing at the same moment can never give one product two numbers, and the counter
// never gives two products the same one. Never a per-size code, the SKU, or the maker's printed barcode.
// marathon-group-poster carries a byte-for-byte copy (src/photonumber/): change both together.

const SLOT = "_"; // barcodeSizeKey(null)
export const isLabelCode = (v) => typeof v === "string" && /^\d{8}$/.test(v);
const MAX = 99999999;

async function index(db, code, pid, at) {
  // Best effort, as in the app: without it only a till scan of the label is affected, and the next call writes it.
  try { await db.ref(`barcodes/${code}`).transaction((cur) => (cur === null ? { productId: pid, at } : undefined)); } catch { /* healed next time */ }
}

/** → { code: "00041487", minted }. mint: false only reads (null when there is none). Throws when it cannot be had. */
export async function ensureLabelCode(db, pid, { mint = true, now = () => new Date().toISOString() } = {}) {
  if (typeof pid !== "string" || !pid || /[.#$/[\]]/.test(pid)) throw new Error("not a product id");
  const slot = db.ref(`products/${pid}/barcodes/${SLOT}`);
  const have = (await slot.once("value")).val();
  if (isLabelCode(have)) return { code: have, minted: false };
  if (!mint) return null;
  // Never a number for a record that is not there (a deleted or merged-away product would come back as a stub).
  const [name, merged] = await Promise.all(["name", "mergedInto"].map((f) => db.ref(`products/${pid}/${f}`).once("value").then((s) => s.val())));
  if (!name || merged) throw new Error(merged ? "the product was merged into another" : "the product does not exist");
  const counter = await db.ref("products_meta/lastBarcode").transaction((cur) => {
    const next = (typeof cur === "number" ? cur : 0) + 1;
    return next > MAX ? undefined : next;
  });
  const n = counter.snapshot.val();
  if (!counter.committed || !Number.isInteger(n) || n < 1) throw new Error("the label number counter gave no number");
  const fresh = String(n).padStart(8, "0");
  const claim = await slot.transaction((cur) => (isLabelCode(cur) ? undefined : fresh));
  const code = claim.snapshot.val();
  if (!isLabelCode(code)) throw new Error("the label number could not be saved");
  await index(db, code, pid, now());
  return { code, minted: code === fresh && claim.committed };
}
