// P30-network: the owner's Network, Shipping, Offline Copies and Website Orders, and the TV screens
// (lines A148-A151 C201 C202 C204 C208 C209 C240 C268-C270).
import { screen } from "../lazy";

const host = (name) => screen(() => import("../hosts/P30-network.jsx"), name);
export default {
  screens: {
    "orders.online": screen(() => import("../screens/P30-network-online.jsx"), "WebsiteOrders"),
    "you.network": screen(() => import("../screens/P30-network.jsx"), "NetworkSettings"),
    "you.shipping": screen(() => import("../screens/P30-network-shipping.jsx"), "ShippingSettings"),
    "you.mirror": screen(() => import("../screens/P30-network-mirror.jsx"), "MirrorFleet"),
    "you.screens": screen(() => import("../screens/P30-network-tv.jsx"), "TvScreens"),
  },
  hosts: [
    { for: /^orders\.online$/, Host: host("OnlineOrdersHost") },
    { for: /^you\.network$/, Host: host("NetworkHost") },
    { for: /^you\.shipping$/, Host: host("ShippingHost") },
    { for: /^you\.mirror$/, Host: host("MirrorHost") },
    { for: /^you\.screens$/, Host: host("ScreensHost") },
  ],
};
