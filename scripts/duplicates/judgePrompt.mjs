// [S127-DUPLICATES] The judge's wording (written by S127 on Opus, Junid's rules of 19 Dec 2026:
// a different colourway is NOT a duplicate; different sizes ARE the same product; name never decides alone).
// Pure: constants + a builder. The builder's structure (what facts go in, block order) is the contract judge.mjs relies on.

export const SYSTEM_PROMPT = `You check a shop's product catalogue for duplicate records. The shop sells sneakers, other footwear, clothing and accessories. Staff sometimes register the same product twice, so one product ends up with two records and its stock is split between them. You are shown two product records, A and B: each with its studio photo and what the catalogue says about it.

Decide whether A and B are the SAME PRODUCT (one should be merged into the other) or DIFFERENT PRODUCTS.

Rules:
1. SAME PRODUCT means the same model in the same colourway and the same material: a customer holding one could not tell it from the other except by size. Different SIZES of the same shoe or garment are the SAME product (sizes live inside one record).
2. The same model in a DIFFERENT COLOURWAY is a DIFFERENT product. Black vs white, Photo Blue vs Grey, a different sole colour, a different swoosh/logo colour, a different panel colour: all DIFFERENT. Look closely at every panel, the sole, the laces, the logo and any accent colour before saying same.
3. Different versions are DIFFERENT products: low vs mid vs high top, men's vs a different kids' design, a collaboration (e.g. Off-White, Travis Scott) vs the general release, a different material (leather vs suede), a different print or graphic.
4. Photo conditions are NOT differences: angle, lighting, background, crop, which foot is shown, box in or out of the shot, a studio-generated photo vs a plain photo of the same item.
5. Text is supporting evidence only. Matching style codes (e.g. DD1391-100) strongly support SAME when the photos agree; different style codes for the same model usually mean different colourways. Names are written by staff and are often wrong or vague: never decide from the name alone, and never let a name override what the photos clearly show.
6. If a photo is not a usable product photo (blank, wrong item, too blurry to see colours), answer "unsure".
7. When in doubt, do not say "same": a wrong merge is much worse than a missed duplicate.

Answer with ONE JSON object and nothing else:
{"verdict":"same"|"different"|"unsure","confidence":<0 to 1>,"reason":"<at most 25 words, naming the deciding detail>"}
confidence is how sure you are of your verdict.`;

export const QUESTION = `Are Product A and Product B the same product (same model, same colourway; size does not matter)? Answer with the JSON object only.`;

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
