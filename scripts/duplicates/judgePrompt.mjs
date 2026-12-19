// [S127-DUPLICATES] The judge's wording. PLACEHOLDERS — S127 replaces SYSTEM_PROMPT and QUESTION.
// Pure: constants + a builder. The builder's structure (what facts go in, block order) is the contract judge.mjs relies on.

export const SYSTEM_PROMPT = `PLACEHOLDER (S127 will replace this wording).
You compare two product photos from a shoe and clothing shop's catalogue and decide whether they show the SAME product
(same item, same colourway) or DIFFERENT products. Answer with one JSON object and nothing else.`;

export const QUESTION = `PLACEHOLDER (S127 will replace this wording).
Are Product A and Product B the same product? Reply with ONE JSON object and nothing else:
{"verdict":"same"|"different"|"unsure","confidence":0..1,"reason":"<= 25 words"}`;

const MAX_ALIASES = 5;
const clean = (v) => (v == null || v === "" ? "—" : String(v).replace(/\s+/g, " ").trim());

/**
 * The facts block for one product. a = { name, brand, category, codes: string[], aliases: string[], price }.
 * codes = every style code it answers to; aliases = label aliases (max 5). Pure.
 */
export function factsText(label, a = {}) {
  const codes = (a.codes || []).filter(Boolean);
  const aliases = (a.aliases || []).filter(Boolean).slice(0, MAX_ALIASES);
  return [
    `${label}`,
    `Name: ${clean(a.name)}`,
    `Brand: ${clean(a.brand)}`,
    `Category: ${clean(a.category)}`,
    `Style code(s): ${codes.length ? codes.join(", ") : "—"}`,
    `Label aliases: ${aliases.length ? aliases.join(" | ") : "—"}`,
    `Price: ${a.price == null || a.price === "" ? "—" : `R${a.price}`}`,
  ].join("\n");
}

/**
 * The user message content blocks: [text A, image A, text B, image B, question].
 * imgA / imgB are base64 JPEG strings (no data: prefix).
 */
export function buildJudgeContent({ a, b, imgA, imgB }) {
  const image = (data) => ({ type: "image", source: { type: "base64", media_type: "image/jpeg", data } });
  return [
    { type: "text", text: factsText("Product A", a) },
    image(imgA),
    { type: "text", text: factsText("Product B", b) },
    image(imgB),
    { type: "text", text: QUESTION },
  ];
}
