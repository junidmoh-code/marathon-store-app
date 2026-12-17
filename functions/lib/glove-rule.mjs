/**
 * THE NEW-GLOVE RULE (Junid, 17 Dec 2026, S92-GLOVE): many staff photos show the product held in a worn black knitted
 * glove with a hole at a fingertip. Wherever a gloved hand stays in the photo, the glove must come out brand new.
 * The glove only: no glove is ever added, the hand and grip stay, and the product (watch, box, jewellery, logo, dial,
 * text, colour) is never touched. Sent as its own text part right after the crisp line on every generation path
 * (Marathon full + split + style kits, Concrete), so every other word of every prompt stays exactly as it was.
 * (A separate file: frame-headroom.mjs is byte-pinned against marathon-photo-service.)
 */
export const GLOVE_PROMPT_LINE = "GLOVE RULE: if a hand in a black knitted glove still appears in the finished photo, show that glove as brand new: the same black knit, clean and fully intact, with no holes (none at any fingertip or the thumb), no skin showing through, no loose threads, pulls, fluff, lint or stains. Repair the glove only: keep the same hand position and grip, never cover any more of the product than the original photo does, and never change the product itself (watch, box, jewellery, logo, dial, text, colour). This rule never keeps a hand that the other instructions remove, and never adds a hand or a glove: if the original photo has no glove, there is none. It overrides any reference photo that shows a worn or holed glove.";
