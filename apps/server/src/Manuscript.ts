import { AGENT_NOTES, type ApplyResult, type DocumentRef, NoBookOpen, NoSuchDocument, SYNOPSIS, type TextPart } from "@bunsho/contracts";
import { gunzipSync, gzipSync } from "node:zlib";
import * as Clock from "effect/Clock";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as FiberHandle from "effect/FiberHandle";
import * as Layer from "effect/Layer";
import * as Semaphore from "effect/Semaphore";
import * as SqlClient from "effect/sql/SqlClient";
import { Events } from "./Events.ts";
import * as Prose from "./Prose.ts";

/** Who wrote a change. */
export type Author = { readonly _tag: "Writer" } | { readonly _tag: "Agent"; readonly agent: string };

export const Writer = { _tag: "Writer" } as const satisfies Author;

const sameAuthor = (a: Author, b: Author) => a._tag === b._tag && (a._tag === "Writer" || (b._tag === "Agent" && a.agent === b.agent));

/** A text saved this long ago, with nothing saved since, gets a version. */
export const IDLE_VERSION = "5 minutes";
/** Versions kept per text; taking one more drops the oldest. */
export const KEPT_VERSIONS = 20;

const textKey = (ref: DocumentRef) => `${ref.doc}\u0000${ref.part}`;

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

/** A version's text. */
export const unzip = (body: Uint8Array) => gunzipSync(body).toString("utf8");

const make = Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;
  const events = yield* Events;
  const lock = yield* Semaphore.make(1);
  const idle = yield* FiberHandle.make();
  /** Texts saved since their last version, and who saved them. */
  const pending = new Map<string, { readonly ref: DocumentRef; readonly author: Author }>();
  // Set once the book closes: a write that arrives later must not land.
  let closed = false;

  /** Runs `effect` with no other write in progress; refuses once the book is closed. */
  const locked = <A, E, R>(effect: Effect.Effect<A, E, R>) =>
    lock.withPermits(1)(Effect.suspend((): Effect.Effect<A, E | NoBookOpen, R> => (closed ? Effect.fail(new NoBookOpen()) : effect)));

  /** What kind of document `ref` names, if it has that part; a document in the recycle bin only with `trashed`. */
  const kindOf = Effect.fn("Manuscript.kindOf")(function* (ref: DocumentRef, options: { trashed: boolean } = { trashed: false }) {
    const refuse = Effect.fail(new NoSuchDocument(ref));
    const kind: DocKind | undefined =
      ref.doc === SYNOPSIS || ref.doc === AGENT_NOTES
        ? "book"
        : (yield* sql<{ kind: DocKind; deleted: number }>`
            SELECT 'chapter' AS kind, deleted_at IS NOT NULL AS deleted FROM chapters WHERE id = ${ref.doc}
            UNION ALL SELECT 'volume', deleted_at IS NOT NULL FROM volumes WHERE id = ${ref.doc}
            UNION ALL SELECT 'lore', deleted_at IS NOT NULL FROM lore WHERE id = ${ref.doc}`).find(
            (row) => options.trashed || row.deleted === 0,
          )?.kind;
    if (kind === undefined || !PARTS[kind].includes(ref.part)) return yield* refuse;
    return kind;
  });

  const body = (ref: DocumentRef) =>
    Effect.map(sql<{ body: string }>`SELECT body FROM texts WHERE doc = ${ref.doc} AND part = ${ref.part}`, (rows) => rows[0]?.body ?? "");

  /** Writes a text and what is derived from it, inside the caller's transaction. */
  const writeText = Effect.fn("Manuscript.writeText")(function* (ref: DocumentRef, kind: DocKind, text: string) {
    yield* sql`INSERT INTO texts ${sql.insert({ doc: ref.doc, part: ref.part, body: text })}
      ON CONFLICT (doc, part) DO UPDATE SET body = excluded.body`;
    if (kind === "chapter" && ref.part === "text") yield* sql`UPDATE chapters SET words = ${Prose.countWords(text)} WHERE id = ${ref.doc}`;
  });

  /** Keeps the text as it is now as a version by `author`, unless the newest version already has this text. */
  const checkpointUnlocked = Effect.fn("Manuscript.checkpoint")(function* (ref: DocumentRef, author: Author) {
    const taken = yield* sql.withTransaction(
      Effect.gen(function* () {
        const now = yield* body(ref);
        const last = (yield* sql<{ words: number; body: Uint8Array }>`
          SELECT words, body FROM versions WHERE doc = ${ref.doc} AND part = ${ref.part} ORDER BY id DESC LIMIT 1`)[0];
        if (last !== undefined && unzip(last.body) === now) return false;
        const words = Prose.countWords(now);
        yield* sql`INSERT INTO versions ${sql.insert({
          doc: ref.doc,
          part: ref.part,
          author: author._tag === "Agent" ? author.agent : null,
          at: new Date(yield* Clock.currentTimeMillis).toISOString(),
          words,
          delta: words - (last?.words ?? 0),
          body: gzipSync(now),
        })}`;
        yield* sql`DELETE FROM versions WHERE doc = ${ref.doc} AND part = ${ref.part} AND id NOT IN (
          SELECT id FROM versions WHERE doc = ${ref.doc} AND part = ${ref.part} ORDER BY id DESC LIMIT ${KEPT_VERSIONS})`;
        return true;
      }),
    );
    pending.delete(textKey(ref));
    if (taken) yield* events.publish({ _tag: "Versioned", ...ref });
  });

  /** Versions every text saved since its last version. */
  const checkpointAllUnlocked = Effect.fnUntraced(function* (except?: string) {
    for (const entry of [...pending.values()]) {
      if (entry.ref.doc !== except) yield* checkpointUnlocked(entry.ref, entry.author);
    }
  });

  const idleVersion = Effect.sleep(IDLE_VERSION).pipe(
    Effect.andThen(lock.withPermits(1)(checkpointAllUnlocked())),
    Effect.catchCause((cause) => Effect.logWarning("自动存版本失败", cause)),
  );

  const apply = Effect.fn("Manuscript.applyChange")(
    function* (input: Change) {
      const ref = { doc: input.doc, part: input.part };
      // The text as another author left it, or as it was before an agent's change, stays a version of its own.
      const before = pending.get(textKey(ref))?.author ?? (input.author._tag === "Agent" ? Writer : undefined);
      if (before !== undefined && !sameAuthor(before, input.author)) {
        yield* kindOf(ref);
        yield* checkpointUnlocked(ref, before);
      }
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
            else if (input.author._tag === "Writer") next = merged.chunks.map((c) => (c._tag === "Ok" ? c.text : c.ours)).join("");
            else return { _tag: "Stale" } satisfies Stale;
          }
          if (next !== now) yield* writeText(ref, kind, next);
          return { _tag: "Saved", text: next, kind, changed: next !== now } as const;
        }),
      );
      if (result._tag === "Stale") return result;
      if (result.changed) {
        pending.set(textKey(ref), { ref, author: input.author });
        // Saving another document means the writer moved on from the last one.
        yield* checkpointAllUnlocked(ref.doc);
        yield* FiberHandle.run(idle, idleVersion);
        yield* events.publish({ _tag: "Written", ...ref, kind: result.kind });
      }
      return { _tag: "Saved", text: result.text } satisfies ApplyResult;
    },
    locked,
  );

  type Applied = Effect.Success<ReturnType<typeof apply>>;
  type ApplyError = Effect.Error<ReturnType<typeof apply>>;
  /** Writes an edit merged by sentence with the text as it is now. Only an agent's change can come back `Stale`. */
  function applyChange(input: Change & { readonly author: { readonly _tag: "Writer" } }): Effect.Effect<ApplyResult, ApplyError>;
  function applyChange(input: Change): Effect.Effect<Applied, ApplyError>;
  function applyChange(input: Change) {
    return apply(input);
  }

  /** A text as it is now; a document in the recycle bin reads too. */
  const read = Effect.fn("Manuscript.read")(function* (ref: DocumentRef) {
    yield* kindOf(ref, { trashed: true });
    return yield* body(ref);
  });

  // The last words get their version when the book closes; a failure only gets a log line.
  yield* Effect.addFinalizer(() =>
    lock.withPermits(1)(
      checkpointAllUnlocked().pipe(
        Effect.catchCause((cause) => Effect.logError("关闭书时存版本失败", cause)),
        Effect.ensuring(Effect.sync(() => (closed = true))),
      ),
    ),
  );

  return {
    kindOf,
    read,
    applyChange,
    writeText,
    locked,
    /** Keeps the text as it is now as a version, by whoever saved it last (the writer when nobody did since). */
    checkpoint: (ref: DocumentRef) =>
      locked(Effect.suspend(() => checkpointUnlocked(ref, pending.get(textKey(ref))?.author ?? Writer))),
    /** A text now, and after every write to it. */
    watch: (ref: DocumentRef) => events.watch(read(ref), (e) => e._tag === "Written" && e.doc === ref.doc && e.part === ref.part),
  };
});

/** The one way manuscript text is written: editor saves, accepted agent changes, restores. */
export class Manuscript extends Context.Service<Manuscript, Effect.Success<typeof make>>()("bunsho/Manuscript") {
  static readonly layer = Layer.effect(Manuscript, make);
}
