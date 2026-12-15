import * as Schema from "effect/Schema";

/** One lore entry (设定). Its name is the `title` text of the entry; its text is `text`. */
export const LoreEntry = Schema.Struct({
  id: Schema.String,
  name: Schema.String,
  /** The writer's own path of categories, like `人物/主角`; "" for none. */
  category: Schema.String,
  /** Other names it goes by, matched like its name. */
  aliases: Schema.Array(Schema.String),
});
export type LoreEntry = typeof LoreEntry.Type;
