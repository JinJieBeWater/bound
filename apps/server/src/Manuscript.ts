import {
  AGENT_NOTES,
  type ApplyResult,
  type DocumentRef,
  DocumentRef as DocumentRefSchema,
  NoBookOpen,
  NoSuchDocument,
  SYNOPSIS,
  TextPart,
} from "@bound/contracts";
import { gunzipSync, gzipSync } from "node:zlib";
import * as Context from "effect/Context";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Ref from "effect/Ref";
import * as Schema from "effect/Schema";
import * as Semaphore from "effect/Semaphore";
import * as SqlClient from "effect/sql/SqlClient";
import * as SqlSchema from "effect/sql/SqlSchema";
import { Events } from "./Events.ts";
import * as Prose from "./Prose.ts";

/** Who wrote a change. */
export type Author =
  | { readonly _tag: "Writer" }
  | { readonly _tag: "Agent"; readonly agent: string };

export const Writer = { _tag: "Writer" } as const satisfies Author;

/** One person's saves to a document within this long of a version's first save are that version. */
const VERSION_WINDOW = 10 * 60 * 1000;
/** Versions older than this thin out to the last one of each (local) day. */
const KEEP_ALL = 24 * 60 * 60 * 1000;

export type DocKind = "chapter" | "volume" | "lore" | "book";

const PARTS: Record<DocKind, ReadonlyArray<TextPart>> = {
  chapter: ["title", "outline", "text"],
  volume: ["title", "outline"],
  lore: ["title", "text"],
  book: ["text"],
};

export interface Change extends DocumentRef {
  /** The text the edit started from. */
  readonly base: string;
  readonly text: string;
  readonly author: Author;
}

/** An agent's change whose sentences were rewritten since its base: nothing was written. */
export interface Stale {
  readonly _tag: "Stale";
}

/** A document as one version holds it: each of its parts. */
export const Snapshot = Schema.Struct({
  title: Schema.optional(Schema.String),
  outline: Schema.optional(Schema.String),
  text: Schema.optional(Schema.String),
});
export type Snapshot = typeof Snapshot.Type;

/** A version's stored body: the snapshot as gzipped JSON. */
const SnapshotJson = Schema.fromJsonString(Snapshot);
export const unzip = (body: Uint8Array) =>
  Schema.decodeUnknownEffect(SnapshotJson)(gunzipSync(body).toString("utf8"));
const zip = (snapshot: Snapshot) =>
  Effect.map(Schema.encodeEffect(SnapshotJson)(snapshot), (json) => gzipSync(json));

const DocKindRow = Schema.Struct({
  kind: Schema.Literals(["chapter", "volume", "lore"]),
  deleted: Schema.BooleanFromBit,
});
const BodyRow = Schema.Struct({ body: Schema.String });
const PartRow = Schema.Struct({ part: TextPart, body: Schema.String });
const LatestVersionRow = Schema.Struct({
  id: Schema.Number,
  author: Schema.NullOr(Schema.String),
  started_at: Schema.Number,
  words: Schema.Number,
  delta: Schema.Number,
});
const VersionStartRow = Schema.Struct({ id: Schema.Number, started_at: Schema.Number });

/** What a version's word count counts: the text, or the outline of a document without one (a volume). */
const wordsOf = (snapshot: Snapshot) => Prose.countWords(snapshot.text ?? snapshot.outline ?? "");

const make = Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;
  const events = yield* Events;
  const lock = yield* Semaphore.make(1);
  const zone = yield* DateTime.CurrentTimeZone;
  // Set once the book closes: a write that arrives later must not land.
  const closed = yield* Ref.make(false);

  /** Runs `effect` with no other write in progress; refuses once the book is closed. */
  const locked = <A, E, R>(effect: Effect.Effect<A, E, R>) =>
    lock.withPermits(1)(
      Effect.flatMap(Ref.get(closed), (isClosed): Effect.Effect<A, E | NoBookOpen, R> =>
        isClosed ? Effect.fail(new NoBookOpen()) : effect,
      ),
    );

  const docKinds = SqlSchema.findAll({
    Request: Schema.String,
    Result: DocKindRow,
    execute: (doc) => sql`
      SELECT 'chapter' AS kind, deleted_at IS NOT NULL AS deleted FROM chapters WHERE id = ${doc}
      UNION ALL SELECT 'volume', deleted_at IS NOT NULL FROM volumes WHERE id = ${doc}
      UNION ALL SELECT 'lore', deleted_at IS NOT NULL FROM lore WHERE id = ${doc}`,
  });
  const bodies = SqlSchema.findAll({
    Request: DocumentRefSchema,
    Result: BodyRow,
    execute: (ref) => sql`SELECT body FROM texts WHERE doc = ${ref.doc} AND part = ${ref.part}`,
  });
  const parts = SqlSchema.findAll({
    Request: Schema.String,
    Result: PartRow,
    execute: (doc) => sql`SELECT part, body FROM texts WHERE doc = ${doc}`,
  });
  const latestVersion = SqlSchema.findAll({
    Request: Schema.String,
    Result: LatestVersionRow,
    execute: (doc) =>
      sql`SELECT id, author, started_at, words, delta FROM versions WHERE doc = ${doc} ORDER BY id DESC LIMIT 1`,
  });
  const versionStarts = SqlSchema.findAll({
    Request: Schema.String,
    Result: VersionStartRow,
    execute: (doc) => sql`SELECT id, started_at FROM versions WHERE doc = ${doc} ORDER BY id`,
  });

  /** The writer's own calendar day of an instant. */
  const dayOf = (ms: number) =>
    DateTime.formatIsoDate(DateTime.setZone(DateTime.makeUnsafe(ms), zone));

  /** What kind of document `doc` is; none for an unknown one, or one in the recycle bin without `trashed`. */
  const kindOfDoc = Effect.fnUntraced(function* (doc: string, trashed: boolean) {
    if (doc === SYNOPSIS || doc === AGENT_NOTES) return "book" as DocKind;
    return (yield* docKinds(doc)).find((row) => trashed || !row.deleted)?.kind;
  });

  /** What kind of document `ref` names, if it has that part; a document in the recycle bin only with `trashed`. */
  const kindOf = Effect.fn("Manuscript.kindOf")(function* (
    ref: DocumentRef,
    options: { trashed: boolean } = { trashed: false },
  ) {
    const kind = yield* kindOfDoc(ref.doc, options.trashed);
    if (kind === undefined || !PARTS[kind].includes(ref.part))
      return yield* new NoSuchDocument(ref);
    return kind;
  });

  const body = (ref: DocumentRef) => Effect.map(bodies(ref), (rows) => rows[0]?.body ?? "");

  /** Writes a text and what is derived from it, inside the caller's transaction. */
  const writeText = Effect.fn("Manuscript.writeText")(function* (
    ref: DocumentRef,
    kind: DocKind,
    text: string,
  ) {
    yield* sql`INSERT INTO texts ${sql.insert({ doc: ref.doc, part: ref.part, body: text })}
      ON CONFLICT (doc, part) DO UPDATE SET body = excluded.body`;
    if (kind === "chapter" && ref.part === "text")
      yield* sql`UPDATE chapters SET words = ${Prose.countWords(text)} WHERE id = ${ref.doc}`;
  });

  const snapshotOf = (doc: string) =>
    Effect.map(parts(doc), (rows): Snapshot =>
      Object.fromEntries(rows.map((r) => [r.part, r.body])),
    );

  /**
   * Records the document as it is now, inside the caller's transaction: into its newest version when the same person
   * started that one less than ten minutes ago (unless `fresh`), else as a new version, thinning those over a day old
   * to the last of each day. The newest version is always the document as it is.
   */
  const recordVersion = Effect.fnUntraced(function* (doc: string, author: Author, fresh = false) {
    const instant = yield* DateTime.now;
    const now = DateTime.toEpochMillis(instant);
    const snapshot = yield* snapshotOf(doc);
    const words = wordsOf(snapshot);
    const who = author._tag === "Agent" ? author.agent : null;
    const latest = (yield* latestVersion(doc))[0];
    const body = yield* zip(snapshot);
    const at = DateTime.formatIso(instant);
    if (
      !fresh &&
      latest !== undefined &&
      latest.author === who &&
      now - latest.started_at < VERSION_WINDOW
    ) {
      const before = latest.words - latest.delta;
      yield* sql`UPDATE versions SET at = ${at}, words = ${words}, delta = ${words - before}, body = ${body} WHERE id = ${latest.id}`;
      return;
    }
    yield* sql`INSERT INTO versions ${sql.insert({ doc, author: who, started_at: now, at, words, delta: words - (latest?.words ?? 0), body })}`;
    const all = yield* versionStarts(doc);
    const lastOfDay = new Map(all.map((v) => [dayOf(v.started_at), v.id]));
    const thinned = all
      .filter((v) => now - v.started_at > KEEP_ALL && lastOfDay.get(dayOf(v.started_at)) !== v.id)
      .map((v) => v.id);
    if (thinned.length > 0) yield* sql`DELETE FROM versions WHERE ${sql.in("id", thinned)}`;
  });

  const apply = Effect.fn("Manuscript.applyChange")(function* (input: Change) {
    const ref = { doc: input.doc, part: input.part };
    const result = yield* sql.withTransaction(
      Effect.gen(function* () {
        const kind = yield* kindOf(ref);
        const now = yield* body(ref);
        let next: string;
        if (now === input.base || now === input.text) {
          next = input.text;
        } else {
          const merged = Prose.merge3(input.base, input.text, now);
          if (merged._tag === "Clean") next = merged.text;
          else if (input.author._tag === "Writer")
            next = merged.chunks.map((c) => (c._tag === "Ok" ? c.text : c.ours)).join("");
          else return { _tag: "Stale" } satisfies Stale;
        }
        if (next !== now) {
          yield* writeText(ref, kind, next);
          yield* recordVersion(ref.doc, input.author);
        }
        return { _tag: "Saved", text: next, kind, changed: next !== now } as const;
      }),
    );
    if (result._tag === "Stale") return result;
    if (result.changed) {
      yield* events.publish({ _tag: "Written", ...ref, kind: result.kind });
      yield* events.publish({ _tag: "Versioned", doc: ref.doc });
    }
    return { _tag: "Saved", text: result.text } satisfies ApplyResult;
  }, locked);

  type Applied = Effect.Success<ReturnType<typeof apply>>;
  type ApplyError = Effect.Error<ReturnType<typeof apply>>;
  /** Writes an edit merged by sentence with the text as it is now. Only an agent's change can come back `Stale`. */
  function applyChange(
    input: Change & { readonly author: { readonly _tag: "Writer" } },
  ): Effect.Effect<ApplyResult, ApplyError>;
  function applyChange(input: Change): Effect.Effect<Applied, ApplyError>;
  function applyChange(input: Change) {
    return apply(input);
  }

  /** A text as it is now; a document in the recycle bin reads too. */
  const read = Effect.fn("Manuscript.read")(function* (ref: DocumentRef) {
    yield* kindOf(ref, { trashed: true });
    return yield* body(ref);
  });

  yield* Effect.addFinalizer(() => lock.withPermits(1)(Ref.set(closed, true)));

  /** Puts a version's parts back as the writer's save, as a version of its own (the one it replaces is the newest before it). */
  const restore = Effect.fn("Manuscript.restore")(function* (doc: string, snapshot: Snapshot) {
    const kind = yield* locked(
      sql.withTransaction(
        Effect.gen(function* () {
          const kind = yield* kindOfDoc(doc, false);
          if (kind === undefined) return yield* new NoSuchDocument({ doc, part: "text" });
          for (const part of PARTS[kind])
            yield* writeText({ doc, part }, kind, snapshot[part] ?? "");
          yield* recordVersion(doc, Writer, true);
          return kind;
        }),
      ),
    );
    for (const part of PARTS[kind]) yield* events.publish({ _tag: "Written", doc, part, kind });
    yield* events.publish({ _tag: "Versioned", doc });
  });

  return {
    kindOf,
    /** What kind of document `doc` is, if it is one (in the recycle bin too). */
    kindOfDoc: (doc: string) => kindOfDoc(doc, true),
    read,
    applyChange,
    writeText,
    locked,
    restore,
    /** A text now, and after every write to it. */
    watch: (ref: DocumentRef) =>
      events.watch(
        read(ref),
        (e) => e._tag === "Written" && e.doc === ref.doc && e.part === ref.part,
      ),
  };
});

/** The one way manuscript text is written: editor saves, accepted agent changes, restores. */
export class Manuscript extends Context.Service<Manuscript, Effect.Success<typeof make>>()(
  "bound/Manuscript",
) {
  static readonly layer = Layer.effect(Manuscript, make);
}
