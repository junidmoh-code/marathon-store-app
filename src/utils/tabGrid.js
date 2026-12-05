// ─── WAREHOUSE TAB ROW ON A PHONE (Junid, 5 Dec 2026 17:50) ──────────────────
// Up to four tabs share one row. Five or more (Hub 3: Order Queue, CR Orders,
// Display Refills, Layby, Marathon) did not fit a phone — Marathon was cut off
// at the right edge with its badge half hidden — so they go on two rows: the
// top row gets the larger half, and each row's tabs share its width equally.
// Returned as a grid: `cols` columns, and the column span of each tab in order.
const gcd = (a, b) => (b ? gcd(b, a % b) : a);
export function tabGrid(n) {
  if (n <= 4) return { cols: Math.max(n, 1), spans: Array(n).fill(1), rows: 1 };
  const top = Math.ceil(n / 2), bottom = n - top;
  const cols = (top * bottom) / gcd(top, bottom);
  return { cols, spans: [...Array(top).fill(cols / top), ...Array(bottom).fill(cols / bottom)], rows: 2 };
}
