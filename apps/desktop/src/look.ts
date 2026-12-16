// The design's visual rules as classes over the theme's tokens (theme.json, whose type steps nsh.json's "tailwind"
// declares, as NSH reads a theme's `text-*` only for a step it knows): the six type sizes, each with one use, and the
// rows every list shares. Interface code names these and the theme's colours, not numbers.

/** Type: what the writer writes is set in Songti, the interface in the system font; all of it in grayscale
 * antialiasing, whose lighter strokes keep Songti from thickening on dark. */
export const type = {
  /** A chapter's, lore entry's or book's name over its page: 28, semibold. */
  heading: "font-serif text-heading tracking-heading font-semibold antialiased",
  /** The writing itself: 18 on 34, paragraphs 8 apart. */
  prose: "font-serif text-prose tracking-prose antialiased",
  /** A volume's name on the book's home: the prose's size on 24, semibold. */
  section: "font-serif text-prose leading-6 tracking-heading font-semibold antialiased",
  /** Dialog and page titles: 16, medium. */
  title: "text-title font-medium antialiased",
  /** Interface text, a chapter page's outline: 14. */
  ui: "text-ui antialiased",
  /** Outlines in the table of contents, a lore card's text: 13. */
  note: "text-note antialiased",
  /** Word counts, chapter ranges, times, group names: 12. */
  meta: "text-meta tabular-nums antialiased",
};

/** The 640 column every page of the main area keeps to, its first line 88 from the window's top. */
export const column = "w-(--w-col) pt-(--page-inset)";

/** The space between paragraphs of prose. */
export const paragraph = "mb-(--gap-prose)";

/** A row of a list: 36 high, its text 12 in from its fill; hover and current fills. */
export const row = (current = false) =>
  `min-h-(--h-ctl) flex-row items-center gap-1.5 rounded-md px-3 py-2 ${current ? "bg-chosen" : "hover:bg-hover"}`;
