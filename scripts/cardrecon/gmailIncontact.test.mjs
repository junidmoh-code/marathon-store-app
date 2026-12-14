// Read-only Gmail reader for the inContact mailbox. ALL VALUES ARE STAND-INS.
import { describe, it, expect } from "vitest";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createGmailReader, runGmailPass, loadSeen, saveSeen, forgetSeenByKey, GMAIL_READONLY_SCOPE, TOKEN_URL } from "./gmailReadonly.mjs";
import { eftMessageKey } from "./eftCore.mjs";

const TOKEN = { client_id: "cid", client_secret: "sec", refresh_token: "rt", account: "box@example.com" };
const RFC = "From: inContact@fnb.co.za\r\nSubject: A Sample R1.00\r\n\r\nbody ~~?? ok";

function fakeFetch({ scope = GMAIL_READONLY_SCOPE, email = "box@example.com", ids = ["aa11bb", "cc22dd"], fail = false } = {}) {
  const calls = [];
  const f = async (url, init = {}) => {
    calls.push({ url: String(url), method: init.method || "GET" });
    const u = new URL(url);
    const json = (b) => ({ ok: true, status: 200, json: async () => b });
    if (fail) return { ok: false, status: 500, json: async () => ({}) };
    if (String(url) === TOKEN_URL) return json({ access_token: "at", expires_in: 3600, scope });
    if (u.pathname.endsWith("/profile")) return json({ emailAddress: email });
    if (u.pathname.endsWith("/messages")) return json({ messages: ids.map((id) => ({ id })) });
    return json({ raw: Buffer.from(RFC).toString("base64url") });
  };
  return { f, calls };
}

describe("gmail readonly reader", () => {
  it("queries only inContact mail, GET only, and decodes base64url", async () => {
    const { f, calls } = fakeFetch();
    const r = createGmailReader({ token: TOKEN, fetchImpl: f });
    expect(await r.listInContactIds({ days: 3 })).toEqual(["aa11bb", "cc22dd"]);
    const raw = await r.getRaw("aa11bb");
    expect(raw.toString()).toBe(RFC);
    const list = calls.find((c) => c.url.includes("/messages?"));
    expect(new URL(list.url).searchParams.get("q")).toBe("from:inContact@fnb.co.za newer_than:3d");
    for (const c of calls) if (c.method !== "GET") expect(c.url).toBe(TOKEN_URL);
    expect(calls.filter((c) => c.method !== "GET")).toHaveLength(1);
  });
  it("refuses a different mailbox, and an env account mismatch", async () => {
    const a = createGmailReader({ token: TOKEN, fetchImpl: fakeFetch({ email: "other@example.com" }).f });
    await expect(a.listInContactIds()).rejects.toThrow(/different mailbox/);
    const b = createGmailReader({ token: TOKEN, expectedAccount: "else@example.com", fetchImpl: fakeFetch().f });
    await expect(b.listInContactIds()).rejects.toThrow(/EFT_INCONTACT_GMAIL_ACCOUNT/);
  });
  it("refuses extra scopes before reading anything", async () => {
    const { f, calls } = fakeFetch({ scope: `${GMAIL_READONLY_SCOPE} https://www.googleapis.com/auth/gmail.modify` });
    const r = createGmailReader({ token: TOKEN, fetchImpl: f });
    await expect(r.listInContactIds()).rejects.toThrow(/beyond gmail.readonly/);
    expect(calls).toHaveLength(1);
  });
});

describe("the pass", () => {
  const dir = mkdtempSync(join(tmpdir(), "gmi-"));
  it("skips ids in the seen file and records new ones", async () => {
    const seenFile = join(dir, "seen.json");
    writeFileSync(seenFile, JSON.stringify({ aa11bb: Date.now() }));
    const r = createGmailReader({ token: TOKEN, fetchImpl: fakeFetch().f });
    const handled = [];
    const out = await runGmailPass({ reader: r, seenFile, handleRaw: async (b, id) => { handled.push(id); return { done: true }; }, log: () => {} });
    expect(handled).toEqual(["cc22dd"]);
    expect(out).toMatchObject({ listed: 2, fresh: 1, done: 1 });
    expect(Object.keys(loadSeen(seenFile)).sort()).toEqual(["aa11bb", "cc22dd"]);
  });
  it("a failing gmail pass does not throw, and a failing message stays unseen", async () => {
    const lines = [];
    const bad = createGmailReader({ token: TOKEN, fetchImpl: fakeFetch({ fail: true }).f });
    const o = await runGmailPass({ reader: bad, seenFile: join(dir, "s2.json"), handleRaw: async () => ({ done: true }), log: (l) => lines.push(l) });
    expect(o.failed).toBe(true);
    expect(lines.at(-1)).toMatch(/gunidmoh inContact: 0 listed, 0 new/);
    const seenFile = join(dir, "s3.json");
    const ok = createGmailReader({ token: TOKEN, fetchImpl: fakeFetch().f });
    const o2 = await runGmailPass({ reader: ok, seenFile, handleRaw: async () => { throw new Error("boom"); }, log: () => {} });
    expect(o2.errors).toBe(2);
    expect(Object.values(loadSeen(seenFile)).every((e) => e.done === false)).toBe(true);
  });
  it("one Message-ID via IMAP and via Gmail is one ledger key, so processed once", async () => {
    const mid = "<abc123@fnb.example>";
    const imap = eftMessageKey({ messageId: mid, from: "x", subject: "s", date: 1, size: 100, uid: 7, uidValidity: "9", authPass: true });
    const gmail = eftMessageKey({ messageId: mid, from: "x", subject: "s", date: 2, size: 999, uid: undefined, uidValidity: "", authPass: true });
    expect(gmail).toBe(imap);
    const ledger = new Set(); let payments = 0;
    const claim = (k) => { if (ledger.has(k)) return false; ledger.add(k); return true; };
    for (const k of [imap, gmail]) if (claim(k)) payments++;
    expect(payments).toBe(1);
  });

  it("loads the old numeric seen format as done", () => {
    const f = join(dir, "old.json");
    writeFileSync(f, JSON.stringify({ aa11bb: 123 }));
    expect(loadSeen(f).aa11bb).toMatchObject({ done: true, at: 123, key: null });
  });
  it("stores the key and lastTry; pending ids rotate and never-tried come first, with slots reserved", async () => {
    const seenFile = join(dir, "rot.json");
    const ids = ["n1aaaa", "n2aaaa", "n3aaaa", "n4aaaa", "p1aaaa", "p2aaaa"];
    saveSeen(seenFile, { p1aaaa: { at: 1, key: "k1", done: false, lastTry: 50 }, p2aaaa: { at: 1, key: "k2", done: false, lastTry: 10 } });
    const r = createGmailReader({ token: TOKEN, fetchImpl: fakeFetch({ ids }).f });
    const order = [];
    await runGmailPass({ reader: r, seenFile, maxNew: 5, now: () => 1000, log: () => {}, handleRaw: async (b, id) => { order.push(id); return { done: id.startsWith("n"), key: `key-${id}` }; } });
    // maxNew 5, reserve ceil(5/5)=1 pending slot: 4 never-tried first, then the oldest-tried pending
    expect(order).toEqual(["n1aaaa", "n2aaaa", "n3aaaa", "n4aaaa", "p2aaaa"]);
    const s = loadSeen(seenFile);
    expect(s.n1aaaa).toEqual({ at: 1000, key: "key-n1aaaa", done: true, lastTry: 1000 });
    expect(s.p2aaaa).toMatchObject({ done: false, lastTry: 1000 });
    expect(s.p1aaaa.lastTry).toBe(50);
  });
  it("forgetSeenByKey: dry run counts, execute removes", () => {
    const f = join(dir, "forget.json");
    saveSeen(f, { aa11bb: { at: 1, key: "K", done: true, lastTry: 1 }, cc22dd: { at: 1, key: "other", done: true, lastTry: 1 } });
    expect(forgetSeenByKey(f, "K")).toBe(1);
    expect(Object.keys(loadSeen(f))).toHaveLength(2);
    expect(forgetSeenByKey(f, "K", { execute: true })).toBe(1);
    expect(Object.keys(loadSeen(f))).toEqual(["cc22dd"]);
  });
});
