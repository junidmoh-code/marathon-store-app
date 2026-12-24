// slice-signin-g (S145T-TEST 3e, slice): signing in, which every other job skips (it starts signed in).
// A138 owner sign-in with Google (#admin while signed out), C264 staff username and PIN, and a wrong PIN.
// The made-up sign-in (signal-studio/auth.js) logs each sign-in; PIN 0000 is refused there. Username and PIN are made up.
const out = { as: "none", size: "iphone" };
const O = { user: 'input[autocomplete="username"]', pin: 'input[autocomplete="current-password"]', go: "Sign in" };
const N = { go: "Sign In" };
/** The second box of the sign-in, whatever wraps it. */
const second = (p, sel) => p.evaluate((sel) => { const b = [...document.querySelectorAll(sel)].filter((e) => e.getClientRects().length); if (b.length < 2) return false; b.forEach((e) => e.removeAttribute("data-qa-box")); b[0].setAttribute("data-qa-box", "1"); b[1].setAttribute("data-qa-box", "2"); return true; }, sel);
const staff = (pin) => ({
  old: async (p) => { await p.type(O.user, "thandi"); await p.type(O.pin, pin); await p.say(O.go); await p.wait(1500); },
  new: async (p) => { if (!(await second(p, ".nx-signin input"))) throw new Error("the sign-in has no two boxes"); await p.type("[data-qa-box='1']", "thandi"); await p.type("[data-qa-box='2']", pin); await p.say(N.go); await p.wait(1500); },
});
export const jobs = [
  { ...out, name: "staff sign-in: username and PIN", ...staff("2468") },
  { ...out, name: "staff sign-in: a wrong PIN is refused", ...staff("0000") },
  { ...out, hash: "#admin", name: "owner sign-in with Google",
    old: async (p) => { await p.say("Sign in with Google"); await p.wait(1500); },
    new: async (p) => { await p.say("Sign In with Google"); await p.wait(1500); } },
  { ...out, name: "self-check: another PIN is sent", expect: "different",
    old: staff("2468").old, new: staff("2469").new },
];
