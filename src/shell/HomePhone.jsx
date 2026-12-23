// Home on phones and tablets: greeting on the mountain, today's numbers, then the
// tools as tiles. Data, gates and taps all come from RoleSelector in App.jsx.
import React from "react";
import { Icon } from "./kit";
import { PrimaryPhoto } from "../components/shared/PrimaryPhoto";

export function HomeTop({ name, greet, dateStr, onAlerts, onAccount }) {
  return (
    <>
      <div style={{ display: "flex", alignItems: "center", gap: 10, padding: "0 16px", minHeight: 46 }}>
        <span style={{ fontSize: 22, fontWeight: 800, fontStyle: "italic", letterSpacing: "-.035em", color: "#fff", textShadow: "0 1px 12px rgba(0,0,0,.6)" }}>marathon</span>
        <span style={{ fontSize: 11, fontWeight: 700, letterSpacing: ".4em", color: "var(--sg-accent-text)", marginTop: 5 }}>CLUB</span>
        <span style={{ flex: 1 }} />
        <button type="button" className="sh-round" aria-label="Order alerts on this phone" onClick={onAlerts}><Icon name="bell" size={21} /></button>
        <button type="button" className="sh-round" aria-label={`${name}: account and sign out`} onClick={onAccount} style={{ fontSize: 17, fontWeight: 800, color: "var(--sg-accent-text)", textAlign: "center" }}>{(name[0] || "?").toUpperCase()}</button>
      </div>
      <div style={{ padding: "58px 16px 0" }}>
        <div className="sh-eyebrow">{dateStr}</div>
        <h1 className="sh-title sh-title--xl">{greet},<br />{name}</h1>
      </div>
    </>
  );
}

/** Today's numbers. `can`: this person may open that screen, so the number is a way in. */
export function HomeStats({ stats }) {
  return (
    <div className="sh-glass sh-lit sh-stats">
      {stats.map((s) => {
        const El = s.onClick ? "button" : "div";
        return (
          <El key={s.k} className="sh-stat" onClick={s.onClick} type={s.onClick ? "button" : undefined}>
            <span className={"sh-stat__v" + (s.warn ? " sh-stat__v--warn" : "")}>{s.v}</span>
            <span className="sh-stat__k">{s.k}{s.onClick && <Icon name="go" />}</span>
          </El>
        );
      })}
    </div>
  );
}

function Tile({ c }) {
  return (
    <button type="button" className="sh-tile" onClick={c.onClick}>
      <span className="sh-tile__ic">{c.icon}</span>
      {c.badge != null && c.badge !== 0 && <span className="sh-tile__b">{c.badge}</span>}
      <span><span className="sh-tile__n">{c.name}</span><span className="sh-tile__d">{c.desc}</span></span>
    </button>
  );
}

/** One group of tools. The first group is large tiles, led by the Store Assistant with real product photos. */
export function HomeTools({ group, products }) {
  const daily = group.label === "Operations";
  const lead = daily ? group.cards.find((c) => c.key === "assistant") : null;
  const pics = lead ? (products || []).filter((p) => p.photoUrl && !p.deactivated).slice(0, 4) : [];
  return (
    <section className="sh-section">
      <div className="sh-section__head"><h2 className="sh-section__title">{group.label}</h2></div>
      <div className={"sh-tiles" + (daily ? "" : " sh-tiles--small")}>
        {lead && (
          <button type="button" className="sh-tile sh-tile--hero" onClick={lead.onClick}>
            <span className="sh-tile__photos" aria-hidden="true">
              {[0, 1, 2, 3].map((i) => (pics[i] ? <PrimaryPhoto key={i} product={pics[i]} alt="" /> : <i key={i} />))}
            </span>
            <span className="sh-tile__row">
              <span className="sh-tile__ic">{lead.icon}</span>
              <span className="sh-tile__t"><span className="sh-tile__n">{lead.name}</span><span className="sh-tile__d">{lead.desc}</span></span>
              {lead.badge != null && lead.badge !== 0 && <span className="sh-tile__b">{lead.badge}</span>}
              <span className="sh-go"><Icon name="arrow" size={21} /></span>
            </span>
          </button>
        )}
        {group.cards.filter((c) => c !== lead).map((c) => <Tile key={c.key} c={c} />)}
      </div>
    </section>
  );
}
