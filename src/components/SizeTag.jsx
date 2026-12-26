// Styled clothing-size render: a big CAPITAL letter with a small raised number
// (e.g. M with a small 32). For plain-text contexts (receipts, printed labels,
// template strings) use formatSize() instead, which returns "M-32".
//
// DISPLAY ONLY — pass the RAW stored size ("M"); the raw value still keys stock/
// barcodes/orders. Footwear numbers and unknowns render unchanged.
import { formatSize } from "../utils/sizeLabel";

export function SizeTag({ size, style, item }) {
  if (size == null || size === "") return null;
  if (size === "_") return <span style={style}>One size</span>;   // the stored key of a one-size product, in words (as the order slip prints it)
  const label = String(formatSize(size, item));
  const m = label.match(/^(\d*[A-Za-z]+)-(\d+)$/); // "M-32" / "4XL-42" (clothing) → letter + number
  if (!m) return <span style={style}>{label}</span>; // footwear / unchanged
  return (
    <span style={style}>
      {m[1]}
      <span style={{ fontSize: "0.6em", fontWeight: 700, verticalAlign: "top", marginLeft: 1, letterSpacing: 0 }}>{m[2]}</span>
    </span>
  );
}
