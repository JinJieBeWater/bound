import { type TextPart, type Version, NoSuchDocument, VersionNotFound } from "@bunsho/contracts";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as SqlClient from "effect/sql/SqlClient";
import { Events } from "./Events.ts";
import { Manuscript, unzip } from "./Manuscript.ts";
import * as Prose from "./Prose.ts";

const make = Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;
  const manuscript = yield* Manuscript;
  const events = yield* Events;

  /** A document's versions, newest first; the newest is the document as it is now. */
  const versions = Effect.fn("History.versions")(function* (input: { doc: string }) {
    if ((yield* manuscript.kindOfDoc(input.doc)) === undefined) return yield* new NoSuchDocument({ doc: input.doc, part: "text" });
    const rows = yield* sql<{ id: number; at: string; author: string | null; words: number; delta: number }>`
      SELECT id, at, author, words, delta FROM versions WHERE doc = ${input.doc} ORDER BY id DESC`;
    return rows.map((row): Version => ({ ...row }));
  });

  const snapshotAt = Effect.fnUntraced(function* (doc: string, version: number) {
    const row = (yield* sql<{ body: Uint8Array }>`SELECT body FROM versions WHERE id = ${version} AND doc = ${doc}`)[0];
    if (row === undefined) return yield* new VersionNotFound({ doc, version });
    return unzip(row.body);
  });

  const textAt = Effect.fn("History.textAt")(function* (input: { doc: string; part: TextPart; version: number }) {
    return (yield* snapshotAt(input.doc, input.version))[input.part] ?? "";
  });

  const compare = Effect.fn("History.compare")(function* (input: { doc: string; part: TextPart; from: number | null; to: number | null }) {
    const text = (version: number | null) =>
      version === null ? manuscript.read({ doc: input.doc, part: input.part }) : textAt({ ...input, version });
    return Prose.diffChars(yield* text(input.from), yield* text(input.to));
  });

  /** Puts the whole document back as that version had it; the version it replaces stays in the list. */
  const restore = Effect.fn("History.restore")(function* (input: { doc: string; version: number }) {
    yield* manuscript.restore(input.doc, yield* snapshotAt(input.doc, input.version));
  });

  return {
    versions,
    /** A document's versions now, and after each save to it. */
    watchVersions: (input: { doc: string }) => events.watch(versions(input), (e) => e._tag === "Versioned" && e.doc === input.doc),
    textAt,
    compare,
    restore,
  };
});

/** Each document's versions: listing, comparing and restoring them. Manuscript records them with every save. */
export class History extends Context.Service<History, Effect.Success<typeof make>>()("bunsho/History") {
  static readonly layer = Layer.effect(History, make);
}
