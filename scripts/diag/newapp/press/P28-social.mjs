// P28-social: the Social screens. Made-up data only.
// SAFETY (lead, 23 Dec): no step taps Generate (paid), Approve, Post Now or anything that publishes.
// The press check only holds a control and lets go outside it; where a screen shows one of those
// buttons, "press", "select" and "answer" are skipped on every screen so the sweep cannot reach them.
const you = async (p) => { await p.tap(".nx-tab[data-tab=you],.nx-side__i[data-tab=you]"); await p.tap("[data-to='you.social']"); };
const seg = (name) => async (p) => { await you(p); await p.say(".nx-seg__b", name); };
const NEVER = ["press", "select", "answer"];   // on every screen (review, 23 Dec)

export const screens = [
  { name: "social-queue", as: "super", go: you, skip: NEVER, steps: [
    { name: "the filter menu opens", do: (p) => p.tap("button[aria-label=Show]") },
  ] },
  { name: "social-post", as: "super", go: async (p) => { await you(p); await p.tap("[data-act=open-post]"); }, skip: NEVER, steps: [
    { name: "typing a caption", do: (p) => p.type(".nx-sheet textarea", " More") },
  ] },
  { name: "social-album", as: "super", go: seg("Album"), skip: NEVER, steps: [
    { name: "a picture opens", do: (p) => p.tap("[data-act=album-open]") },
  ] },
  { name: "social-generate", as: "super", go: seg("Generate"), skip: NEVER },
  { name: "social-styles", as: "super", go: seg("Styles"), skip: NEVER, steps: [
    { name: "typing a note", do: (p) => p.type(".nx-field input", "Warm") },
    { name: "a reference opens", do: (p) => p.tap("[data-act=ref-open]") },
  ] },
  { name: "social-settings", as: "super", go: async (p) => { await you(p); await p.tap("[data-to='you.social.settings']"); }, skip: NEVER, steps: [
    { name: "a time is added", do: (p) => p.tap("[data-act=add-photos]"), may: ".nx-group" },
  ] },
];
