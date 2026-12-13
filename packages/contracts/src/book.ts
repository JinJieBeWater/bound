import * as Schema from "effect/Schema";

/** `book.json`: the book's title and the order of volumes and chapters, by name. */
export const BookJson = Schema.Struct({
  title: Schema.String,
  volumes: Schema.Array(
    Schema.Struct({
      name: Schema.String,
      chapters: Schema.Array(Schema.String),
    }),
  ),
});
export type BookJson = typeof BookJson.Type;

/** Which part of a Markdown file an edit replaces: a chapter's body or outline, or the whole file (outlines, notes). */
export const DocumentPart = Schema.Literals(["body", "outline", "whole"]);
export type DocumentPart = typeof DocumentPart.Type;
