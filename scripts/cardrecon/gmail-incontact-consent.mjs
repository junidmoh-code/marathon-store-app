#!/usr/bin/env node
// One-time consent for the read-only inContact mailbox reader.
//   node gmail-incontact-consent.mjs --client <oauth-desktop-client.json> \
//     --account gunidmoh@gmail.com --out ~/.config/marathon/gunidmoh-gmail-readonly.json [--open]
// Scope: gmail.readonly ONLY. Prints the auth URL, catches the code on a
// loopback port (PKCE), checks the mailbox and the granted scope, writes the
// token file mode 0600. The token itself is never printed.
import { createServer } from "node:http";
import { createHash, randomBytes } from "node:crypto";
import { readFileSync, writeFileSync, mkdirSync, chmodSync, renameSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { homedir } from "node:os";
import { spawn } from "node:child_process";
import { GMAIL_READONLY_SCOPE, TOKEN_URL } from "./gmailReadonly.mjs";

const args = process.argv.slice(2);
const opt = (n) => { const i = args.indexOf(`--${n}`); return i >= 0 ? args[i + 1] : undefined; };
const expand = (p) => resolve(String(p).replace(/^~(?=\/)/, homedir()));
const b64u = (b) => Buffer.from(b).toString("base64url");

async function main() {
  const clientPath = opt("client"), account = String(opt("account") || "").trim().toLowerCase(), out = opt("out");
  if (!clientPath || !account || !out) throw new Error("usage: --client <file> --account <email> --out <file> [--open]");
  const raw = JSON.parse(readFileSync(expand(clientPath), "utf8"));
  const c = raw.installed || raw.web || raw;
  if (!c.client_id || !c.client_secret) throw new Error("the client file has no client_id / client_secret");

  const verifier = b64u(randomBytes(32));
  const challenge = b64u(createHash("sha256").update(verifier).digest());
  const state = b64u(randomBytes(16));

  let done;
  const codePromise = new Promise((res, rej) => { done = { res, rej }; });
  const server = createServer((req, rsp) => {
    const u = new URL(req.url, "http://127.0.0.1");
    if (u.pathname !== "/") { rsp.writeHead(404).end(); return; }
    if (u.searchParams.get("state") !== state) { rsp.writeHead(400).end("state mismatch"); return; }
    const code = u.searchParams.get("code");
    rsp.writeHead(200, { "content-type": "text/plain" }).end(code ? "Done. You can close this tab." : "Consent was not given.");
    code ? done.res(code) : done.rej(new Error("consent was not given"));
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  const redirect = `http://127.0.0.1:${server.address().port}/`;
  const url = "https://accounts.google.com/o/oauth2/v2/auth?" + new URLSearchParams({
    client_id: c.client_id, redirect_uri: redirect, response_type: "code", scope: GMAIL_READONLY_SCOPE,
    access_type: "offline", prompt: "consent", code_challenge: challenge, code_challenge_method: "S256", state,
    login_hint: account,
  });
  console.log(`Open this URL and sign in as ${account}:\n${url}`);
  if (args.includes("--open")) spawn("open", [url], { stdio: "ignore", detached: true }).unref();

  let timer;
  try {
    const code = await Promise.race([codePromise, new Promise((_, rej) => { timer = setTimeout(() => rej(new Error("timed out waiting for consent")), 10 * 60000); })]);
    clearTimeout(timer);
    const res = await fetch(TOKEN_URL, { signal: AbortSignal.timeout(15000),
      method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ code, client_id: c.client_id, client_secret: c.client_secret, redirect_uri: redirect, grant_type: "authorization_code", code_verifier: verifier }).toString(),
    });
    if (!res.ok) throw new Error(`token exchange failed (HTTP ${res.status})`);
    const t = await res.json();
    const scopes = String(t.scope || "").split(/\s+/).filter(Boolean);
    if (scopes.length !== 1 || scopes[0] !== GMAIL_READONLY_SCOPE) throw new Error("the granted scope is not gmail.readonly only; nothing saved");
    if (!t.refresh_token || !t.access_token) throw new Error("no refresh token returned; nothing saved");
    const pr = await fetch("https://gmail.googleapis.com/gmail/v1/users/me/profile", { signal: AbortSignal.timeout(15000), headers: { authorization: `Bearer ${t.access_token}` } });
    if (!pr.ok) throw new Error(`profile check failed (HTTP ${pr.status})`);
    const email = String((await pr.json()).emailAddress || "").trim().toLowerCase();
    if (email !== account) throw new Error("signed in as a different mailbox than --account; nothing saved");
    const file = expand(out);
    mkdirSync(dirname(file), { recursive: true, mode: 0o700 });
    // Written to a fresh 0600 temp file, then renamed: never world-readable, even for a moment.
    const tmp = `${file}.tmp-${process.pid}`;
    writeFileSync(tmp, JSON.stringify({ client_id: c.client_id, client_secret: c.client_secret, refresh_token: t.refresh_token, account }), { mode: 0o600, flag: "wx" });
    chmodSync(tmp, 0o600);
    renameSync(tmp, file);
    console.log(`saved token for ${account}`);
  } finally { clearTimeout(timer); server.close(); }
}
main().catch((e) => { console.error(`consent failed: ${e.message}`); process.exit(1); });
