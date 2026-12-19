/**
 * bound's theme: shadcn Vega (shadcn's default style, `themes/shadcn.ts`) in NSH Gallery's colours, in both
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
  label: "bound (Vega, NSH Gallery colours)",
  extends: shadcn.spec,
  tokens: {
    font: { sans: '-apple-system, BlinkMacSystemFont, "PingFang SC", system-ui, sans-serif' },
    radius: { control: 8, container: 12, modal: 12, curve: "continuous" },
    // NSH Gallery's colours (`lib/ui/base.ts`); the shapes, sizes and states below stay ours.
    fixed: { scrim: "oklch(0 0 0 / 0.45)" },
    light: {
      background: "oklch(0.97399 0.00397 286.326)",
      card: "oklch(1 0 0)",
      popover: "oklch(0.97997 0.00397 286.326)",
      muted: "oklch(0.95222 0.00415 271.369)",
      foreground: "oklch(0.18636 0.01318 264.182)",
      "muted-foreground": "oklch(0.49859 0.01219 261.766)",
      primary: "oklch(0.84755 0.18012 124.318)",
      "primary-foreground": "oklch(0.19339 0.0197 121.819)",
      "primary-ink": "oklch(0.536 0.15368 133.676)",
      secondary: "oklch(0.96724 0.00414 271.369)",
      accent: "oklch(0.93609 0.00346 247.86)",
      border: "oklch(0.84192 0.00298 264.54)",
      line: "oklch(0.89 0.00403 286.32)",
      input: "oklch(0.81386 0.003 264.54)",
      ring: "oklch(0.7307 0.01549 264.473)",
      info: "oklch(0.53418 0.17531 266.181)",
      success: "oklch(0.56078 0.1232 159.355)",
      warning: "oklch(0.5909 0.13245 65.117)",
      destructive: "oklch(0.58301 0.18974 19.874)",
    },
    dark: {
      background: "oklch(0.21297 0.01273 264.257)",
      card: "oklch(0.25145 0.01219 264.328)",
      popover: "oklch(0.25145 0.01219 264.328)",
      muted: "oklch(0.29661 0.01168 264.381)",
      foreground: "oklch(0.95193 0.00289 264.542)",
      "muted-foreground": "oklch(0.69819 0.01118 261.782)",
      primary: "oklch(0.88837 0.16324 123.959)",
      "primary-foreground": "oklch(0.19339 0.0197 121.819)",
      secondary: "oklch(0.32935 0.01092 271.072)",
      accent: "oklch(0.32053 0.01145 264.401)",
      border: "oklch(0.32447 0.01141 264.404)",
      line: "oklch(0.31 0.01156 264.391)",
      input: "oklch(0.3556 0.01115 264.424)",
      ring: "oklch(0.49837 0.01905 262.684)",
      info: "oklch(0.7377 0.13479 263.817)",
      success: "oklch(0.77932 0.14805 162.141)",
      warning: "oklch(0.82449 0.14865 73.346)",
      destructive: "oklch(0.70034 0.19197 18.007)",
    },
    tintAlpha: { light: 0.1, dark: 0.16 },
    tints: {
      light: { primary: "color-mix(in srgb, {primary} 22%, transparent)", warning: "color-mix(in srgb, {warning} 11%, transparent)" },
      dark: { primary: "color-mix(in srgb, {primary} 14%, transparent)" },
    },
  },
  // The gallery's toolbar and well grounds, over shadcn's untinted greys.
  surfaces: {
    chrome: {
      light: { background: "oklch(0.94619 0.00416 271.368)", border: "oklch(0.90146 0.00405 286.318)" },
      dark: { background: "oklch(0.18636 0.01318 264.182)", border: "oklch(0.27221 0.01194 264.355)" },
    },
    inset: {
      light: { background: "oklch(0.96124 0.00414 271.369)" },
      dark: { background: "oklch(0.23027 0.01247 264.293)" },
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
