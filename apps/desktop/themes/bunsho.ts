/**
 * bunsho's theme: shadcn Vega (shadcn's default style, `themes/shadcn.ts`) in T3 Code's neutral greys, in both
 * appearances, as the design's visual rules set them. `theme.json` holds the same colours and the rest of the rules
 * (the serif, the type sizes, the column and bar sizes) as tokens the interface's classes name; this file is what the
 * components read at run time.
 */
import { defineTheme } from "../lib/ui/schema";
import { shadcn } from "./shadcn";

const elevation = (alpha: number) => {
  const lift = `0 10px 15px -3px rgba(0,0,0,${alpha}), 0 4px 6px -4px rgba(0,0,0,${alpha})`;
  return { sm: "0 1px 2px rgba(0,0,0,0.05)", md: "0 1px 2px rgba(0,0,0,0.05)", lg: lift, xl: lift, inset: null, edgeSurface: null, edgeAccent: null };
};

export const bunsho = defineTheme({
  id: "bunsho",
  label: "bunsho (Vega, T3 Code greys)",
  extends: shadcn.spec,
  tokens: {
    font: { sans: '-apple-system, BlinkMacSystemFont, "PingFang SC", system-ui, sans-serif' },
    radius: { control: 8, container: 12, modal: 12, curve: "continuous" },
    fixed: { scrim: "rgba(0,0,0,0.2)" },
    light: {
      background: "#fcfcfc",
      card: "#ffffff",
      popover: "#ffffff",
      muted: "rgba(24,24,27,0.07)",
      foreground: "#18181b",
      "muted-foreground": "#6b6b74",
      primary: "oklch(0.488 0.217 264)",
      "primary-foreground": "#ffffff",
      secondary: "rgba(24,24,27,0.07)",
      accent: "rgba(24,24,27,0.07)",
      border: "rgba(24,24,27,0.09)",
      line: "rgba(24,24,27,0.09)",
      input: "rgba(24,24,27,0.09)",
      ring: "oklch(0.488 0.217 264)",
      destructive: "#dc2626",
    },
    dark: {
      background: "#161617",
      card: "#1f1f21",
      popover: "#1f1f21",
      muted: "rgba(255,255,255,0.07)",
      foreground: "#ededed",
      "muted-foreground": "#8a8a93",
      primary: "oklch(0.571 0.21 264)",
      "primary-foreground": "#ffffff",
      secondary: "rgba(255,255,255,0.07)",
      accent: "rgba(255,255,255,0.07)",
      border: "rgba(255,255,255,0.08)",
      line: "rgba(255,255,255,0.08)",
      input: "rgba(255,255,255,0.08)",
      ring: "oklch(0.571 0.21 264)",
      destructive: "#f87171",
    },
  },
  // Buttons, inputs, tabs and rows 36 high, a button in a floating bar 32.
  metrics: {
    height: { pointer: { sm: 32, md: 36, lg: 36 } },
    icon: { pointer: { sm: 14, md: 14, lg: 18 } },
  },
  elevation: { light: elevation(0.08), dark: elevation(0.4) },
});

export default bunsho;
