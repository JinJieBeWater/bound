/**
 * bunsho's theme: T3 Code's palette over shadcn neutral (`themes/shadcn.ts`), in both appearances. The same values
 * are in `theme.json`, which the build reads for the classes (`bg-sidebar` and the rest).
 */
import { defineTheme } from "../lib/ui/schema";
import { shadcn } from "./shadcn";

export const bunsho = defineTheme({
  id: "bunsho",
  label: "bunsho (T3 Code)",
  extends: shadcn.spec,
  tokens: {
    light: {
      background: "#fcfcfc",
      card: "#ffffff",
      popover: "#ffffff",
      muted: "#fafafa",
      foreground: "#18181b",
      "muted-foreground": "#71717a",
      primary: "oklch(0.488 0.217 264)",
      "primary-foreground": "#ffffff",
      secondary: "#fafafa",
      accent: "#f4f4f5",
      border: "#e4e4e7",
      line: "#e4e4e7",
      input: "#d4d4d8",
      ring: "oklch(0.488 0.217 264)",
      destructive: "#ef4444",
    },
    dark: {
      background: "#000000",
      card: "#121212",
      popover: "#121212",
      muted: "rgba(255,255,255,0.03)",
      foreground: "#f5f5f5",
      "muted-foreground": "#a3a3a3",
      primary: "oklch(0.571 0.21 264)",
      "primary-foreground": "#ffffff",
      secondary: "rgba(255,255,255,0.03)",
      accent: "rgba(255,255,255,0.04)",
      border: "rgba(255,255,255,0.08)",
      line: "rgba(255,255,255,0.08)",
      input: "rgba(255,255,255,0.11)",
      ring: "oklch(0.571 0.21 264)",
      destructive: "#f05252",
    },
  },
});

export default bunsho;
