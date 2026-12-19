import {
  ChangeNotFound,
  ChangeState,
  type Draft,
  type DraftChange,
  DraftNotFound,
  type DraftReview,
  DraftSubmitted,
  EditNotApplicable,
  type DocumentRef,
  NotInPlan,
  TextPart,
} from "@bound/contracts";
import * as Context from "effect/Context";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Semaphore from "effect/Semaphore";
import * as Schema from "effect/Schema";
import * as SqlClient from "effect/sql/SqlClient";
import * as SqlSchema from "effect/sql/SqlSchema";
import { Events } from "./Events.ts";
import { Lore } from "./Lore.ts";
import { type Author, Manuscript } from "./Manuscript.ts";
import { Plan } from "./Plan.ts";
import * as Prose from "./Prose.ts";
import * as Rows from "./Rows.ts";

const DraftRow = Schema.Struct({
  id: Schema.String,
  agent: Schema.String,
  task: Schema.String,
  note: Schema.String,
  created_at: Schema.String,
  submitted_at: Schema.NullOr(Schema.String),
  closed_at: Schema.NullOr(Schema.String),
});
type DraftRow = typeof DraftRow.Type;

const NewChapter = Schema.Struct({
  after: Schema.String,
  /** The volume `after` was in, for when it is gone by the time the chapter is accepted. */
  volume: Schema.String,
  title: Schema.String,
  outline: Schema.String,
  text: Schema.String,
});
type NewChapter = typeof NewChapter.Type;
const NewChapterJson = Schema.fromJsonString(NewChapter);

const NewLore = Schema.Struct({
  name: Schema.String,
  category: Schema.String,
  aliases: Schema.Array(Schema.String),
  text: Schema.String,
});
type NewLore = typeof NewLore.Type;
const NewLoreJson = Schema.fromJsonString(NewLore);

/** One proposal of a draft: an edit to a text (the text as the agent found it and as it left it), or a new chapter or lore entry. */
const ItemRow = Schema.Union([
  Schema.Struct({
    id: Schema.Number,
    kind: Schema.Literal("edit"),
    doc: Schema.String,
    part: TextPart,
    base: Schema.String,
    proposed: Schema.String,
  }),
  Schema.Struct({ id: Schema.Number, kind: Schema.Literal("chapter"), payload: NewChapterJson }),
  Schema.Struct({ id: Schema.Number, kind: Schema.Literal("lore"), payload: NewLoreJson }),
]);
type ItemRow = typeof ItemRow.Type;

const toDraft = (row: DraftRow): Draft => ({
  id: row.id,
  agent: row.agent,
  task: row.task,
  note: row.note,
  createdAt: row.created_at,
  submitted: row.submitted_at !== null,
  closed: row.closed_at !== null,
});

const occurrences = (text: string, part: string) => {
  let n = 0;
  for (let at = text.indexOf(part); at !== -1; at = text.indexOf(part, at + 1)) n++;
  return n;
};

const make = Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;
  const manuscript = yield* Manuscript;
  const plan = yield* Plan;
  const lore = yield* Lore;
  const events = yield* Events;
  const lock = yield* Semaphore.make(1);

  const now = Effect.map(DateTime.now, DateTime.formatIso);

  const draftRow = Rows.by(DraftRow, (id) => sql`SELECT * FROM drafts WHERE id = ${id}`);
  const submittedDrafts = Rows.all(
    DraftRow,
    () =>
      sql`SELECT * FROM drafts WHERE submitted_at IS NOT NULL AND closed_at IS NULL ORDER BY submitted_at, id`,
  );
  const itemsOf = Rows.by(
    ItemRow,
    (draft) => sql`SELECT * FROM draft_items WHERE draft = ${draft} ORDER BY id`,
  );
  const editItem = SqlSchema.findAll({
    Request: Schema.Struct({ draft: Schema.String, doc: Schema.String, part: TextPart }),
    Result: ItemRow,
    execute: (ref) =>
      sql`SELECT * FROM draft_items WHERE draft = ${ref.draft} AND kind = 'edit' AND doc = ${ref.doc} AND part = ${ref.part}`,
  });
  const decisionsOf = Rows.by(
    Schema.Struct({ change: Schema.String, state: ChangeState }),
    (draft) => sql`SELECT change, state FROM draft_decisions WHERE draft = ${draft}`,
  );
  const acceptedChapters = Rows.by(
    Schema.Struct({ item: Schema.Number, created: Schema.String, payload: NewChapterJson }),
    (draft) => sql`
      SELECT i.id AS item, d.created, i.payload FROM draft_decisions d JOIN draft_items i ON i.draft = d.draft AND CAST(i.id AS TEXT) = d.change
      WHERE d.draft = ${draft} AND i.kind = 'chapter' AND d.created IS NOT NULL ORDER BY i.id`,
  );

  const findDraft = Effect.fnUntraced(function* (id: string) {
    const row = (yield* draftRow(id))[0];
    if (row === undefined) return yield* new DraftNotFound({ id });
    return row;
  });

  /** A draft the agent is still writing. */
  const writable = Effect.fnUntraced(function* (id: string) {
    const row = yield* findDraft(id);
    if (row.submitted_at !== null) return yield* new DraftSubmitted({ id });
    return row;
  });

  const create = Effect.fn("Drafts.create")(function* (input: {
    agent: string;
    task: string;
    note?: string;
  }) {
    const id = crypto.randomUUID();
    yield* sql`INSERT INTO drafts ${sql.insert({ id, agent: input.agent, task: input.task, note: input.note ?? "", created_at: yield* now })}`;
    return id;
  });

  /** Replaces `old`, which must appear exactly once, in the draft's version of a text (the book's, until the draft changes it). */
  const edit = Effect.fn("Drafts.edit")(function* (
    input: DocumentRef & { draft: string; old: string; new: string },
  ) {
    yield* lock.withPermits(1)(
      Effect.gen(function* () {
        yield* writable(input.draft);
        const ref = { doc: input.doc, part: input.part };
        yield* manuscript.kindOf(ref);
        const found = (yield* editItem({ draft: input.draft, ...ref }))[0];
        const item = found?.kind === "edit" ? found : undefined;
        const base = item?.base ?? (yield* manuscript.read(ref));
        const current = item?.proposed ?? base;
        if (input.old === "" ? current !== "" : occurrences(current, input.old) !== 1) {
          const n = input.old === "" ? 0 : occurrences(current, input.old);
          return yield* new EditNotApplicable({
            reason:
              input.old === ""
                ? "原文不是空的：给出要替换的原文"
                : n === 0
                  ? "找不到要替换的原文"
                  : `要替换的原文出现了 ${n} 次：多带一些上下文`,
          });
        }
        const proposed = input.old === "" ? input.new : current.replace(input.old, () => input.new);
        if (item === undefined) {
          yield* sql`INSERT INTO draft_items ${sql.insert({ draft: input.draft, kind: "edit", doc: ref.doc, part: ref.part, base, proposed })}`;
        } else {
          yield* sql`UPDATE draft_items SET proposed = ${proposed} WHERE id = ${item.id}`;
        }
      }),
    );
  });

  const proposeChapter = Effect.fn("Drafts.proposeChapter")(function* (input: {
    draft: string;
    after: string;
    title: string;
    outline: string;
    text: string;
  }) {
    yield* writable(input.draft);
    const volume = (yield* plan.get()).volumes.find((v) =>
      v.chapters.some((c) => c.id === input.after),
    );
    if (volume === undefined) return yield* new NotInPlan({ id: input.after });
    const payload: NewChapter = {
      after: input.after,
      volume: volume.id,
      title: input.title,
      outline: input.outline,
      text: input.text,
    };
    yield* sql`INSERT INTO draft_items ${sql.insert({ draft: input.draft, kind: "chapter", payload: yield* Schema.encodeEffect(NewChapterJson)(payload) })}`;
  });

  const proposeLore = Effect.fn("Drafts.proposeLore")(function* (
    input: NewLore & { draft: string },
  ) {
    yield* writable(input.draft);
    const payload: NewLore = {
      name: input.name,
      category: input.category,
      aliases: input.aliases,
      text: input.text,
    };
    yield* sql`INSERT INTO draft_items ${sql.insert({ draft: input.draft, kind: "lore", payload: yield* Schema.encodeEffect(NewLoreJson)(payload) })}`;
  });

  /** Every change of a draft, as the writer reviews them. */
  const changesOf = Effect.fnUntraced(function* (draft: string) {
    const items = yield* itemsOf(draft);
    const decided = new Map((yield* decisionsOf(draft)).map((d) => [d.change, d.state]));
    const stateOf = (id: string) => decided.get(id) ?? "open";
    return items.flatMap((item): Array<DraftChange> => {
      if (item.kind === "edit") {
        return Prose.paragraphHunks(item.base, item.proposed).map((hunk, i) => {
          const id = `${item.id}#${i}`;
          return {
            _tag: "Edit",
            id,
            doc: item.doc,
            part: item.part,
            hunk,
            diff: Prose.diffChars(hunk.fromText, hunk.toText),
            state: stateOf(id),
          };
        });
      }
      const id = String(item.id);
      if (item.kind === "chapter") {
        const { after, title, outline, text } = item.payload;
        return [{ _tag: "NewChapter", id, after, title, outline, text, state: stateOf(id) }];
      }
      const { name, category, aliases, text } = item.payload;
      return [{ _tag: "NewLore", id, name, category, aliases, text, state: stateOf(id) }];
    });
  });

  const review = Effect.fnUntraced(function* (id: string) {
    const result: DraftReview = {
      draft: toDraft(yield* findDraft(id)),
      changes: yield* changesOf(id),
    };
    return result;
  });

  /** Closes the draft once no change is open. */
  const settle = Effect.fnUntraced(function* (id: string) {
    const changes = yield* changesOf(id);
    if (changes.every((c) => c.state !== "open")) {
      yield* sql`UPDATE drafts SET closed_at = ${yield* now} WHERE id = ${id}`;
    }
    yield* events.publish({ _tag: "DraftsChanged" });
    return yield* review(id);
  });

  /** Hands the draft to the writer; the agent can no longer change it. */
  const submit = Effect.fn("Drafts.submit")(function* (input: { draft: string; note?: string }) {
    yield* lock.withPermits(1)(
      Effect.gen(function* () {
        yield* writable(input.draft);
        if (input.note !== undefined)
          yield* sql`UPDATE drafts SET note = ${input.note} WHERE id = ${input.draft}`;
        yield* sql`UPDATE drafts SET submitted_at = ${yield* now} WHERE id = ${input.draft}`;
        yield* settle(input.draft);
      }),
    );
  });

  const list = Effect.fn("Drafts.list")(function* () {
    return (yield* submittedDrafts).map(toDraft);
  });

  /** A submitted draft the writer is still reviewing, and one of its open changes. */
  /** What a decision did: its state, and the chapter or lore entry an accepted proposal created. */
  type Decision = { readonly state: ChangeState; readonly created?: string };

  const decide = <E, R>(
    input: { draft: string; change: string },
    act: (change: DraftChange, item: ItemRow, author: Author) => Effect.Effect<Decision, E, R>,
  ) =>
    lock.withPermits(1)(
      Effect.gen(function* () {
        const draft = yield* findDraft(input.draft);
        if (draft.submitted_at === null || draft.closed_at !== null)
          return yield* new DraftNotFound({ id: input.draft });
        const change = (yield* changesOf(input.draft)).find((c) => c.id === input.change);
        if (change === undefined) return yield* new ChangeNotFound({ id: input.change });
        if (change.state === "open") {
          const item = (yield* itemsOf(input.draft)).find(
            (i) => i.id === Number.parseInt(input.change, 10),
          )!;
          const { state, created } = yield* act(change, item, {
            _tag: "Agent",
            agent: draft.agent,
          });
          yield* sql`INSERT INTO draft_decisions ${sql.insert({ draft: input.draft, change: input.change, state, created: created ?? null })}`;
        }
        return yield* settle(input.draft);
      }),
    );

  /**
   * Where an accepted new chapter goes: after its anchor, or after the chapters this draft already added after that
   * anchor (so proposals keep their order); else at the end of the anchor's volume, else of the last volume.
   */
  const placeFor = Effect.fnUntraced(function* (
    draft: string,
    itemId: number,
    chapter: NewChapter,
  ) {
    const { volumes } = yield* plan.get();
    const siblings = (yield* acceptedChapters(draft))
      .filter((row) => row.item < itemId && row.payload.after === chapter.after)
      .map((row) => row.created);
    for (const anchor of [...siblings.reverse(), chapter.after]) {
      for (const volume of volumes) {
        const at = volume.chapters.findIndex((c) => c.id === anchor);
        if (at !== -1) return { volume: volume.id, index: at + 1 };
      }
    }
    const volume = volumes.find((v) => v.id === chapter.volume) ?? volumes.at(-1);
    return volume && { volume: volume.id, index: volume.chapters.length };
  });

  const accept = Effect.fn("Drafts.accept")(function* (input: { draft: string; change: string }) {
    return yield* decide(input, (change, item, author) =>
      Effect.gen(function* () {
        if (change._tag === "Edit" && item.kind === "edit") {
          const base = item.base;
          const result = yield* manuscript
            .applyChange({
              doc: change.doc,
              part: change.part,
              base,
              text: Prose.applyHunk(base, change.hunk),
              author,
            })
            .pipe(
              Effect.catchTag("NoSuchDocument", () => Effect.succeed({ _tag: "Stale" } as const)),
            );
          return { state: result._tag === "Saved" ? "accepted" : "stale" } satisfies Decision;
        }
        if (item.kind === "chapter") {
          const place = yield* placeFor(input.draft, item.id, item.payload);
          if (place === undefined) return { state: "stale" } satisfies Decision;
          const id = yield* plan.createChapter(place);
          for (const part of ["title", "outline", "text"] as const) {
            const text = item.payload[part];
            if (text !== "")
              yield* manuscript.applyChange({ doc: id, part, base: "", text, author });
          }
          return { state: "accepted", created: id } satisfies Decision;
        }
        if (item.kind === "lore") {
          const { name, category, aliases, text } = item.payload;
          const id = yield* lore.create({ name, category, aliases });
          if (text !== "")
            yield* manuscript.applyChange({ doc: id, part: "text", base: "", text, author });
          return { state: "accepted", created: id } satisfies Decision;
        }
        return { state: "stale" } satisfies Decision;
      }),
    );
  });

  const reject = Effect.fn("Drafts.reject")(function* (input: { draft: string; change: string }) {
    return yield* decide(input, () => Effect.succeed({ state: "rejected" } satisfies Decision));
  });

  /** Rejects every change still open, which closes the draft. */
  const discard = Effect.fn("Drafts.discard")(function* (input: { id: string }) {
    let review: DraftReview | undefined;
    for (const change of (yield* changesOf(input.id)).filter((c) => c.state === "open")) {
      review = yield* reject({ draft: input.id, change: change.id });
    }
    return review ?? (yield* Effect.flatMap(findDraft(input.id), () => settle(input.id)));
  });

  return {
    create,
    edit,
    proposeChapter,
    proposeLore,
    submit,
    review,
    list,
    /** The submitted drafts not yet closed, now and after each change to one. */
    watch: () => events.watch(list(), (e) => e._tag === "DraftsChanged"),
    accept,
    reject,
    discard,
  };
});

/** Agents' drafts, kept in the book: written through the agent tools, accepted into the book one change at a time. */
export class Drafts extends Context.Service<Drafts, Effect.Success<typeof make>>()("bound/Drafts") {
  static readonly layer = Layer.effect(Drafts, make);
}
