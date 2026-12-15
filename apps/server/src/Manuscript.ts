import { AGENT_NOTES, type ApplyResult, type DocumentRef, NoBookOpen, NoSuchDocument, SYNOPSIS, type TextPart } from "@bunsho/contracts";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Semaphore from "effect/Semaphore";
import * as SqlClient from "effect/sql/SqlClient";
import { Events } from "./Events.ts";
import * as Prose from "./Prose.ts";

/** Who wrote a change. */
export type Author = { readonly _tag: "Writer" } | { readonly _tag: "Agent"; readonly agent: string };

export const Writer = { _tag: "Writer" } as const satisfies Author;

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

const make = Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;
  const events = yield* Events;
  const lock = yield* Semaphore.make(1);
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

  const apply = Effect.fn("Manuscript.applyChange")(
    function* (input: Change) {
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
            else if (input.author._tag === "Writer") next = merged.chunks.map((c) => (c._tag === "Ok" ? c.text : c.ours)).join("");
            else return { _tag: "Stale" } satisfies Stale;
          }
          if (next !== now) yield* writeText(ref, kind, next);
          return { _tag: "Saved", text: next, kind, changed: next !== now } as const;
        }),
      );
      if (result._tag === "Stale") return result;
      if (result.changed) yield* events.publish({ _tag: "Written", ...ref, kind: result.kind });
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

  yield* Effect.addFinalizer(() => lock.withPermits(1)(Effect.sync(() => (closed = true))));

  return {
    kindOf,
    read,
    applyChange,
    writeText,
    locked,
    /** A text now, and after every write to it. */
    watch: (ref: DocumentRef) => events.watch(read(ref), (e) => e._tag === "Written" && e.doc === ref.doc && e.part === ref.part),
  };
});

/** The one way manuscript text is written: editor saves, accepted agent changes, restores. */
export class Manuscript extends Context.Service<Manuscript, Effect.Success<typeof make>>()("bunsho/Manuscript") {
  static readonly layer = Layer.effect(Manuscript, make);
}
