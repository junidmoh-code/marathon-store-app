import { Component } from "react";
import { T, TYPE, R, SHADOW, sg } from "./theme/tokens";

// Global crash guard. Without this, a render error in ANY view unmounts the whole
// React tree and leaves a blank white screen with no clue what happened (that's the
// symptom the Returns view showed). This catches the error, keeps the shell alive,
// and shows the message + Go back / Reload so a failure is visible + recoverable
// instead of silent. `resetKey` (the active role) remounts it on navigation so
// switching away from a broken screen clears the error.
//
// ── WHY IT NOW SHOWS A STACK, AND A COPY BUTTON ──────────────────────────────
// The Social outage was reported as one sentence read off a phone screen:
// "null is not an object (evaluating 's.some')". `s` is a minified local. That
// message alone names no file, no component and no screen, and finding the line
// meant downloading the deployed bundle and pattern-matching against it.
//
// So the panel now carries the three things that turn a report into a location:
// the hash route (WHICH screen), React's component stack (WHICH component in
// it) and the message. Copy puts all three on the clipboard as plain text, so
// what arrives in a message is the whole thing rather than the part that fitted
// in someone's memory. Details stay COLLAPSED — the person looking at this
// wants "go back", and the stack is for whoever they send it to.
//
// Preserving function names in the production build (vite.config.js,
// esbuild.keepNames) is the other half: without it the stack is a column of
// single letters and this panel is prettier but no more useful.
const MONO = "ui-monospace, SFMono-Regular, Menlo, monospace";

export default class AppErrorBoundary extends Component {
  constructor(props) {
    super(props);
    this.state = { error: null, stack: null, copied: false, open: false };
  }
  static getDerivedStateFromError(error) {
    return { error };
  }
  componentDidCatch(error, info) {
    console.error("View crashed:", error, info);
    this.setState({ stack: (info && info.componentStack) || null });
  }

  route() {
    try { return window.location.hash || "(no hash route)"; } catch { return "(unknown route)"; }
  }

  report() {
    const err = this.state.error;
    return [
      `route: ${this.route()}`,
      `message: ${String(err?.message || err)}`,
      `build: ${typeof __BUILD_VERSION__ === "string" ? __BUILD_VERSION__ : "unknown"}`,
      "",
      "component stack:",
      this.state.stack || "(not captured)",
      "",
      "error stack:",
      String(err?.stack || "(none)"),
    ].join("\n");
  }

  copy = () => {
    const text = this.report();
    const done = () => { this.setState({ copied: true }); setTimeout(() => this.setState({ copied: false }), 2500); };
    try {
      // The clipboard API needs a secure context and can reject; the textarea
      // fallback works everywhere, including the older iPads on the floor.
      if (navigator?.clipboard?.writeText) { navigator.clipboard.writeText(text).then(done, () => this.copyFallback(text, done)); return; }
      this.copyFallback(text, done);
    } catch { this.copyFallback(text, done); }
  };

  copyFallback(text, done) {
    try {
      const ta = document.createElement("textarea");
      ta.value = text;
      ta.style.cssText = "position:fixed;left:-9999px;top:0";
      document.body.appendChild(ta);
      ta.select();
      document.execCommand("copy");
      ta.remove();
      done();
    } catch { /* nothing more to try; the details block is on screen to read */ }
  }

  render() {
    if (!this.state.error) return this.props.children;
    const btn = { borderRadius: 12, minHeight: 44, padding: "0 18px", fontSize: 14, fontWeight: 700, fontFamily: "inherit", cursor: "pointer" };
    return (
      <div className="sg-screen" style={{ minHeight: "100vh", background: "transparent", color: T.label, fontFamily: "-apple-system, BlinkMacSystemFont, 'SF Pro Display', sans-serif", display: "flex", alignItems: "center", justifyContent: "center", padding: 16, boxSizing: "border-box", textAlign: "center" }}>
        <div style={{ ...sg.card, borderRadius: R.xl, boxShadow: SHADOW.float, maxWidth: 420, width: "100%", boxSizing: "border-box", padding: "28px 20px 8px" }}>
          <div style={{ fontSize: 34, width: 64, height: 64, borderRadius: R.md, background: T.fill2, display: "grid", placeItems: "center", margin: "0 auto 16px" }}>⚠️</div>
          <div style={{ ...TYPE.title2, marginBottom: 8 }}>This screen hit an error</div>
          <div style={{ fontSize: 13, color: T.label2, lineHeight: 1.5, marginBottom: 6, wordBreak: "break-word" }}>
            {String(this.state.error?.message || this.state.error)}
          </div>
          <div style={{ fontSize: 11, color: T.label3, fontFamily: MONO, marginBottom: 20, wordBreak: "break-all" }}>
            {this.route()}
          </div>

          <div style={{ display: "flex", gap: 8, justifyContent: "center", flexWrap: "wrap" }}>
            <button
              onClick={() => { this.setState({ error: null, stack: null, open: false }); try { window.location.hash = ""; } catch { /* ignore */ } }}
              style={{ ...btn, ...sg.primary }}
            >Go back</button>
            <button
              onClick={() => window.location.reload()}
              style={{ ...btn, ...sg.quiet }}
            >Reload</button>
            <button
              onClick={this.copy}
              style={{ ...btn, ...sg.quiet, minWidth: 132 }}
            >{this.state.copied ? "Copied ✓" : "Copy details"}</button>
          </div>

          <div
            onClick={() => this.setState((s) => ({ open: !s.open }))}
            className="sg-press"
            style={{ marginTop: 8, padding: "14px 0", fontSize: 13, fontWeight: 600, color: T.label3, cursor: "pointer" }}
          >{this.state.open ? "Hide details" : "Show details"}</div>

          {this.state.open && (
            <pre style={{
              ...sg.well, textAlign: "left", marginTop: 0, marginBottom: 12, padding: 11, maxHeight: "38vh", overflow: "auto",
              fontFamily: MONO, fontSize: 11, lineHeight: 1.5,
              color: T.label2, whiteSpace: "pre-wrap", wordBreak: "break-word",
            }}>{this.report()}</pre>
          )}
        </div>
      </div>
    );
  }
}
