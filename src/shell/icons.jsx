// One icon set for the rebuilt screens: 24-unit grid, 1.9 stroke, round ends (S145-REDESIGN).
import React from "react";
const P = {
  home: <><path d="M3.5 10.8 12 3.8l8.5 7V19a1.8 1.8 0 0 1-1.8 1.8H5.3A1.8 1.8 0 0 1 3.5 19z" /><path d="M9.5 20.6v-6h5v6" /></>,
  bag: <><path d="M5.2 8h13.6l1 11a1.8 1.8 0 0 1-1.8 2H6a1.8 1.8 0 0 1-1.8-2z" /><path d="M8.5 10.5V7a3.5 3.5 0 0 1 7 0v3.5" /></>,
  box: <><path d="M12 3 20.5 7.5v9L12 21l-8.5-4.5v-9z" /><path d="M3.8 7.7 12 12l8.2-4.3M12 12v8.8" /></>,
  restock: <><path d="M20.2 11.2A8.3 8.3 0 0 0 5.6 6.4L3.5 8.6" /><path d="M3.5 4v4.6h4.6" /><path d="M3.8 12.8a8.3 8.3 0 0 0 14.6 4.8l2.1-2.2" /><path d="M20.5 20v-4.6h-4.6" /></>,
  pin: <><path d="M12 21.2s7-6.2 7-11.4a7 7 0 1 0-14 0c0 5.2 7 11.4 7 11.4z" /><circle cx="12" cy="9.8" r="2.6" /></>,
  barcode: <path d="M4 5.5v13M7.4 5.5v13M10.4 5.5v13M14 5.5v13M16.8 5.5v13M20 5.5v13" />,
  tag: <><path d="M20 13.4 13.4 20a2 2 0 0 1-2.8 0L3.2 12.6V3.2h9.4l7.4 7.4a2 2 0 0 1 0 2.8z" /><circle cx="7.9" cy="7.9" r="1.3" /></>,
  back: <path d="M14.8 5.2 8 12l6.8 6.8" />,
  go: <path d="M9.2 5.2 16 12l-6.8 6.8" />,
  down: <path d="m6 9.2 6 6 6-6" />,
  plus: <path d="M12 5v14M5 12h14" />,
  minus: <path d="M5 12h14" />,
  check: <path d="m4.8 12.8 4.7 4.7L19.4 7" />,
  close: <path d="M6 6l12 12M18 6 6 18" />,
  search: <><circle cx="10.8" cy="10.8" r="6.8" /><path d="m20.2 20.2-4.5-4.5" /></>,
  expand: <><path d="M14.5 4H20v5.5M9.5 20H4v-5.5M20 4l-6.4 6.4M4 20l6.4-6.4" /></>,
  photos: <><rect x="3.5" y="3.5" width="17" height="17" rx="3" /><circle cx="9" cy="9" r="1.6" /><path d="m20 15.2-4.6-4.6L5.6 20" /></>,
  swap: <><path d="m16.5 3.5 4 4-4 4" /><path d="M20.5 7.5h-13a4 4 0 0 0-4 4" /><path d="m7.5 20.5-4-4 4-4" /><path d="M3.5 16.5h13a4 4 0 0 0 4-4" /></>,
  bell: <><path d="M18 9a6 6 0 0 0-12 0c0 6-2.4 7.6-2.4 7.6h16.8S18 15 18 9" /><path d="M10.2 20a2 2 0 0 0 3.6 0" /></>,
  grid: <><rect x="4" y="4" width="6.6" height="6.6" rx="1.8" /><rect x="13.4" y="4" width="6.6" height="6.6" rx="1.8" /><rect x="4" y="13.4" width="6.6" height="6.6" rx="1.8" /><rect x="13.4" y="13.4" width="6.6" height="6.6" rx="1.8" /></>,
  history: <><path d="M3.6 12a8.4 8.4 0 1 0 2.6-6.1L3.6 8.4" /><path d="M3.6 3.8v4.6h4.6M12 7.6V12l3 1.8" /></>,
  arrow: <path d="M5 12h14M13 6l6 6-6 6" />,
  up: <path d="M12 19V5M6 11l6-6 6 6" />,
  person: <><circle cx="12" cy="8" r="3.8" /><path d="M4.6 20.4a7.4 7.4 0 0 1 14.8 0" /></>,
  dress: <path d="M16 4l-4 4-4-4M3 7l5-3h8l5 3M3 7v13a1 1 0 0 0 1 1h16a1 1 0 0 0 1-1V7M3 7l4 4M21 7l-4 4" />,
  send: <><path d="M21.5 2.5 11 13" /><path d="m21.5 2.5-6.8 19L11 13 2.5 9.3z" /></>,
  list: <><rect x="5" y="4" width="14" height="17" rx="2.6" /><path d="M9 3h6v3H9zM8.8 11h6.4M8.8 15h4.4" /></>,
  screen: <><rect x="3" y="4.5" width="18" height="12.5" rx="2.4" /><path d="M8.5 21h7M12 17v4" /></>,
  handbox: <><path d="M20 7l-8-4-8 4v10l8 4 8-4z" /><path d="m4 7 8 4 8-4M12 11v10M8 5l8 4" /></>,
};
export function Icon({ name, size = 24, style, className }) {
  return <svg className={className} width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" style={style}>{P[name] || null}</svg>;
}
