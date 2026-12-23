// One screen or one host that fails must never take the rest of the app (and a cart) with it.
// What it says and offers is today's: AppErrorBoundary (which also writes the report and copies it), StockErrorBoundary
// (Retry) and LoadBoundary of utils/lazyScreen.jsx (a screen that could not be fetched). Only the drawing is new.
import React from "react";
import AppErrorBoundary from "../AppErrorBoundary";
import { isFetchFailure } from "../utils/lazyScreen.jsx";

const reload = () => { try { window.location.reload(); } catch { /* no window */ } };
export class Boundary extends AppErrorBoundary {
  componentDidCatch(error, info) { super.componentDidCatch(error, info); console.error(`${this.props.name || "A screen"} failed:`, error?.message || error); }
  again = () => this.setState({ error: null, stack: null, open: false });
  /** [words, what it does, kind]: the first is the one to try first. */
  ways(fetching) { return [["Try Again", this.again, "tint"], this.props.onBack && ["Back", this.props.onBack, "plain"], [fetching ? "Reload the App" : "Reload", reload, "plain"]]; }
  render() {
    const { error, copied, open } = this.state; if (!error) return this.props.children;
    if (this.props.quiet) return null;
    const fetching = isFetchFailure(error, null);   // by what the error says: a crash while offline is still a crash
    const b = ([text, onClick, kind]) => <button type="button" key={text} className={`nx-btn nx-btn--${kind}`} onClick={onClick}>{text}</button>;
    return (
      <div className="nx-scroll" role="alert"><div className="nx-state nx-oops" style={{ minHeight: "80vh" }}>
        <div className="nx-t-t3">{fetching ? "This screen could not be loaded" : "This screen hit an error"}</div>
        <div className="nx-t-sub nx-l2" style={{ maxWidth: 320, overflowWrap: "anywhere" }}>{fetching ? "The connection dropped, or the app was updated while it was open." : String(error?.message || error).slice(0, 300)}</div>
        {this.ways(fetching).filter(Boolean).map(b)}
        {!fetching && <>
          {b([copied ? "Copied ✓" : "Copy Details", this.copy, "plain"])}
          {b([open ? "Hide Details" : "Show Details", () => this.setState((s) => ({ open: !s.open })), "plain"])}
          {open && <pre className="nx-oops__d">{this.report()}</pre>}
        </>}
      </div></div>
    );
  }
}
/** The whole frame failed: today's Go Back clears the address too. Drawn without the frame, so it brings its own. */
export class FrameBoundary extends Boundary {
  ways() { return [["Go Back", () => { this.again(); try { window.location.hash = ""; } catch { /* ignore */ } }, "tint"], ["Reload", reload, "plain"]]; }
  render() { return this.state.error ? <div className="nx-app">{super.render()}</div> : this.props.children; }
}
