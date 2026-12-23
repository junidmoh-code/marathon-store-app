// One screen or one host that fails must never take the rest of the app (and a cart) with it.
import React, { Component } from "react";
export class Boundary extends Component {
  state = { error: null };
  static getDerivedStateFromError(error) { return { error }; }
  componentDidCatch(error, info) { console.error(`${this.props.name || "A screen"} failed:`, error, info?.componentStack); }
  render() {
    const { error } = this.state; if (!error) return this.props.children;
    if (this.props.quiet) return null;
    const b = (text, onClick, kind) => <button type="button" className={`nx-btn nx-btn--${kind}`} onClick={onClick}>{text}</button>;
    return (
      <div className="nx-scroll" role="alert"><div className="nx-state" style={{ minHeight: "80vh" }}>
        <div className="nx-t-t3">This screen could not open</div>
        <div className="nx-t-sub nx-l2" style={{ maxWidth: 300 }}>The rest of the app still works. If the connection dropped, try again.</div>
        {b("Try Again", () => this.setState({ error: null }), "tint")}
        {this.props.onBack && b("Back", this.props.onBack, "plain")}
        <div className="nx-t-fn nx-l3" style={{ maxWidth: 300, overflowWrap: "anywhere", userSelect: "text" }}>{String(error?.message || error).slice(0, 200)}</div>
      </div></div>
    );
  }
}
