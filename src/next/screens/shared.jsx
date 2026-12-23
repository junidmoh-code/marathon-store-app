// Small pieces more than one screen uses (S145-REDESIGN).
import React, { useEffect, useLayoutEffect, useRef, useState } from "react";
import { PrimaryPhoto } from "../../components/shared/PrimaryPhoto.jsx";
import { StudioPhoto } from "../../components/assistant/StudioPhoto.jsx";
import { mirrorStatus } from "../../offline/MirrorDot.jsx";
import { useCopy, useRoot } from "../engine";
import { Cover, Icon } from "../kit";
import { useNav } from "../nav";

/** A product's photo: the studio picture first, else its own, else a drawn shoe or shirt. */
export function ProductPic({ product, size, radius, dim, children }) {
  const blank = <Icon name={product?.productType === "clothing" ? "shirt" : "shoe"} size={Math.round(size * 0.44)} />;
  return (
    <span className="nx-ph" style={{ width: size, height: size, borderRadius: radius }}>
      <span style={{ display: "grid", placeItems: "center", width: "100%", height: "100%", opacity: dim ? .45 : 1 }}>
        {product?.photoUrl ? <StudioPhoto product={product} alt="" fallback={<PrimaryPhoto product={product} alt="" fallback={blank} />} /> : blank}
      </span>
      {children}
    </span>
  );
}
/** The photo on an order: the live product's, else the one saved on the order. */
export function OrderPic({ order, product, size, full }) {
  const saved = order.productPhotoUrl || (/^(data:|http)/.test(order.productPhoto || "") ? order.productPhoto : null);
  return (
    <span className="nx-ph" style={{ width: size, height: size }}>
      <PrimaryPhoto product={product || { id: order.productId, photoUrl: saved }} productId={order.productId ?? product?.id} snapshot={saved} size={full ? "full" : "thumb"} alt=""
        fallback={<Icon name="shoe" size={Math.round((typeof size === "number" ? size : 120) * 0.44)} />} />
    </span>
  );
}

export const initials = (name) => (String(name || "").trim().split(/[\s.@]+/).filter(Boolean).slice(0, 2).map((w) => w[0].toUpperCase()).join("") || "·");
export const personName = (app) => app?.permRecord?.displayName || app?.permRecord?.username || app?.authUser?.displayName || "Staff";

/** Top right of every first screen: who is signed in, with a dot when this device's copy is behind. */
export function Avatar() {
  const nav = useNav(), app = useRoot(), copy = useCopy();
  const st = copy ? mirrorStatus(copy) : "ok";
  return (
    <button type="button" className="nx-ib" aria-label="Your account and this device" onClick={() => nav.setTab("you", {})}>
      <span className="nx-avatar">{initials(personName(app))}</span>
      {st !== "ok" && <span aria-hidden="true" style={{ position: "absolute", right: 6, top: 7, width: 9, height: 9, borderRadius: "50%", background: st === "offline" ? "#8E8E93" : "var(--m-yellow)", boxShadow: "0 0 0 2px var(--m-bg)" }} />}
    </button>
  );
}

/** Photos full screen; swipe sideways between them. */
export function Photos({ photos, onClose }) {
  const last = useRef([]); if (photos?.length) last.current = photos;
  const list = last.current;
  return (
    <Cover open={!!photos?.length} onClose={onClose} title={list.length > 1 ? `${list.length} Photos` : "Photo"}>
      <div style={{ display: "flex", height: "100%", overflowX: "auto", scrollSnapType: "x mandatory", scrollbarWidth: "none" }}>
        {list.map((u) => <div key={u} style={{ flex: "0 0 100%", height: "100%", scrollSnapAlign: "center", display: "grid", placeItems: "center", padding: "0 0 24px" }}><img src={u} alt="" style={{ maxWidth: "100%", maxHeight: "100%", objectFit: "contain", minHeight: 0 }} /></div>)}
      </div>
    </Cover>
  );
}

/** Draw a long list a screenful at a time: the first rows at once, more just before they are needed. */
/** atLeast: a row that must be drawn (the order an alert is about). */
export function useGrow(length, reset, step = 40, atLeast = 0) {
  const [n, setN] = useState(step); const end = useRef(null);
  useLayoutEffect(() => { setN(step); }, [reset, step]);
  useEffect(() => {
    const el = end.current; if (!el || n >= length) return undefined;
    const io = new IntersectionObserver((e) => { if (e.some((x) => x.isIntersecting)) setN((x) => x + step); }, { root: el.closest(".nx-scroll"), rootMargin: "1400px 0px" });
    io.observe(el); return () => io.disconnect();
  }, [n, length, step]);
  return [Math.min(Math.max(n, atLeast), length), <div key="end" ref={end} style={{ height: 1 }} aria-hidden="true" />];
}

/** Rows that stay glide to their new place when one above them leaves. */
export function useGlide() {
  const box = useRef(null), was = useRef(new Map());
  useLayoutEffect(() => {
    const el = box.current; if (!el) return;
    const now = new Map(); const calm = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    for (const row of el.querySelectorAll("[data-glide]")) {
      const k = row.dataset.glide, y = row.offsetTop, old = was.current.get(k); now.set(k, y);
      if (old != null && !calm && Math.abs(old - y) > 1 && Math.abs(old - y) < 900) row.animate([{ transform: `translateY(${old - y}px)` }, { transform: "none" }], { duration: 260, easing: "cubic-bezier(.32,.72,0,1)" });
    }
    was.current = now;
  });
  return box;
}
export const clock = (iso) => { const d = new Date(iso); return Number.isNaN(d.getTime()) ? "" : d.toLocaleTimeString("en-ZA", { hour: "2-digit", minute: "2-digit", hour12: false }); };
