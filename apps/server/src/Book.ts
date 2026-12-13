import { BookJson } from "@bunsho/contracts";
import * as Context from "effect/Context";
import * as Schema from "effect/Schema";

/** The folder of the open book. Every service built for one book (see `Library`) reads it from here. */
export class Book extends Context.Service<Book, { readonly dir: string }>()("bunsho/Book") {}

export const decodeBookJson = Schema.decodeUnknownEffect(Schema.fromJsonString(BookJson));
