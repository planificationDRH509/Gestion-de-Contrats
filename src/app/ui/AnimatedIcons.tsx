import { Settings } from "lucide-react";
import "./iconMotion.css";

const strokes = {
  viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", strokeWidth: 2,
  strokeLinecap: "round", strokeLinejoin: "round", "aria-hidden": true
} as const;

const drawings = {
  description: <>
    <path d="M6 2.5h8L20 8.5V19.5a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2v-15a2 2 0 0 1 2-2Z" />
    <path d="M13.5 3v4a2 2 0 0 0 2 2h4" />
    <path className="icon-ink" pathLength="1" d="M8 12.5h8" />
    <path className="icon-ink" pathLength="1" d="M8 16.5h5" />
  </>,
  folder: <>
    <path d="M3 18V6a2 2 0 0 1 2-2h4l3 3h6a2 2 0 0 1 2 2v1" />
    <path className="icon-folder-edge" d="M20 10v3" opacity="0" />
    <path className="icon-flap" d="M3 18v-6a2 2 0 0 1 2-2h13a2 2 0 0 1 2 2v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2Z" />
  </>,
  inventory_2: <>
    <path d="M4 9v10a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9ZM10 13h4" />
    <rect className="icon-lid" x="2" y="4" width="20" height="5" rx="1.5" />
  </>,
  add_circle: <>
    <circle cx="12" cy="12" r="9.5" />
    <path className="icon-plus" d="M7.5 12h9M12 7.5v9" />
  </>,
  checklist: <>
    <path d="M13 7h8m-8 10h8" />
    <path className="icon-ink" pathLength="1" d="m2.5 7 2.3 2.3 4.5-5" />
    <path className="icon-ink" pathLength="1" d="m2.5 17 2.3 2.3 4.5-5" />
  </>,
  analytics: <>
    <path d="M3 3.5v15a2 2 0 0 0 2 2h16" />
    <g className="icon-bars" strokeWidth="3">
      <path d="M8 15.5v-5" /><path d="M13.5 15.5v-11" /><path d="M19 15.5v-8" />
    </g>
  </>,
  badge: <>
    <rect x="2" y="6" width="20" height="15" rx="2.5" />
    <path d="M10 6V3h4v3M14.5 12h3.5m-3.5 4h2.5" />
    <circle cx="8" cy="11.5" r="1.5" />
    <path d="M5.5 17a3 3 0 0 1 5 0" />
  </>,
  account: <>
    <circle cx="12" cy="12" r="9.5" />
    <circle className="icon-head" cx="12" cy="10" r="3" />
    <path d="M5.5 18.5a8 8 0 0 1 13 0" />
  </>
};

export type NavigationSymbol = keyof typeof drawings | "settings";

export function NavigationIcon({ name, size = 20 }: { name: NavigationSymbol; size?: number }) {
  if (name === "settings") return <Settings className="nav-icon" size={size} aria-hidden />;
  return <svg {...strokes} className={`nav-icon nav-icon-${name}`} width={size} height={size}>
    {drawings[name]}
  </svg>;
}

export function FilterIcon() {
  return <svg {...strokes} className="filter-sliders" width="16" height="16">
    <path d="M2 5h20M2 12h20M2 19h20" />
    <g strokeWidth="3">
      <path d="M15 3v4M17 17v4" />
      <path d="M8 10v4" />
    </g>
  </svg>;
}
