// ─── THE STORES' CHECKERS (phone builds only; mobile-sky/checkers/README.md) ──
// The person who checks the app for Apple or Google gets a name and PIN that open the app on made-up data that is inside
// the build (/checkers/index.html). It is no staff account and nothing is asked of the server for it.
//
// Name and PIN are not in the code: they are in a private file on Junid's Mac. mobile-sky/scripts/build-web.sh hands the build
// only a salted hash of the two together, __SKY_CHECKERS__ = "salt.hash". It is "" in every other build, and then the lines in
// Login.jsx and this file are not in the build at all. This file is fetched only after a sign-in was typed.
import { sha256Hex } from "../components/shopify/sha256.js";   // plain code: the iPhone app's own address may not offer crypto.subtle

export const CHECKERS_MARK = "marathon.checkers";
export const CHECKERS_PAGE = "/checkers/index.html";
const ROUNDS = 5000;   // slow to guess, not felt by a person

export function doorHash(username, pin, salt) {
  let h = `${salt}|${String(username).trim().toLowerCase()}|${pin}`; const enc = new TextEncoder();
  for (let i = 0; i < ROUNDS; i++) h = sha256Hex(enc.encode(`${salt}|${h}`));
  return h;
}

/** The sign-in screen is connected to the live database, as always. Once the checkers' pair is accepted that ends at once, not only when the page has closed. */
async function cutLive() { const [{ goOffline }, { database }] = await Promise.all([import("firebase/database"), import("../firebase")]); goOffline(database); }

/** The checkers' name and PIN: true, the live connection is cut, and a full change of page. Anything else: false, an ordinary sign-in; nothing is cut. */
export function openCheckers(username, pin, door, win = window) {
  if (!/\bMarathonSkyApp\//.test(globalThis.navigator?.userAgent || "")) return false;
  const [salt, hash] = String(door).split("."); if (!salt || !hash || doorHash(username, pin, salt) !== hash) return false;
  return cutLive().catch(() => {}).then(() => {       // both parts are in memory already, so nothing is waited for; and if it fails, the change of page ends the connection
    win.sessionStorage.setItem(CHECKERS_MARK, "1");   // the page wants this mark; it ends with the app
    win.location.replace(CHECKERS_PAGE);              // replace: the phone's Back cannot return to it
    return true;
  });
}
