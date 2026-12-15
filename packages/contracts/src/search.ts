import * as Schema from "effect/Schema";
import { TextPart } from "./manuscript.ts";

/** A hit; `line` and `column` (UTF-16, from 0) count within the text, as the editor shows it. */
export const SearchHit = Schema.Struct({
  doc: Schema.String,
  part: TextPart,
  line: Schema.Number,
  column: Schema.Number,
  /** The hit's line, shortened around the hit. */
  snippet: Schema.String,
});
export type SearchHit = typeof SearchHit.Type;
