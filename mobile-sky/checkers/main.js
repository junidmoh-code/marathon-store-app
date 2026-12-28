// The same app as everywhere else, on the made-up data of scripts/diag/signal-studio (vite.config.mjs swaps Firebase for it).
if (!window.__stopped) {
  // The steady line. The app keeps clear of it: every "env(safe-area-inset-top)" in this build is --checkers-top.
  const line = Object.assign(document.createElement("div"), { id: "checkers-line", textContent: "Made-up data for app review. Nothing here is real." });
  const note = Object.assign(document.createElement("div"), { id: "checkers-note", hidden: true });
  note.setAttribute("role", "status");
  document.body.append(line, note);
  import("../../src/main.jsx");
}
