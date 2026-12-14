import * as Schema from "effect/Schema";

/** One lore file (设定): its name is the file name, its category the folders under `lore/` ("" at the top). */
export const LoreEntry = Schema.Struct({
  path: Schema.String,
  name: Schema.String,
  category: Schema.String,
  /** Other names it goes by, from the file's optional `aliases` frontmatter. */
  aliases: Schema.Array(Schema.String),
});
export type LoreEntry = typeof LoreEntry.Type;
