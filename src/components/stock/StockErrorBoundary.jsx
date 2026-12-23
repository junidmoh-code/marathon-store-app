// Small error boundary so a data edge-case in a Stock tab surfaces a readable error
// instead of blanking the whole app. Used to wrap the TEMPORARY Counted Stock tool.
import React from "react";
import { T, sg } from "../../theme/tokens";

export default class StockErrorBoundary extends React.Component {
  constructor(props) { super(props); this.state = { error: null }; }
  static getDerivedStateFromError(error) { return { error }; }
  componentDidCatch(error, info) { console.error("Stock tool crashed:", error, info); }
  render() {
    if (this.state.error) {
      return (
        <div style={{ padding: 16, borderRadius: 16, background: T.card, border: sg.danger.border, color: T.redText, fontSize: 13, lineHeight: 1.5 }}>
          <div style={{ fontWeight: 700, marginBottom: 6 }}>This tool hit an error (the rest of the app is fine).</div>
          <div style={{ fontFamily: "monospace", wordBreak: "break-word", color: "#fff" }}>{String(this.state.error?.message || this.state.error)}</div>
          <button onClick={() => this.setState({ error: null })} style={{ marginTop: 12, padding: "12px 20px", minHeight: 44, borderRadius: 999, border: sg.danger.border, background: sg.danger.background, color: T.redText, fontWeight: 700, cursor: "pointer" }}>Retry</button>
        </div>
      );
    }
    return this.props.children;
  }
}
