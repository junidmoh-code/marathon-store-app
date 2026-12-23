// P30-network: Website Orders, Network, Shipping, Offline Copies, TV Ads. Made-up data only.
// These screens save network, shipping, website-order, mirror and TV settings. Over made-up data their switches,
// segments and capsules are live (P30-network-bits.jsx), so the checks that TAP ("select", "answer") are skipped
// on every one of them: the sweep only holds controls without triggering them, opens, scrolls and types.
// Nothing here can reach a save.
const NO_TAPS = ["select", "answer"];
const tab = (key) => (p) => p.tap(`.nx-tab[data-tab=${key}],.nx-side__i[data-tab=${key}]`);
const open = (key, words) => async (p) => { await tab(key)(p); await p.say(".nx-row", words); };

export const screens = [
  { name: "p30-website-orders", as: "super", go: open("orders", "Website Orders"), skip: NO_TAPS },
  { name: "p30-network", as: "super", go: open("you", "Network"), skip: NO_TAPS },
  { name: "p30-shipping", as: "super", go: open("you", "Shipping"), skip: NO_TAPS,
    steps: [{ name: "typing an order number (a read only)", do: (p) => p.type('[data-act="order ref"]', "WEB10") }] },
  { name: "p30-offline-copies", as: "super", go: open("you", "Offline Copies"), skip: NO_TAPS },
  { name: "p30-tv-ads", as: "super", go: open("you", "TV Ads"), skip: NO_TAPS },
];
