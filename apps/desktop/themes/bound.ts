/**
 * bound's theme: NSH Gallery (`lib/ui/base.ts`), its colours, shadows and surface finish, with the design's own
 * shapes, sizes and motion over it. `theme.json` holds the same colours and the rest of the rules (the serif, the type
 * sizes, the column and bar sizes) as tokens the interface's classes name; this file is what the components read at
 * run time.
 */
import { nshGallery } from "../lib/ui/base";
import { defineTheme } from "../lib/ui/schema";

export const bound = defineTheme({
  id: "bound",
  label: "bound (NSH Gallery)",
  extends: nshGallery.spec,
  tokens: {
    font: { sans: '-apple-system, BlinkMacSystemFont, "PingFang SC", system-ui, sans-serif' },
    radius: { control: 8, container: 12, modal: 12, curve: "continuous" },
  },
  // Sizes md 32 / sm 28 / xs 20; the button's padding, gap and radius per size are in `components/ui/button.tsx`.
  metrics: {
    height: { pointer: { sm: 28, md: 32, lg: 32 } },
    icon: { pointer: { sm: 14, md: 16, lg: 16 } },
  },
  // A button's corner follows its size: 8 at md, half that at sm.
  controls: {
    button: { corner: { sm: 4, md: 8, lg: 8 } },
    // ⌘K's rows mark the query's matches in the lime, which a lime highlight would swallow.
    list: { option: { highlight: "accent" } },
  },
  motion: {
    presets: {
      // Floating surfaces come in as T3 Code's do: a quick fade from 0.98, no travel.
      popoverEnter: { fromScale: 0.98, fromY: 0, timing: "fast" },
      dialogEnter: { fromScale: 0.98, fromY: 0, timing: "fast" },
      indicatorGlide: { timing: "base" },
      themeSwitch: { kind: "none", duration: 0 },
    },
  },
});

export default bound;
