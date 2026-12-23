// P27-customers: Customers, one customer, Group Broadcast.
// Never pressed: any send. Not "Send to N Customers", not "Send Broadcast", not "Confirm & Send", not "Add" (media
// upload), and not a marketing switch (a write). Those are proven on the fakes by writes/P27-customers.mjs only.
const you = (p) => p.tap(".nx-tab[data-tab=you],.nx-side__i[data-tab=you]");
const customers = async (p) => { await you(p); await p.tap("[data-to='you.customers']"); };
// In the made-up-data build the one write switch turns the send buttons on, so the "answer" and "select" checks, which tap one control of each
// kind, are skipped on every screen: they could reach a send or the marketing switch, even if only on the fakes.
const owner = { as: "super", skip: ["answer", "select"] };

export const screens = [
  { name: "customers", ...owner, store: { "tabState:customers": "insights" }, go: customers, steps: [
    { name: "this month", do: (p) => p.say("This Month", { in: ".nx-seg" }) },
    { name: "all time", do: (p) => p.say("All Time", { in: ".nx-seg" }) },
    { name: "list", do: (p) => p.say("List", { in: ".nx-seg" }) },
    { name: "typing a name", do: (p) => p.type(".nx-search input", "a"), may: "[data-customer], .nx-state" },
    { name: "broadcast", do: (p) => p.say("Broadcast", { in: ".nx-seg" }) },
    { name: "typing a message", do: (p) => p.type("[data-testid=customer-broadcast] textarea", "Made-up words") },
    { name: "insights", do: (p) => p.say("Insights", { in: ".nx-seg" }) },
  ] },
  { name: "customer", ...owner, store: { "tabState:customers": "insights" },
    go: async (p) => { await customers(p); await p.tap("[data-act=drill]"); } },
  { name: "group-broadcast", ...owner, go: async (p) => { await you(p); await p.tap("[data-to='you.broadcast']"); }, steps: [
    { name: "a group is chosen", do: (p) => p.tap("[data-group=g0]") },
    { name: "typing a caption", do: (p) => p.type("[data-testid=group-broadcast] textarea", "Made-up caption") },
    { name: "refresh groups", do: (p) => p.tap("[data-act=refresh-groups]"), may: "[data-group], [role=status]" },
  ] },
];
