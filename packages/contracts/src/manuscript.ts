import * as Schema from "effect/Schema";

/** The book's synopsis (总纲): one document with only `text`. */
export const SYNOPSIS = "synopsis";
/** What the writer tells agents (写作规范 and the like): one document with only `text`, shown with every table of contents an agent reads. */
export const AGENT_NOTES = "agent-notes";

/**
 * Which text of a document. A chapter has `title`, `outline` and `text`; a volume `title` and `outline`;
 * a lore entry `title` (its name) and `text`; the synopsis and the agent notes only `text`.
 */
export const TextPart = Schema.Literals(["title", "outline", "text"]);
export type TextPart = typeof TextPart.Type;

/** One text of the book: a chapter, volume or lore entry by id, or `synopsis` / `agent-notes`, and the part. */
export const DocumentRef = Schema.Struct({ doc: Schema.String, part: TextPart });
export type DocumentRef = typeof DocumentRef.Type;

/** An edit: `base` is the text the edit started from, `text` what it became. */
export const ApplyChangeInput = Schema.Struct({
  ...DocumentRef.fields,
  base: Schema.String,
  text: Schema.String,
});
export type ApplyChangeInput = typeof ApplyChangeInput.Type;

/** The text now reads `text`: the edit merged by sentence with the text as it was; where both changed one sentence, the edit's wins. */
export const ApplyResult = Schema.TaggedStruct("Saved", { text: Schema.String });
export type ApplyResult = typeof ApplyResult.Type;

/** No such document, it has no such part, or it is in the recycle bin. */
export class NoSuchDocument extends Schema.TaggedError<NoSuchDocument>()("NoSuchDocument", {
  doc: Schema.String,
  part: TextPart,
}) {}
