// Inline SVG icons for the Stock Locator (stroke style, no external assets).
import React from "react";

const base = { fill: "none", stroke: "currentColor", strokeWidth: 1.7, strokeLinecap: "round", strokeLinejoin: "round", "aria-hidden": true, focusable: false };

export const ChevronLeft = ({ size = 22 }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" {...base} strokeWidth={2.2}><path d="M15 5l-7 7 7 7" /></svg>
);
export const ChevronRight = ({ size = 18 }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" {...base} strokeWidth={2.2}><path d="M9 5l7 7-7 7" /></svg>
);
export const SearchIcon = ({ size = 22 }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" {...base} strokeWidth={1.9}><circle cx="11" cy="11" r="7.5" /><path d="M21 21l-4.6-4.6" /></svg>
);
export const CloseIcon = ({ size = 14 }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" {...base} strokeWidth={3}><path d="M6 6l12 12M18 6L6 18" /></svg>
);
export const CubeIcon = ({ size = 26 }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" {...base}><path d="M12 2.8l8 4.4v9.6l-8 4.4-8-4.4V7.2z" /><path d="M4 7.2l8 4.4 8-4.4M12 11.6v9.6" /></svg>
);
export const WarehouseIcon = ({ size = 26 }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" {...base}><path d="M3 9.5L12 4l9 5.5V20H3z" /><path d="M7.5 20v-6.5h9V20M7.5 16h9" /></svg>
);
export const ShopIcon = ({ size = 26 }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" {...base}><path d="M4 9.5L5.6 4h12.8L20 9.5" /><path d="M4 9.5c0 1.4 1.1 2.4 2.4 2.4s2.4-1 2.4-2.4c0 1.4 1.1 2.4 3.2 2.4s3.2-1 3.2-2.4c0 1.4 1.1 2.4 2.4 2.4S20 10.900 20 9.5" /><path d="M5.500 12v8h13v-8M10 20v-4h4v4" /></svg>
);
export const TruckIcon = ({ size = 26 }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" {...base}><path d="M2.5 6.5h11v10h-11zM13.500 10h4.200l3.300 3.300v3.200h-7.500z" /><circle cx="7" cy="17.500" r="1.800" /><circle cx="17" cy="17.500" r="1.800" /></svg>
);

export function LocationIcon({ id, size = 26 }) {
  if (id === "central") return <WarehouseIcon size={size} />;
  if (id === "in_transit") return <TruckIcon size={size} />;
  if (id === "hub1" || id === "hub2" || id === "hub3") return <CubeIcon size={size} />;
  return <ShopIcon size={size} />;
}
