import * as Schema from "effect/Schema";
import { DocumentPart } from "./book.ts";

/** A hit; `line` and `column` (UTF-16, from 0) count within the part's text, as the editor shows it. */
export const SearchHit = Schema.Struct({
  path: Schema.String,
  part: DocumentPart,
  line: Schema.Number,
  column: Schema.Number,
  /** The hit's line, shortened around the hit. */
  snippet: Schema.String,
});
export type SearchHit = typeof SearchHit.Type;
