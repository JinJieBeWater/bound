import { type DocumentRef, type Version, VersionNotFound } from "@bunsho/contracts";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as SqlClient from "effect/sql/SqlClient";
import { Events } from "./Events.ts";
import { Manuscript, unzip, Writer } from "./Manuscript.ts";
import * as Prose from "./Prose.ts";

const make = Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;
  const manuscript = yield* Manuscript;
  const events = yield* Events;

  /** A text's versions, newest first. */
  const versions = Effect.fn("History.versions")(function* (ref: DocumentRef) {
    yield* manuscript.kindOf(ref, { trashed: true });
    const rows = yield* sql<{ id: number; at: string; author: string | null; words: number; delta: number }>`
      SELECT id, at, author, words, delta FROM versions WHERE doc = ${ref.doc} AND part = ${ref.part} ORDER BY id DESC`;
    return rows.map((row): Version => ({ ...row }));
  });

  const textAt = Effect.fn("History.textAt")(function* (input: DocumentRef & { version: number }) {
    const rows = yield* sql<{ body: Uint8Array }>`
      SELECT body FROM versions WHERE id = ${input.version} AND doc = ${input.doc} AND part = ${input.part}`;
    const row = rows[0];
    if (row === undefined) return yield* new VersionNotFound(input);
    return unzip(row.body);
  });

  /** A version's text, or the text now for null. */
  const textOf = (ref: DocumentRef, version: number | null) => (version === null ? manuscript.read(ref) : textAt({ ...ref, version }));

  const compare = Effect.fn("History.compare")(function* (input: DocumentRef & { from: number | null; to: number | null }) {
    const ref = { doc: input.doc, part: input.part };
    return Prose.diffChars(yield* textOf(ref, input.from), yield* textOf(ref, input.to));
  });

  /** Puts a version's text back as the writer's save, after keeping the text it replaces as a version. */
  const restore = Effect.fn("History.restore")(function* (input: DocumentRef & { version: number }) {
    const ref = { doc: input.doc, part: input.part };
    const text = yield* textAt(input);
    yield* manuscript.checkpoint(ref);
    const now = yield* manuscript.read(ref);
    return yield* manuscript.applyChange({ ...ref, base: now, text, author: Writer });
  });

  return {
    versions,
    /** A text's versions now, and after each new one. */
    watchVersions: (ref: DocumentRef) =>
      events.watch(versions(ref), (e) => e._tag === "Versioned" && e.doc === ref.doc && e.part === ref.part),
    textAt,
    compare,
    restore,
  };
});

/** Each text's versions: listing, comparing and restoring them. Manuscript takes them. */
export class History extends Context.Service<History, Effect.Success<typeof make>>()("bunsho/History") {
  static readonly layer = Layer.effect(History, make);
}
