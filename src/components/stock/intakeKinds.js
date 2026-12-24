// ─── S67: WHICH NEW PRODUCTS THE INTAKE POP-UP DISTRIBUTES (Junid, 11 Dec 2026) ──
// A new sneaker or clothing item saved with stock at Central is distributed by
// the intake pop-up (IntakeRefillSheet ← functions/lib/intake-autosolve.cjs):
// Marathon first, then Concrete, then the hub takes what is left. For those the
// old Initial Distribution Wizard ("Start Distribution") no longer opens after
// the save — Junid: "Remove the old Start distribution step entirely". Every
// other category keeps the wizard. Twin of the server's isSneaker /
// isClothingProduct (intake-autosolve.cjs), pinned by test.
export const isIntakeSneaker = (p) => !!p && p.category === "Footwear" && p.productType !== "clothing";
// S66 (Junid, 15 Dec 2026 12:42): EVERY non-sneaker category opens the pop-up —
// a perfume (category "Perfume", no productType) and an iPhone were skipped and
// fell back to the old wizard. Any category, including one added later.
export const isIntakeClothing = (p) => !!p && !isIntakeSneaker(p) && ((typeof p.category === "string" && p.category.trim() !== "") || p.productType === "clothing");
export const intakeDistributes = (p) => isIntakeSneaker(p) || isIntakeClothing(p);
