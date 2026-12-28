// Firebase set()/update()/push() THROW synchronously when any value is
// `undefined` ("value argument contains undefined in property …"). A website
// order has no customerPhone, so an insights row built from it carried
// customerPhone: undefined and the throw escaped into a red banner on staff
// screens (Junid, 26 Nov 2026). This drops every undefined value, at any depth,
// and leaves null (a real "no value") alone. Pure.
export function withoutUndefined(value) {
  if (Array.isArray(value)) return value.map((v) => (v === undefined ? null : withoutUndefined(v)));
  if (!value || typeof value !== "object" || Object.getPrototypeOf(value) !== Object.prototype) return value;
  const out = {};
  for (const [k, v] of Object.entries(value)) if (v !== undefined) out[k] = withoutUndefined(v);
  return out;
}

/** "Script error." with no file and no error: something outside this app (iPhone Safari's own Share sheet, 5 of 5 times, 28 Dec 2026). It says nothing anyone can use. */
export function isForeignScriptError(e) {
  return /^script error\.?$/i.test(String(e?.message ?? "").trim()) && !e?.filename && !e?.error;
}

// A Firebase write-argument error (undefined value, bad key) is a code bug to
// log quietly, never a banner a cashier or picker has to read (main.jsx).
export function isFirebaseArgumentError(msg) {
  // Only the undefined-value case (the one withoutUndefined exists for). NaN,
  // bad keys and functions are other bugs and keep their banner.
  return /argument contains undefined in property/i.test(String(msg ?? ""));
}
