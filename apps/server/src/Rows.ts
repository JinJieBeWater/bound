import * as Schema from "effect/Schema";
import * as SchemaGetter from "effect/SchemaGetter";
import * as SqlSchema from "effect/sql/SqlSchema";
import type * as Statement from "effect/sql/Statement";

type Row = Schema.Top & { readonly DecodingServices: never };

/** The rows of a query without parameters, each decoded with `Result`. */
export const all = <S extends Row>(Result: S, execute: () => Statement.Statement<object>) =>
  SqlSchema.findAll({ Request: Schema.Void, Result, execute })();

/** A query keyed by one string (an id), its rows decoded with `Result`. */
export const by = <S extends Row>(
  Result: S,
  execute: (key: string) => Statement.Statement<object>,
) => SqlSchema.findAll({ Request: Schema.String, Result, execute });

/** A text joined from `texts`, which has no row until it is first written: none reads as "". */
export const Text = Schema.NullOr(Schema.String).pipe(
  Schema.decodeTo(Schema.String, {
    decode: SchemaGetter.transform((s) => s ?? ""),
    encode: SchemaGetter.transform((s) => s),
  }),
);

/** A list of strings kept in one column as JSON (a lore entry's aliases). */
export const StringList = Schema.fromJsonString(Schema.Array(Schema.String));
