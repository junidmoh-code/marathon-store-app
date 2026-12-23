// Reading and writing numbers for NumberField (S145-REDESIGN). Pure, tested on its own.
// Empty is null, never 0. What cannot be read is refused, never guessed.
const SPACES = /[\s\u00a0\u202f']/g;
const LIMIT = 999999999;

/** Text → { ok, value }. value is null for empty or a start such as "-". money: at most two decimals; else whole numbers only.
 *  Reads "1 234,50", "1,234.50", "R 99" (pasted) and "12." (still typing). */
export function parseNumber(text, { money = false, negative = false } = {}) {
  let t = String(text ?? "").replace(SPACES, "").replace(/^(-?)R/i, "$1");
  if (t === "") return { ok: true, value: null };
  if (t === "-") return { ok: negative, value: null };
  const comma = t.lastIndexOf(","), dot = t.lastIndexOf(".");
  if (comma >= 0 && dot >= 0) {
    const dec = comma > dot ? "," : ".", grp = dec === "," ? "." : ","; const [a, b, more] = t.split(dec);
    if (more !== undefined || !grouped(a, grp)) return { ok: false, value: null };
    t = `${a.split(grp).join("")}.${b}`;
  } else if (comma >= 0) {
    if (grouped(t, ",")) t = t.split(",").join("");                    // 1,234 is a thousand: money has two decimals, not three
    else if (t.split(",").length === 2) t = t.replace(",", "."); else return { ok: false, value: null };
  }
  if (!(money ? /^-?(\d+\.?\d{0,2}|\.\d{0,2})$/ : /^-?\d+$/).test(t)) return { ok: false, value: null };
  if (t.startsWith("-") && !negative) return { ok: false, value: null };
  if (/^-?\.?$/.test(t)) return { ok: true, value: null };
  const n = Number(t); if (!Number.isFinite(n) || Math.abs(n) > LIMIT) return { ok: false, value: null };
  return { ok: true, value: money ? Math.round(n * 100) / 100 : n + 0 };
}
const grouped = (s, sep) => new RegExp(`^-?\\d{1,3}(\\${sep}\\d{3})+$`).test(s) || (/^-?\d+$/.test(s));

/** What the field shows for a value: "" for empty, two decimals for money. */
export const numberText = (v, { money = false } = {}) => (v == null || v === "" || !Number.isFinite(Number(v)) ? "" : money ? Number(v).toFixed(2) : String(Number(v)));

/** One change in the field → { text, value }, or null when it is refused (the field then stays as it was).
 *  A key typed one at a time: a comma is the decimal point, so "1,23" can never turn into a thousand. */
export function editNumber(next, prev, opts = {}) {
  const typed = Math.abs(next.length - prev.length) <= 1; const text = typed ? next.replace(",", ".") : next;
  const r = parseNumber(text, opts); if (!r.ok) return null;
  if (typed) return { text, value: r.value };
  return { text: r.value == null ? "" : /[.,]\d{1,2}$/.test(next) && opts.money ? numberText(r.value, opts) : String(r.value), value: r.value };
}
/** One press on the stepper. From empty, plus starts at the first number above zero and minus says "none". */
export function stepNumber(value, dir, { step = 1, min = 0, max = LIMIT, money = false } = {}) {
  const from = value == null ? (dir > 0 ? 0 : step) : value; const n = from + dir * step;
  return Math.min(max, Math.max(min, money ? Math.round(n * 100) / 100 : n));
}
/** What to say about a number outside its limits; null when it is fine or empty. */
export const numberError = (v, { min, max, money } = {}) => (v == null ? null : min != null && v < min ? `At least ${numberText(min, { money })}` : max != null && v > max ? `At most ${numberText(max, { money })}` : null);
