// P02-displaychecks, more screens (S145T-TEST): the camera cover, and a website order on Today (its line is put into the made-up data).
const dc = { as: "super", role: "display_checks" };
const website = async (p) => { await p.evaluate(() => window.__qa.set("displayChecks_active/marathon-pe/qa-web-1", { checkId: "qa-web-1", dedupeKey: "qa-web-1", kind: "online_pick", status: "open", productId: "qa-web-p", productName: "Made Up Tee", size: "M", qty: 1, orderNumber: 1768, ref: "#1768", createdAt: Date.now() - 12 * 60000, store: "marathon-pe" })); await p.wait(900); };

export const screens = [
  { name: "checks-scan", ...dc, go: async (p) => { await p.say(".nx-seg__b", "Availability"); await p.tap("[data-act=scan]"); await p.wait(900); } },
  { name: "checks-website", ...dc, go: website, may: "[data-glide]", steps: [
    { name: "not found asks once more", do: (p) => p.tap("[data-act=notfound]") },
  ] },
];
