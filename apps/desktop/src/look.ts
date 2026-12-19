import { LayoutAnimation, reduceMotion } from "nsh";
import type { Preferences } from "@bound/contracts";
import { motion as themeMotion } from "@/lib/ui/theme";
import { prefs } from "./prefs.ts";

// The design's visual rules as classes over the theme's tokens (theme.json, whose type steps nsh.json's "tailwind"
// declares, as NSH reads a theme's `text-*` only for a step it knows): five type sizes in two weights (400, 600), each
// with one use. Rows are `components/ui/list-item.tsx`. Interface code names these and the theme's colours, not numbers.

/** Type: what the writer writes is set in Songti, the interface in the system font; all of it in grayscale
 * antialiasing, whose lighter strokes keep Songti from thickening on dark. */
export const type = {
  /** A chapter's, lore entry's or book's name over its page: 28, semibold. */
  heading: "font-serif text-heading tracking-heading font-semibold antialiased",
  /** A volume's name on the book's home: the prose's size on 28, semibold. */
  section: "font-serif text-prose leading-7 tracking-heading font-semibold antialiased",
  /** Dialog and page titles: 16, semibold. */
  title: "text-title font-semibold antialiased",
  /** Interface text and outlines: 14; secondary text is told apart by colour, not a smaller size. */
  ui: "text-ui antialiased",
  /** Word counts, chapter ranges, times, group names: 12. */
  meta: "text-meta tabular-nums antialiased",
};

// 设置 › 写作: whole class names, as NSH reads only the classes it finds in the source.
const FONT = {
  songti: "font-serif",
  pingfang: "font-pingfang",
  kaiti: "font-kaiti",
  yuanti: "font-yuanti",
  system: "font-sans",
};
const SIZE = { 16: "text-[16px]", 18: "text-prose", 20: "text-[20px]", 22: "text-[22px]" };
// Each size at 1.65, 1.9 and 2.15, rounded.
const LEADING = {
  16: { compact: "leading-[26px]", standard: "leading-[30px]", loose: "leading-[34px]" },
  18: { compact: "leading-[30px]", standard: "leading-[34px]", loose: "leading-[39px]" },
  20: { compact: "leading-[33px]", standard: "leading-[38px]", loose: "leading-[43px]" },
  22: { compact: "leading-[36px]", standard: "leading-[42px]", loose: "leading-[47px]" },
};
const WIDTH = { narrow: "max-w-[560px]", standard: "max-w-(--w-col)", wide: "max-w-[720px]" };
const WIDTH_PX = { narrow: 560, standard: 640, wide: 720 };

type Typesetting = Pick<Preferences, "proseFont" | "proseSize" | "leading">;
const DEFAULT: Typesetting = { proseFont: "songti", proseSize: 18, leading: "standard" };

/** The writing itself in the writer's font, size and leading (Songti 18 on 34 until they choose), paragraphs 8 apart. */
export const prose = (p: Typesetting = prefs() ?? DEFAULT) =>
  `${FONT[p.proseFont]} ${SIZE[p.proseSize]} ${LEADING[p.proseSize][p.leading]} tracking-prose antialiased`;

/** The column's width every page of the main area keeps to: 640 until the writer picks 560 or 720. */
export const columnWidth = () => `w-full ${WIDTH[prefs()?.column ?? "standard"]}`;

/** Numeric counterpart of `columnWidth` for calculating the wide-screen margin spread. */
export const columnMax = () => WIDTH_PX[prefs()?.column ?? "standard"];

/** The column with its first line 88 from the window's top. */
export const column = () => `${columnWidth()} pt-(--page-inset)`;

/** The sidebar's ground: the system material, or an opaque grey when the writer turned it off. */
export const sidebarGround = () =>
  prefs()?.translucentSidebar === false ? "bg-sidebar-solid" : "bg-sidebar";

/** Rows moving for the next change the writer asked for (a volume or category folding, the lore card growing): base
 * unless said, and none with reduced motion. */
export function animateLayout(timing = themeMotion.base) {
  if (!reduceMotion())
    LayoutAnimation.configureNext(
      LayoutAnimation.create(timing.duration, "easeInEaseOut", "opacity"),
    );
}

/** The space between paragraphs of prose. */
export const paragraph = "mb-(--gap-prose)";
