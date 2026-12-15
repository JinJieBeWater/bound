import { Image, token } from "nsh";

// Lucide's icons (as T3 Code uses them), drawn as template images tinted with a theme color.
const PATHS = {
  "chevron-right": "M9 18l6-6-6-6",
  "chevron-down": "M6 9l6 6 6-6",
  "chevron-left": "M15 18l-6-6 6-6",
  plus: "M5 12h14M12 5v14",
  "panel-left": "M3 3h18v18H3zM9 3v18",
  search: "M11 19a8 8 0 1 0 0-16 8 8 0 0 0 0 16zM21 21l-4.3-4.3",
  history: "M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8M3 3v5h5M12 7v5l4 2",
  "rotate-ccw": "M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8M3 3v5h5",
  x: "M18 6L6 18M6 6l12 12",
  copy: "M8 8h12v12H8zM4 16V4h12",
} as const;

export type IconName = keyof typeof PATHS;

const svg = (d: string) =>
  `data:image/svg+xml;utf8,${encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="black" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="${d}"/></svg>`,
  )}`;

export function Icon(props: { name: IconName; size?: number; color?: "muted-foreground" | "foreground" | "primary-foreground" }) {
  const size = props.size ?? 16;
  return <Image src={svg(PATHS[props.name])} style={{ width: size, height: size, tintColor: token(props.color ?? "muted-foreground") }} />;
}
