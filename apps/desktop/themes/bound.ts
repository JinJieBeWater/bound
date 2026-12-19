/**
 * bound's theme: shadcn Vega (shadcn's default style, `themes/shadcn.ts`) in T3 Code's neutral greys, in both
 * appearances, as the design's visual rules set them. `theme.json` holds the same colours and the rest of the rules
 * (the serif, the type sizes, the column and bar sizes) as tokens the interface's classes name; this file is what the
 * components read at run time.
 */
import { defineTheme } from "../lib/ui/schema";
import { shadcn } from "./shadcn";

const elevation = (sm: string, md: string, lg: string) => ({ sm, md, lg, xl: lg, inset: null, edgeSurface: null, edgeAccent: null });

// The board's state table: one grey at rising strength, hover 4% < current 7% < press 10%.
const wash = (alpha: number) => ({ color: "foreground", alpha }) as const;

export const bound = defineTheme({
  id: "bound",
  label: "bound (Vega, T3 Code greys)",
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
      "muted-foreground": "#52525b",
      primary: "#b4e04a",
      "primary-foreground": "#13160c",
      secondary: "rgba(24,24,27,0.07)",
      accent: "rgba(24,24,27,0.07)",
      border: "rgba(24,24,27,0.09)",
      line: "rgba(24,24,27,0.09)",
      input: "rgba(24,24,27,0.5)",
      ring: "#4a840a",
      destructive: "#b91c1c",
    },
    dark: {
      background: "#161617",
      card: "#1f1f21",
      popover: "#1f1f21",
      muted: "rgba(255,255,255,0.07)",
      foreground: "#ededed",
      "muted-foreground": "#a1a1aa",
      primary: "#c4ec6a",
      "primary-foreground": "#13160c",
      secondary: "rgba(255,255,255,0.07)",
      accent: "rgba(255,255,255,0.07)",
      border: "rgba(255,255,255,0.08)",
      line: "rgba(255,255,255,0.08)",
      input: "rgba(255,255,255,0.35)",
      ring: "#c8f26d",
      destructive: "#f87171",
    },
  },
  // Sizes md 32 / sm 28 / xs 20; the button's padding, gap and radius per size are in `components/ui/button.tsx`.
  metrics: {
    height: { pointer: { sm: 28, md: 32, lg: 32 } },
    icon: { pointer: { sm: 14, md: 16, lg: 16 } },
  },
  elevation: {
    light: elevation(
      "0 1px 2px rgba(0,0,0,0.06)",
      "0 10px 15px -3px rgba(0,0,0,0.08), 0 4px 6px -4px rgba(0,0,0,0.08)",
      "0 20px 25px -5px rgba(0,0,0,0.12), 0 8px 10px -6px rgba(0,0,0,0.1)",
    ),
    dark: elevation(
      "0 1px 2px rgba(0,0,0,0.3)",
      "0 10px 15px -3px rgba(0,0,0,0.4), 0 4px 6px -4px rgba(0,0,0,0.4)",
      "0 20px 25px -5px rgba(0,0,0,0.55), 0 8px 10px -6px rgba(0,0,0,0.5)",
    ),
  },
  feedback: {
    hover: {
      fill: wash(0.04),
      surface: { shadow: "sm", light: { background: wash(0.04) }, dark: { background: wash(0.04) } },
    },
    // Buttons press to 0.97 on a soft settle and deepen to the press wash; rows do not scale.
    press: {
      scale: 0.97,
      compactScale: 0.97,
      surface: { light: { background: wash(0.1) }, dark: { background: wash(0.1) } },
    },
    passive: { restOpacity: 0.5, pressedOpacity: 0.7, valueOpacity: 0.6 },
  },
  // A button's corner follows its size: 8 at md, half that at sm. No button rests on a shadow, and the chosen tab
  // has no edge in the dark either: on the paper only fields and floating surfaces draw a line.
  controls: {
    button: { corner: { sm: 4, md: 8, lg: 8 }, shade: "none" },
    tabs: { indicator: { dark: { background: "rgba(255,255,255,0.14)", border: "transparent" } } },
  },
  motion: {
    instant: { duration: 120, easing: "out-cubic" },
    fast: { duration: 180, easing: "out-cubic" },
    base: { duration: 240, easing: "out-cubic" },
    slow: { duration: 360, easing: "out-cubic" },
    slower: { duration: 500, easing: "out-cubic" },
    presets: {
      // Floating surfaces come in as T3 Code's do: a quick fade from 0.98, no travel.
      popoverEnter: { fromScale: 0.98, fromY: 0, timing: "fast" },
      dialogEnter: { fromScale: 0.98, fromY: 0, timing: "fast" },
      indicatorGlide: { timing: "base" },
      press: { timing: { duration: 180, easing: "soft-settle" } },
      themeSwitch: { kind: "none", duration: 0 },
    },
  },
});

export default bound;
