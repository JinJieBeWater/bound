import * as Schema from "effect/Schema";

/** `book.json`: the book's title and the order of volumes and chapters, by id. `extra` volumes (番外) take no numbers. */
export const BookJson = Schema.Struct({
  title: Schema.String,
  volumes: Schema.Array(
    Schema.Struct({
      id: Schema.String,
      extra: Schema.optional(Schema.Boolean),
      chapters: Schema.Array(Schema.String),
    }),
  ),
});
export type BookJson = typeof BookJson.Type;

/**
 * Which part of a Markdown file an edit replaces. `title` and `outline` are frontmatter keys of a chapter (a volume
 * has only `title`), `body` what follows the frontmatter (a volume's body is its outline), `whole` the file.
 */
export const DocumentPart = Schema.Literals(["title", "body", "outline", "whole"]);
export type DocumentPart = typeof DocumentPart.Type;
