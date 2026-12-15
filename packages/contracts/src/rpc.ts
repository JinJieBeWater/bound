import * as Schema from "effect/Schema";
import { Rpc, RpcGroup } from "effect/rpc";
import { OpenedBook, RecentBook } from "./book.ts";
import { BookExists, BookInUse, DatabaseFailed, NoBookOpen, NotABook, ServerFailure } from "./errors.ts";

export const ServerInfo = Schema.Struct({ version: Schema.String });
export type ServerInfo = typeof ServerInfo.Type;

/** Every failure a request can end with; each is a tagged error the client can match on. */
export const BunshoError = Schema.Union([NotABook, BookInUse, BookExists, NoBookOpen, DatabaseFailed, ServerFailure]);
export type BunshoError = typeof BunshoError.Type;

const rpc = <const Tag extends string, P extends Schema.Struct.Fields, S extends Schema.Top>(
  tag: Tag,
  payload: P,
  success: S,
) => Rpc.make(tag, { payload, success, error: BunshoError });

/** A request without input. */
const query = <const Tag extends string, S extends Schema.Top>(tag: Tag, success: S) =>
  Rpc.make(tag, { success, error: BunshoError });

/** What belongs to the app, not to one book. */
export class AppRpcs extends RpcGroup.make(
  Rpc.make("ServerInfo", { success: ServerInfo }),
  /** Newest first. */
  query("RecentBooks", Schema.Array(RecentBook)),
  rpc("ForgetBook", { path: Schema.String }, Schema.Void),
  /** `path` is the new `.bunsho` file; it must not exist yet. */
  rpc("CreateBook", { path: Schema.String, title: Schema.String }, OpenedBook),
  rpc("OpenBook", { path: Schema.String }, OpenedBook),
  query("CloseBook", Schema.Void),
) {}

/** Requests on the open book; each fails `NoBookOpen` when none is. */
export class BookRpcs extends RpcGroup.make() {}

export const BunshoRpcs = AppRpcs.merge(BookRpcs);
