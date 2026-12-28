// The checkers' name and PIN, from the private file on Junid's Mac (never in the repo): {"username": "...", "pin": "4 digits"}.
//   node mobile-sky/checkers/door.mjs    prints "salt.hash" for the build, never the values. No file: prints nothing, exit 3.
// CHECKERS_FILE names another file (the tests' own made-up values).
import { existsSync, readFileSync, statSync } from "node:fs"; import { randomBytes } from "node:crypto"; import { homedir } from "node:os"; import { pathToFileURL } from "node:url";
import { doorHash } from "../../src/checkers/open.js";
export const FILE = process.env.CHECKERS_FILE || `${homedir()}/.marathon-sky-app/checkers.json`;
export function readDoor(file = FILE) {
  if (statSync(file).mode & 0o077) throw new Error(`${file}: others can read it; chmod 600`);
  let d; try { d = JSON.parse(readFileSync(file, "utf8")); } catch { throw new Error(`${file}: not readable as JSON`); }
  if (!/^[a-z0-9_.-]{3,}$/.test(d?.username) || !/^\d{4}$/.test(d?.pin)) throw new Error(`${file}: wants a small-letter username and a 4-digit pin`);
  return d;
}
if (import.meta.url === pathToFileURL(process.argv[1] || "").href) {
  if (!existsSync(FILE)) process.exit(3);
  const { username, pin } = readDoor(), salt = randomBytes(16).toString("hex"); console.log(`${salt}.${doorHash(username, pin, salt)}`);
}
