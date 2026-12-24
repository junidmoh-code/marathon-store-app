// The opening-stock arithmetic of the Add Product form, on its own so the
// server-side save (functions/createProduct) runs the SAME two functions the
// form does. No React here; SizeQtyBoxes.jsx re-exports both.

// The [size, qty] pairs that should become `received` movements: positive
// integers only. An explicit 0 is a valid, recorded ANSWER but not a movement —
// there is nothing to receive.
export function receiveEntries(sizes, values) {
  return sizes
    .map((s) => [s, parseInt(values[s], 10)])
    .filter(([, n]) => Number.isFinite(n) && n > 0);
}

// The sizes the operator EXPLICITLY marked as zero (typed "0", not left
// blank). A selected size at 0 still declares "we carry this size here" —
// its cell is seeded at qty 0 so the form's "enter 0 — it still saves"
// promise is actually true, and the refill engine (which reads cell PRESENCE
// as carried) learns about the size. Blank stays blank: nothing is written.
export function zeroEntries(sizes, values) {
  return sizes.filter((s) => {
    const raw = values[s];
    if (raw == null || String(raw).trim() === "") return false;
    // Number(), not parseInt: "0.5" and "0abc" must NOT truncate to a seeded
    // zero — only an exact 0 declares "carried, none received".
    const n = Number(String(raw).trim());
    return n === 0;
  });
}
