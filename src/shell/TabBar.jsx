// The floating tab bar on phones and tablets: Home and the tools this person uses
// most, each a place they may already open from home. App.jsx decides who sees
// which tab and what a tap does; this only draws it.
import React from "react";
import "./shell.css";
import { Icon } from "./icons";

export default function TabBar({ tabs, active, onPick }) {
  const i = tabs.findIndex((t) => t.key === active);
  return (
    <nav className="sh-tabbar" aria-label="Main">
      <span aria-hidden="true" className="sh-tabbar__mark" style={{ width: `calc((100% - 12px) / ${tabs.length})`, transform: `translateX(${Math.max(0, i) * 100}%)`, opacity: i < 0 ? 0 : 1 }} />
      {tabs.map((t) => (
        <button type="button" key={t.key} className="sh-tab" aria-current={t.key === active ? "page" : undefined} onClick={() => onPick(t.key)}>
          <Icon name={t.icon} /><span>{t.label}</span>
        </button>
      ))}
    </nav>
  );
}
