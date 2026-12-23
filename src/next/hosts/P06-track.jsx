// ─── TRACK AN ORDER: THE OLD SCREEN'S OWN LOGIC (P06-track) ─────────────────
// useTrackEngine is CustomerView's first part, moved out of App.jsx word for word
// (scripts/diag/newapp/lift/P06-track.json). It is given what App gives it today:
// the shared order list and this device's shop. Mounted only while Track an Order
// is open in the tab in front, so its one read (the typed number, orders/{key})
// and its 10-second clock run only then, as on today's screen.
import { createHost } from "../engine";
import { useTrackEngine } from "../../engine/track";

const track = createHost(({ app, onExit }) => useTrackEngine({ orders: app.sharedOrders, shop: app.myShop, onExit }));
export const TrackHost = track.Host, useTrack = track.use;
