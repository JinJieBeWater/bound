import { LayoutAnimation, reduceMotion } from "nsh";
import { motion as themeMotion } from "@/lib/ui/theme";

// The design's visual rules as classes over the theme's tokens (theme.json, whose type steps nsh.json's "tailwind"
// declares, as NSH reads a theme's `text-*` only for a step it knows): five type sizes in two weights (400, 600), each
// with one use. Rows are `components/ui/list-item.tsx`. Interface code names these and the theme's colours, not numbers.

/** Type: what the writer writes is set in Songti, the interface in the system font; all of it in grayscale
 * antialiasing, whose lighter strokes keep Songti from thickening on dark. */
export const type = {
  /** A chapter's, lore entry's or book's name over its page: 28, semibold. */
  heading: "font-serif text-heading tracking-heading font-semibold antialiased",
  /** The writing itself: 18 on 34, paragraphs 8 apart. */
  prose: "font-serif text-prose tracking-prose antialiased",
  /** A volume's name on the book's home: the prose's size on 28, semibold. */
  section: "font-serif text-prose leading-7 tracking-heading font-semibold antialiased",
  /** Dialog and page titles: 16, semibold. */
  title: "text-title font-semibold antialiased",
  /** Interface text and outlines: 14; secondary text is told apart by colour, not a smaller size. */
  ui: "text-ui antialiased",
  /** Word counts, chapter ranges, times, group names: 12. */
  meta: "text-meta tabular-nums antialiased",
};

/** The 640 column every page of the main area keeps to, its first line 88 from the window's top. */
export const column = "w-full max-w-(--w-col) pt-(--page-inset)";

/** Rows moving for the next change (a volume folding, a chapter added or gone, the sidebar going): base, and none with
 * reduced motion. */
export function animateLayout() {
  if (!reduceMotion()) LayoutAnimation.configureNext(LayoutAnimation.create(themeMotion.default.duration, "easeInEaseOut", "opacity"));
}

/** The space between paragraphs of prose. */
export const paragraph = "mb-(--gap-prose)";
