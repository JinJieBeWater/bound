import * as Schema from "effect/Schema";

/** The prose fonts the system has: 宋体, 苹方, 楷体, 圆体, the system's sans. */
export const ProseFont = Schema.Literals(["songti", "pingfang", "kaiti", "yuanti", "system"]);
export type ProseFont = typeof ProseFont.Type;

/**
 * The writer's preferences, the app's and not a book's: kept in the root database, in force as soon as they change.
 * `booksDir` is where new books go, the default folder until the writer picks another.
 */
export const Preferences = Schema.Struct({
  autoUpdate: Schema.Boolean,
  installOnQuit: Schema.Boolean,
  booksDir: Schema.String,
  /** What a launch opens: the book open when bunsho last quit, or the shelf. */
  launch: Schema.Literals(["lastBook", "shelf"]),
  appearance: Schema.Literals(["system", "light", "dark"]),
  translucentSidebar: Schema.Boolean,
  proseFont: ProseFont,
  proseSize: Schema.Literals([16, 18, 20, 22]),
  leading: Schema.Literals(["compact", "standard", "loose"]),
  column: Schema.Literals(["narrow", "standard", "wide"]),
});
export type Preferences = typeof Preferences.Type;

/** The preferences a change sets; the folder for new books is set by choosing it (`ChooseBooksDir`). */
export const PreferencesChange = Schema.Struct({
  autoUpdate: Schema.optional(Preferences.fields.autoUpdate),
  installOnQuit: Schema.optional(Preferences.fields.installOnQuit),
  launch: Schema.optional(Preferences.fields.launch),
  appearance: Schema.optional(Preferences.fields.appearance),
  translucentSidebar: Schema.optional(Preferences.fields.translucentSidebar),
  proseFont: Schema.optional(Preferences.fields.proseFont),
  proseSize: Schema.optional(Preferences.fields.proseSize),
  leading: Schema.optional(Preferences.fields.leading),
  column: Schema.optional(Preferences.fields.column),
});
export type PreferencesChange = typeof PreferencesChange.Type;
