// [S127-DUPLICATES] tests: judge pure parts + the loop with a fake invoke (claude is NEVER started here)
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { buildJudgeContent, factsText } from "./judgePrompt.mjs";
import { claudeArgs, evaluateCall, parseLogin, parseStream, parseUsagePct, parseVerdict, run, subscriptionEnv } from "./judge.mjs";

const login = () => ({ ok: true });
import { paths } from "./state.mjs";

const rl = (info) => JSON.stringify({ type: "rate_limit_event", rate_limit_info: info });
const result = (o = {}) => JSON.stringify({ type: "result", is_error: false, result: '{"verdict":"same","confidence":0.9,"reason":"identical"}', usage: { input_tokens: 10, output_tokens: 5, fallback_credit: null }, modelUsage: { "claude-opus": { provider: "firstParty" } }, ...o });
const stream = (info, o) => [rl(info), result(o)].join("\n");
const ok = { status: "allowed", isUsingOverage: false, unifiedWindows: { five_hour: { utilization: 0.2 }, seven_day: { utilization: 0.5 } } };

describe("env + args", () => {
  it("strips every paid-API variable and keeps the rest", () => {
    const env = subscriptionEnv({ ANTHROPIC_API_KEY: "x", ANTHROPIC_AUTH_TOKEN: "x", ANTHROPIC_BASE_URL: "x", CLAUDE_CODE_USE_BEDROCK: "1", OPENAI_API_KEY: "x", ANTHROPIC_DEFAULT_OPUS_MODEL: "x", HOME: "/h", PATH: "/p" });
    expect(Object.keys(env).sort()).toEqual(["HOME", "PATH"]);
    expect(env.PATH.startsWith("/opt/homebrew/bin")).toBe(true);
  });
  it("args are the proven set, model opus; a fable model becomes opus", () => {
    const a = claudeArgs({ sysFile: "/s.txt" });
    expect(a).toEqual(["-p", "--model", "opus", "--output-format", "stream-json", "--verbose", "--system-prompt-file", "/s.txt", "--tools", "", "--strict-mcp-config", "--no-session-persistence", "--setting-sources", "", "--input-format", "stream-json"]);
    expect(claudeArgs({ sysFile: "/s", model: "claude-fable-5-2" })[2]).toBe("opus");
  });
});

describe("stream parsing + stop rules", () => {
  it("takes the highest window utilization", () => {
    expect(parseStream(stream(ok)).rateLimit.utilization).toBe(0.5);
  });
  it("a healthy call: no stop", () => {
    const e = evaluateCall({ out: stream(ok), code: 0 });
    expect(e.hardStop).toBeUndefined();
    expect(e.softStop).toBeNull();
    expect(e.failure).toBeUndefined();
    expect(e.utilization).toBe(0.5);
  });
  it("is_error → hard stop", () => expect(evaluateCall({ out: stream(ok, { is_error: true }), code: 0 }).hardStop).toBe("is_error"));
  it("rate limit rejected → hard stop", () => expect(evaluateCall({ out: stream({ ...ok, status: "rejected" }), code: 0 }).hardStop).toMatch(/rejected/));
  it("overage in use → hard stop", () => {
    expect(evaluateCall({ out: stream({ ...ok, isUsingOverage: true }), code: 0 }).hardStop).toMatch(/overage/);
    expect(evaluateCall({ out: stream({ ...ok, overageInUse: true }), code: 0 }).hardStop).toMatch(/overage/);
  });
  it("non-null usage.fallback_credit → hard stop", () => {
    expect(evaluateCall({ out: stream(ok, { usage: { fallback_credit: { usd: 1 } } }), code: 0 }).hardStop).toBe("fallback_credit");
    expect(evaluateCall({ out: stream(ok, { usage: { fallback_credit: 0 } }), code: 0 }).hardStop).toBe("fallback_credit");
  });
  it("a provider that is not firstParty → hard stop", () => {
    expect(evaluateCall({ out: stream(ok, { modelUsage: { "claude-opus-5-5": { provider: "bedrock" } } }), code: 0 }).hardStop).toMatch(/firstParty/);
  });
  it("any model that is not Opus → hard stop; Fable too", () => {
    expect(evaluateCall({ out: stream(ok, { modelUsage: { "claude-sonnet-5-5": { provider: "firstParty" } } }), code: 0 }).hardStop).toMatch(/not Opus/);
    expect(evaluateCall({ out: stream(ok, { modelUsage: { "claude-fable-5-2": { provider: "firstParty" } } }), code: 0 }).hardStop).toMatch(/Fable/);
    expect(evaluateCall({ out: stream(ok, { modelUsage: { "claude-opus-5-5": { provider: "firstParty" }, "claude-haiku-5-5": { provider: "firstParty" } } }), code: 0 }).hardStop).toMatch(/not Opus/);
    expect(evaluateCall({ out: stream(ok, { modelUsage: { "claude-opus-5-5": { provider: "firstParty" } } }), code: 0 }).hardStop).toBeUndefined();
  });
  it("utilization >= 0.74 → soft stop (answer kept); 0.73 is fine", () => {
    expect(evaluateCall({ out: stream({ ...ok, unifiedWindows: { seven_day: { utilization: 0.74 } } }), code: 0 }).softStop).toMatch(/0\.74/);
    expect(evaluateCall({ out: stream({ ...ok, unifiedWindows: { seven_day: { utilization: 0.73 } } }), code: 0 }).softStop).toBeNull();
  });
  it("no result / non-zero exit → a failure, not a stop", () => {
    expect(evaluateCall({ out: "", code: 1 }).failure).toBeTruthy();
    expect(evaluateCall({ out: stream(ok), code: 2 }).failure).toBe("exit 2");
  });
  it("a rejected limit with no result object still stops", () => {
    expect(evaluateCall({ out: rl({ ...ok, status: "rejected" }), code: 1 }).hardStop).toMatch(/rejected/);
  });
});

describe("verdict parsing", () => {
  it("strict JSON passes", () => {
    expect(parseVerdict('{"verdict":"same","confidence":0.8,"reason":"same shoe"}')).toEqual({ ok: true, verdict: { verdict: "same", confidence: 0.8, reason: "same shoe" } });
    expect(parseVerdict(' {"verdict":"unsure","confidence":0,"reason":""} \n').ok).toBe(true);
  });
  it("a ```json fence around the one object is tolerated", () => {
    expect(parseVerdict("```json\n{\"verdict\":\"same\",\"confidence\":1,\"reason\":\"x\"}\n```").ok).toBe(true);
  });
  it("junk fails", () => {
    for (const t of ["", "same", "Sure! {\"verdict\":\"same\",\"confidence\":1,\"reason\":\"x\"}",
      '{"verdict":"maybe","confidence":0.5,"reason":"x"}', '{"verdict":"same","confidence":"high","reason":"x"}', '{"verdict":"same","confidence":1.5,"reason":"x"}',
      '{"verdict":"same","confidence":0.5}', "[]", "null", undefined]) expect(parseVerdict(t).ok).toBe(false);
  });
});

describe("parseLogin", () => {
  it("accepts only a claude.ai subscription login on firstParty", () => {
    expect(parseLogin(JSON.stringify({ loggedIn: true, authMethod: "claude.ai", apiProvider: "firstParty", planTier: "max" })).ok).toBe(true);
    expect(parseLogin(JSON.stringify({ loggedIn: false })).ok).toBe(false);
    expect(parseLogin(JSON.stringify({ loggedIn: true, authMethod: "api_key" })).ok).toBe(false);
    expect(parseLogin(JSON.stringify({ loggedIn: true, authMethod: "claude.ai", apiProvider: "bedrock" })).ok).toBe(false);
    expect(parseLogin("garbage").ok).toBe(false);
    expect(parseLogin("").ok).toBe(false);
  });
});

describe("usage-pct", () => {
  it("highest percentage, whatever the exit code; fresh only on exit 0", () => {
    expect(parseUsagePct("66% seven_day resets Fri (read 12 min ago, allowed)\n12% five_hour resets x\n", 0)).toEqual({ pct: 66, fresh: true });
    expect(parseUsagePct("80% seven_day (read 40 min ago, STALE)", 2)).toEqual({ pct: 80, fresh: false });
    expect(parseUsagePct("unknown: no current reading", 2)).toEqual({ pct: null, fresh: false });
    expect(parseUsagePct("", 0)).toEqual({ pct: null, fresh: true });
  });
});

describe("prompt builder", () => {
  const a = { name: "Air Max 90", brand: "Nike", category: "Footwear", codes: ["BQ6817302"], aliases: ["a", "b", "c", "d", "e", "f", "g"], price: 1499 };
  it("blocks: text A, image A, text B, image B, question; aliases capped at 5", () => {
    const c = buildJudgeContent({ a, b: { name: "X" }, imgA: "AAA", imgB: "BBB" });
    expect(c.map((b) => b.type)).toEqual(["text", "image", "text", "image", "text"]);
    expect(c[1].source).toEqual({ type: "base64", media_type: "image/jpeg", data: "AAA" });
    expect(c[3].source.data).toBe("BBB");
    expect(c[0].text).toMatch(/^Product A/);
    expect(c[2].text).toMatch(/^Product B/);
    expect(c[0].text).toContain("Air Max 90");
    expect(c[0].text).toContain("BQ6817302");
    expect(c[0].text).toContain("R1499");
    expect(c[0].text).toContain("a | b | c | d | e");
    expect(c[0].text).not.toContain("f");
  });
  it("missing facts print a dash", () => expect(factsText("Product B", {})).toContain("Name: —"));
});

describe("the loop (fake invoke)", () => {
  function setup(n, extra = {}) {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "dup-test-"));
    const p = paths(dir);
    fs.mkdirSync(p.photos, { recursive: true });
    const products = {}, shortlist = [];
    for (let i = 0; i < n; i++) {
      const a = `a${String(i).padStart(2, "0")}`, b = `b${String(i).padStart(2, "0")}`;
      for (const pid of [a, b]) { products[pid] = { name: pid, photoKey: `k${pid}`, photo: "x", footwear: true }; fs.writeFileSync(path.join(p.photos, `${pid}-k${pid}.jpg`), "jpg"); }
      shortlist.push({ pairId: `${a}__${b}`, a, b, score: 0.9, footwear: true });
    }
    fs.writeFileSync(p.products, JSON.stringify(products)); fs.writeFileSync(p.shortlist, JSON.stringify(shortlist));
    return { dir, p, ...extra };
  }
  const goodOut = (util = 0.3) => stream({ ...ok, unifiedWindows: { seven_day: { utilization: util } } });
  const mk = (outs) => { let i = 0; const calls = []; return { calls, invoke: async (a) => { calls.push(a); return { out: typeof outs === "function" ? outs(i++) : outs[Math.min(i++, outs.length - 1)], err: "", code: 0, ms: 5 }; } }; };
  const usageOk = () => ({ pct: 40, raw: "40%" });

  it("judges in order, stores the verdict with photoKeys, skips already-judged pairs on the next run", async () => {
    const { p } = setup(3);
    const f = mk([goodOut()]);
    const r = await run({ login, p, invoke: f.invoke, usage: usageOk });
    expect(r).toMatchObject({ judged: 3, failed: 0, stopped: null });
    const judged = JSON.parse(fs.readFileSync(p.judged, "utf8"));
    expect(Object.keys(judged)).toEqual(["a00__b00", "a01__b01", "a02__b02"]);
    expect(judged.a00__b00).toMatchObject({ verdict: "same", confidence: 0.9, photoKeys: ["ka00", "kb00"], model: "opus" });
    expect((fs.statSync(path.join(p.judgeRaw, "a00__b00.jsonl")).mode & 0o777)).toBe(0o600);
    const f2 = mk([goodOut()]);
    const r2 = await run({ login, p, invoke: f2.invoke, usage: usageOk });
    expect(r2).toMatchObject({ judged: 0, skipped: 3 });
    expect(f2.calls).toHaveLength(0);
  });
  it("re-judges a pair whose photo changed", async () => {
    const { p } = setup(1);
    await run({ login, p, invoke: mk([goodOut()]).invoke, usage: usageOk });
    const prod = JSON.parse(fs.readFileSync(p.products, "utf8")); prod.a00.photoKey = "NEW";
    fs.writeFileSync(p.products, JSON.stringify(prod)); fs.writeFileSync(path.join(p.photos, "a00-NEW.jpg"), "jpg");
    const r = await run({ login, p, invoke: mk([goodOut()]).invoke, usage: usageOk });
    expect(r.judged).toBe(1);
  });
  it("judges nothing when usage-pct is >= 74", async () => {
    const { p } = setup(2);
    const f = mk([goodOut()]);
    expect((await run({ login, p, invoke: f.invoke, usage: () => ({ pct: 74, raw: "74%" }) })).stopped).toMatch(/74/);
    expect(f.calls).toHaveLength(0);
  });
  it("usage-pct STALE at 76% judges nothing; stale below 74 judges on each call's own reading", async () => {
    const { p } = setup(3);
    const f = mk([goodOut()]);
    const r = await run({ login, p, invoke: f.invoke, usage: () => ({ pct: 76, fresh: false, raw: "76% STALE" }) });
    expect(r.stopped).toMatch(/76%/);
    expect(f.calls).toHaveLength(0);
    const f2 = mk([goodOut(0.5)]);
    const r2 = await run({ login, p, invoke: f2.invoke, usage: () => ({ pct: 50, fresh: false, raw: "50% STALE" }) });
    expect(r2.judged).toBe(3);
    const { p: p3 } = setup(3);
    const none = mk([stream({ status: "allowed" })]);
    expect((await run({ login, p: p3, invoke: none.invoke, usage: () => ({ pct: 50, fresh: false, raw: "" }) })).stopped).toMatch(/no usage reading/);
  });
  it("a call that FAILED but carried utilization >= 0.74 stops the run", async () => {
    const { p } = setup(4);
    const f = { calls: [], invoke: async () => { f.calls.push(1); return { out: rl({ ...ok, unifiedWindows: { seven_day: { utilization: 0.8 } } }), err: "", code: 1, ms: 1 }; } };
    const r = await run({ login, p, invoke: f.invoke, usage: usageOk });
    expect(f.calls).toHaveLength(1);
    expect(r.stopped).toMatch(/utilization/);
    expect(evaluateCall({ out: rl({ ...ok, unifiedWindows: { seven_day: { utilization: 0.8 } } }), code: 1 })).toMatchObject({ failure: expect.any(String), softStop: expect.stringMatching(/0\.8/) });
  });
  it("usage-pct stale: judges on each call's own reading; stops when a call carries none or crosses 74", async () => {
    const stale = () => ({ pct: null, raw: "stale" });
    let { p } = setup(3);
    const r1 = await run({ login, p, invoke: mk([goodOut(0.5)]).invoke, usage: stale });
    expect(r1.judged).toBe(3);
    ({ p } = setup(3));
    const none = mk([stream({ status: "allowed" })]);
    const r2 = await run({ login, p, invoke: none.invoke, usage: stale });
    expect(r2.stopped).toMatch(/no usage reading/);
    expect(none.calls).toHaveLength(1);
    ({ p } = setup(3));
    const r3 = await run({ login, p, invoke: mk([goodOut(0.75)]).invoke, usage: stale });
    expect(r3.judged).toBe(1);
    expect(r3.stopped).toMatch(/utilization/);
  });
  it("--max-judge caps the run", async () => {
    const { p } = setup(5);
    const r = await run({ login, p, invoke: mk([goodOut()]).invoke, usage: usageOk, maxJudge: 2 });
    expect(r.judged).toBe(2);
    expect(r.stopped).toMatch(/max-judge/);
  });
  it("3 TRANSPORT failures in a row stop the run; a success resets the streak; failures store no verdict", async () => {
    const { p } = setup(6);
    const r = await run({ login, p, invoke: mk(() => "").invoke, usage: usageOk });
    expect(r).toMatchObject({ judged: 0, failed: 3 });
    expect(r.stopped).toMatch(/3 failures/);
    expect(fs.existsSync(p.judged)).toBe(false);
    const { p: p2 } = setup(6);
    const seq = ["", "", goodOut(), "", "", goodOut()];
    const r2 = await run({ login, p: p2, invoke: mk((i) => seq[i]).invoke, usage: usageOk });
    expect(r2).toMatchObject({ judged: 2, failed: 4, stopped: null });
  });
  it("verdict-parse failures do NOT trip the streak stop, and are recorded in failures.json", async () => {
    const { p } = setup(6);
    const bad = stream(ok, { result: "I think they match" });
    const r = await run({ login, p, invoke: mk(() => bad).invoke, usage: usageOk });
    expect(r).toMatchObject({ judged: 0, failed: 6, stopped: null });
    const f = JSON.parse(fs.readFileSync(p.failures, "utf8"));
    expect(f.a00__b00).toEqual({ fails: 1, lastWhy: "not JSON", photoKeys: ["ka00", "kb00"] });
  });
  it("a pair that failed 3 times with the same photoKeys is skipped; a changed photo gives it a fresh start; a success clears it", async () => {
    const { p } = setup(1);
    const bad = stream(ok, { result: "nope" });
    for (let i = 0; i < 3; i++) await run({ login, p, invoke: mk(() => bad).invoke, usage: usageOk });
    const f = mk([goodOut()]);
    const r = await run({ login, p, invoke: f.invoke, usage: usageOk });
    expect(r).toMatchObject({ judged: 0, skipped: 1 });
    expect(f.calls).toHaveLength(0);
    const prod = JSON.parse(fs.readFileSync(p.products, "utf8")); prod.a00.photoKey = "NEW";
    fs.writeFileSync(p.products, JSON.stringify(prod)); fs.writeFileSync(path.join(p.photos, "a00-NEW.jpg"), "jpg");
    expect((await run({ login, p, invoke: f.invoke, usage: usageOk })).judged).toBe(1);
    expect(JSON.parse(fs.readFileSync(p.failures, "utf8")).a00__b00).toBeUndefined();
  });
  it("transport failures record lastWhy but never count toward the permanent skip", async () => {
    const { p } = setup(1);
    for (let i = 0; i < 5; i++) await run({ login, p, invoke: mk(() => "").invoke, usage: usageOk });
    const f = JSON.parse(fs.readFileSync(p.failures, "utf8")).a00__b00;
    expect(f).toMatchObject({ fails: 0, lastWhy: "no result in the stream" });
    const g = mk([goodOut()]);
    expect((await run({ login, p, invoke: g.invoke, usage: usageOk })).judged).toBe(1); // still tried, not skipped
  });
  it("login preflight failing judges nothing", async () => {
    const { p } = setup(2);
    const f = mk([goodOut()]);
    const r = await run({ login: () => ({ ok: false, why: "claude is not logged in" }), p, invoke: f.invoke, usage: usageOk });
    expect(r.stopped).toMatch(/login check failed/);
    expect(f.calls).toHaveLength(0);
  });
  it("5 calls without any reading stop the run, but the 5th call's parsed answer is kept", async () => {
    const { p } = setup(9);
    const noRl = stream(null, {}).split("\n").slice(1).join("\n"); // result only: no rate_limit_event
    const f = mk([noRl]);
    const r = await run({ login, p, invoke: f.invoke, usage: usageOk });
    expect(f.calls).toHaveLength(5);
    expect(r.judged).toBe(5);
    expect(r.stopped).toMatch(/5 calls without a usage reading/);
    expect(Object.keys(JSON.parse(fs.readFileSync(p.judged, "utf8")))).toHaveLength(5);
  });
  it("a reading from a call resets the no-reading count", async () => {
    const { p } = setup(12);
    const noRl = stream(null, {}).split("\n").slice(1).join("\n");
    const seq = [noRl, noRl, noRl, noRl, goodOut(), noRl, noRl, noRl, noRl, goodOut(), noRl, noRl];
    const r = await run({ login, p, invoke: mk((i) => seq[i]).invoke, usage: usageOk });
    expect(r.judged).toBe(12);
    expect(r.stopped).toBeNull();
  });
  it("judged entries carry a and b", async () => {
    const { p } = setup(1);
    await run({ login, p, invoke: mk([goodOut()]).invoke, usage: usageOk });
    expect(JSON.parse(fs.readFileSync(p.judged, "utf8")).a00__b00).toMatchObject({ a: "a00", b: "b00", score: 0.9, footwear: true });
  });
  it("a hard stop discards that answer and keeps what was judged; a soft stop keeps its answer", async () => {
    const { p } = setup(4);
    const outs = [goodOut(), goodOut(), stream({ ...ok, status: "rejected" })];
    const r = await run({ login, p, invoke: mk((i) => outs[i]).invoke, usage: usageOk });
    expect(r.judged).toBe(2);
    expect(r.stopped).toMatch(/rejected/);
    expect(Object.keys(JSON.parse(fs.readFileSync(p.judged, "utf8")))).toHaveLength(2);
    const { p: p2 } = setup(4);
    const r2 = await run({ login, p: p2, invoke: mk(() => goodOut(0.75)).invoke, usage: usageOk });
    expect(r2.judged).toBe(1);
    expect(r2.stopped).toMatch(/utilization/);
  });
  it("re-checks usage-pct every 20 pairs and stops when it is over", async () => {
    const { p } = setup(30);
    let n = 0;
    const r = await run({ login, p, invoke: mk([goodOut()]).invoke, usage: () => ({ pct: n++ === 0 ? 40 : 80, raw: "" }) });
    expect(r.judged).toBe(20);
    expect(r.stopped).toMatch(/re-check/);
  });
  it("wall clock past MAX_MINUTES stops", async () => {
    const { p } = setup(3);
    let t = 0;
    const r = await run({ login, p, invoke: mk([goodOut()]).invoke, usage: usageOk, maxMinutes: 90, now: () => (t += 60 * 60e3) });
    expect(r.stopped).toMatch(/wall clock/);
  });
  it("a pair with a missing image is skipped, not judged", async () => {
    const { p } = setup(2);
    fs.rmSync(path.join(p.photos, "a00-ka00.jpg"));
    const r = await run({ login, p, invoke: mk([goodOut()]).invoke, usage: usageOk });
    expect(r).toMatchObject({ judged: 1, missingImages: 1 });
  });
});
