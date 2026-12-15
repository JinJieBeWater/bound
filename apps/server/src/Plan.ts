import { type ChapterOutline, NotInPlan, type Plan as PlanView, type PlanChapter, type PlanUpdate, type PlanVolume, type Trash, VolumeNotEmpty } from "@bunsho/contracts";
import * as Clock from "effect/Clock";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as SqlClient from "effect/sql/SqlClient";
import * as Stream from "effect/Stream";
import { type BookEvent, Events } from "./Events.ts";
import { Manuscript } from "./Manuscript.ts";

const clampIndex = (index: number | undefined, length: number) =>
  index === undefined ? length : Math.max(0, Math.min(length, Math.trunc(index)));

const make = Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;
  const manuscript = yield* Manuscript;
  const events = yield* Events;

  const now = Effect.map(Clock.currentTimeMillis, (ms) => new Date(ms).toISOString());

  /** Volumes in the book, in order. */
  const liveVolumes = sql<{ id: string; title: string | null }>`
    SELECT v.id, t.body AS title FROM volumes v
    LEFT JOIN texts t ON t.doc = v.id AND t.part = 'title'
    WHERE v.deleted_at IS NULL ORDER BY v.position, v.id`;

  /** Chapters in the book's volumes, in order within each volume. */
  const liveChapters = sql<{ id: string; volume: string; extra: number; words: number; title: string | null }>`
    SELECT c.id, c.volume, c.extra, c.words, t.body AS title FROM chapters c
    JOIN volumes v ON v.id = c.volume AND v.deleted_at IS NULL
    LEFT JOIN texts t ON t.doc = c.id AND t.part = 'title'
    WHERE c.deleted_at IS NULL ORDER BY c.position, c.id`;

  const get = Effect.fn("Plan.get")(function* () {
    const [titleRows, volumes, chapters] = yield* Effect.all([sql<{ value: string }>`SELECT value FROM meta WHERE key = 'title'`, liveVolumes, liveChapters]);
    let words = 0;
    let volumeNumber = 0;
    let chapterNumber = 0;
    const byVolume = Map.groupBy(chapters, (c) => c.volume);
    const plan: PlanView = {
      title: titleRows[0]?.value ?? "",
      volumes: volumes.map((volume): PlanVolume => {
        const rows = byVolume.get(volume.id) ?? [];
        const onlyExtras = rows.length > 0 && rows.every((c) => c.extra === 1);
        return {
          id: volume.id,
          number: onlyExtras ? null : ++volumeNumber,
          title: volume.title ?? "",
          chapters: rows.map((chapter): PlanChapter => {
            words += chapter.words;
            const extra = chapter.extra === 1;
            return { id: chapter.id, number: extra ? null : ++chapterNumber, title: chapter.title ?? "", extra, words: chapter.words };
          }),
        };
      }),
      words,
    };
    return plan;
  });

  /** Runs a structure edit as one transaction between writes, then tells the watchers. */
  const edit = <A, E, R>(effect: Effect.Effect<A, E, R>) =>
    manuscript.locked(sql.withTransaction(effect)).pipe(Effect.tap(() => events.publish({ _tag: "StructureChanged" })));

  const findVolume = Effect.fnUntraced(function* (id: string) {
    const rows = yield* sql<{ id: string }>`SELECT id FROM volumes WHERE id = ${id} AND deleted_at IS NULL`;
    if (rows.length === 0) return yield* new NotInPlan({ id });
  });

  const findChapter = Effect.fnUntraced(function* (id: string) {
    const rows = yield* sql<{ volume: string }>`
      SELECT c.volume FROM chapters c JOIN volumes v ON v.id = c.volume AND v.deleted_at IS NULL
      WHERE c.id = ${id} AND c.deleted_at IS NULL`;
    const row = rows[0];
    if (row === undefined) return yield* new NotInPlan({ id });
    return row.volume;
  });

  type Slot = { readonly id: string; readonly deleted: number };

  /** Every volume in order, the deleted ones in the places they had. */
  const volumeSlots = sql<Slot>`SELECT id, deleted_at IS NOT NULL AS deleted FROM volumes ORDER BY position, id`;
  /** Every chapter of a volume in order, the deleted ones in the places they had. */
  const chapterSlots = (volume: string) =>
    sql<Slot>`SELECT id, deleted_at IS NOT NULL AS deleted FROM chapters WHERE volume = ${volume} ORDER BY position, id`;
  const live = (slots: ReadonlyArray<Slot>) => slots.filter((s) => s.deleted === 0).map((s) => s.id);
  const chapterOrder = (volume: string) => Effect.map(chapterSlots(volume), live);

  /**
   * `slots` without `id`, then `id` put where `index` says among the slots not deleted; before the slot that is
   * `index`th now, or after the last one at the end. Deleted slots keep their places, for restoring.
   */
  const insertAt = (slots: ReadonlyArray<Slot>, id: string, index: number | undefined) => {
    const rest = slots.filter((s) => s.id !== id);
    const alive = rest.filter((s) => s.deleted === 0);
    const at = clampIndex(index, alive.length);
    const before = alive[at];
    const where = before === undefined ? (alive.length === 0 ? rest.length : rest.indexOf(alive.at(-1)!) + 1) : rest.indexOf(before);
    return [...rest.slice(0, where).map((s) => s.id), id, ...rest.slice(where).map((s) => s.id)];
  };

  const placeVolumes = (ids: ReadonlyArray<string>) =>
    Effect.forEach(ids, (id, position) => sql`UPDATE volumes SET position = ${position} WHERE id = ${id}`, { discard: true });
  const placeChapters = (volume: string, ids: ReadonlyArray<string>) =>
    Effect.forEach(ids, (id, position) => sql`UPDATE chapters SET volume = ${volume}, position = ${position} WHERE id = ${id}`, {
      discard: true,
    });

  const createVolume = Effect.fn("Plan.createVolume")(function* (input: { title?: string; index?: number }) {
    return yield* edit(
      Effect.gen(function* () {
        const id = crypto.randomUUID();
        const order = insertAt(yield* volumeSlots, id, input.index);
        yield* sql`INSERT INTO volumes ${sql.insert({ id, position: 0 })}`;
        yield* placeVolumes(order);
        if (input.title) yield* manuscript.writeText({ doc: id, part: "title" }, "volume", input.title);
        return id;
      }),
    );
  });

  const setChapterExtra = Effect.fn("Plan.setChapterExtra")(function* (input: { id: string; extra: boolean }) {
    yield* edit(
      Effect.gen(function* () {
        yield* findChapter(input.id);
        yield* sql`UPDATE chapters SET extra = ${input.extra ? 1 : 0} WHERE id = ${input.id}`;
      }),
    );
  });

  const moveVolume = Effect.fn("Plan.moveVolume")(function* (input: { id: string; index: number }) {
    yield* edit(
      Effect.gen(function* () {
        yield* findVolume(input.id);
        yield* placeVolumes(insertAt(yield* volumeSlots, input.id, input.index));
      }),
    );
  });

  const deleteVolume = Effect.fn("Plan.deleteVolume")(function* (input: { id: string }) {
    yield* edit(
      Effect.gen(function* () {
        yield* findVolume(input.id);
        if ((yield* chapterOrder(input.id)).length > 0) return yield* new VolumeNotEmpty({ id: input.id });
        yield* sql`UPDATE volumes SET deleted_at = ${yield* now} WHERE id = ${input.id}`;
      }),
    );
  });

  const createChapter = Effect.fn("Plan.createChapter")(function* (input: { volume: string; index?: number }) {
    return yield* edit(
      Effect.gen(function* () {
        yield* findVolume(input.volume);
        const id = crypto.randomUUID();
        const extras = yield* sql<{ n: number; extra: number }>`
          SELECT count(*) AS n, coalesce(min(extra), 0) AS extra FROM chapters WHERE volume = ${input.volume} AND deleted_at IS NULL`;
        // A volume of only extras is where extras go: its new chapter is one too.
        const extra = extras[0]!.n > 0 && extras[0]!.extra === 1 ? 1 : 0;
        const order = insertAt(yield* chapterSlots(input.volume), id, input.index);
        yield* sql`INSERT INTO chapters ${sql.insert({ id, volume: input.volume, position: 0, extra })}`;
        yield* placeChapters(input.volume, order);
        return id;
      }),
    );
  });

  const moveChapter = Effect.fn("Plan.moveChapter")(function* (input: { id: string; volume: string; index: number }) {
    yield* edit(
      Effect.gen(function* () {
        yield* findChapter(input.id);
        yield* findVolume(input.volume);
        yield* placeChapters(input.volume, insertAt(yield* chapterSlots(input.volume), input.id, input.index));
      }),
    );
  });

  const deleteChapter = Effect.fn("Plan.deleteChapter")(function* (input: { id: string }) {
    yield* edit(
      Effect.gen(function* () {
        yield* findChapter(input.id);
        yield* sql`UPDATE chapters SET deleted_at = ${yield* now} WHERE id = ${input.id}`;
      }),
    );
  });

  const trash = Effect.fn("Plan.trash")(function* () {
    const volumes = yield* sql<{ id: string; title: string | null; deleted_at: string }>`
      SELECT v.id, t.body AS title, v.deleted_at FROM volumes v
      LEFT JOIN texts t ON t.doc = v.id AND t.part = 'title'
      WHERE v.deleted_at IS NOT NULL ORDER BY v.deleted_at DESC, v.id`;
    const chapters = yield* sql<{ id: string; title: string | null; volume: string; deleted_at: string }>`
      SELECT c.id, t.body AS title, c.volume, coalesce(c.deleted_at, v.deleted_at) AS deleted_at FROM chapters c
      JOIN volumes v ON v.id = c.volume
      LEFT JOIN texts t ON t.doc = c.id AND t.part = 'title'
      WHERE c.deleted_at IS NOT NULL OR v.deleted_at IS NOT NULL ORDER BY 4 DESC, c.id`;
    const lore = yield* sql<{ id: string; name: string | null; category: string; deleted_at: string }>`
      SELECT l.id, t.body AS name, l.category, l.deleted_at FROM lore l
      LEFT JOIN texts t ON t.doc = l.id AND t.part = 'title'
      WHERE l.deleted_at IS NOT NULL ORDER BY l.deleted_at DESC, l.id`;
    const result: Trash = {
      volumes: volumes.map((v) => ({ id: v.id, title: v.title ?? "", deletedAt: v.deleted_at })),
      chapters: chapters.map((c) => ({ id: c.id, title: c.title ?? "", volume: c.volume, deletedAt: c.deleted_at })),
      lore: lore.map((l) => ({ id: l.id, name: l.name ?? "", category: l.category, deletedAt: l.deleted_at })),
    };
    return result;
  });

  /** Deleted rows kept their places: restoring is clearing the mark. */
  const restoreVolume = (id: string) => sql`UPDATE volumes SET deleted_at = NULL WHERE id = ${id}`;

  const restore = Effect.fn("Plan.restore")(function* (input: { id: string }) {
    const lore = yield* manuscript.locked(
      sql.withTransaction(
        Effect.map(sql<{ id: string }>`UPDATE lore SET deleted_at = NULL WHERE id = ${input.id} AND deleted_at IS NOT NULL RETURNING id`, (rows) => rows.length > 0),
      ),
    );
    if (lore) return yield* events.publish({ _tag: "LoreChanged" });
    yield* edit(
      Effect.gen(function* () {
        const volume = (yield* sql<{ deleted: number }>`SELECT deleted_at IS NOT NULL AS deleted FROM volumes WHERE id = ${input.id}`)[0];
        if (volume?.deleted === 1) return yield* restoreVolume(input.id);
        const chapter = (yield* sql<{ volume: string; deleted: number; volume_deleted: number }>`
          SELECT c.volume, c.deleted_at IS NOT NULL AS deleted, v.deleted_at IS NOT NULL AS volume_deleted
          FROM chapters c JOIN volumes v ON v.id = c.volume WHERE c.id = ${input.id}`)[0];
        if (chapter === undefined || (chapter.deleted === 0 && chapter.volume_deleted === 0)) return yield* new NotInPlan({ id: input.id });
        if (chapter.volume_deleted === 1) yield* restoreVolume(chapter.volume);
        if (chapter.deleted === 1) yield* sql`UPDATE chapters SET deleted_at = NULL WHERE id = ${input.id}`;
      }),
    );
  });

  const changedChapter = (event: BookEvent) =>
    event._tag === "Written" && event.kind === "chapter" && event.part !== "outline" ? event.doc : undefined;

  /**
   * The whole plan, then after each change one chapter (its title or text changed) or the whole plan again
   * (anything else: structure, a volume's title).
   */
  const watch = () =>
    Stream.unwrap(
      Effect.gen(function* () {
        const subscription = yield* events.subscribe;
        const first: PlanUpdate = { _tag: "Full", plan: yield* get() };
        const relevant = (event: BookEvent) =>
          event._tag === "StructureChanged" || (event._tag === "Written" && (event.kind === "chapter" || event.kind === "volume"));
        return Stream.concat(
          Stream.succeed(first),
          Stream.fromSubscription(subscription).pipe(
            Stream.filter(relevant),
            Stream.mapEffect((event) =>
              Effect.map(get(), (plan): PlanUpdate => {
                const id = changedChapter(event);
                const chapter = id === undefined ? undefined : plan.volumes.flatMap((v) => v.chapters).find((c) => c.id === id);
                return chapter ? { _tag: "Chapter", chapter, words: plan.words } : { _tag: "Full", plan };
              }),
            ),
          ),
        );
      }),
    ).pipe(Stream.interruptWhen(events.closed));

  /** The outlines of a volume's chapters, in order. */
  const outlines = Effect.fn("Plan.outlines")(function* (input: { volume: string }) {
    yield* findVolume(input.volume);
    const rows = yield* sql<{ id: string; outline: string | null }>`
      SELECT c.id, t.body AS outline FROM chapters c LEFT JOIN texts t ON t.doc = c.id AND t.part = 'outline'
      WHERE c.volume = ${input.volume} AND c.deleted_at IS NULL ORDER BY c.position, c.id`;
    return rows.map((row): ChapterOutline => ({ id: row.id, outline: row.outline ?? "" }));
  });

  return {
    get,
    watch,
    outlines,
    /** A volume's outlines now, and after a chapter's outline or the structure changes. */
    watchOutlines: (input: { volume: string }) =>
      events.watch(outlines(input), (e) => e._tag === "StructureChanged" || (e._tag === "Written" && e.kind === "chapter" && e.part === "outline")),
    createVolume,
    moveVolume,
    deleteVolume,
    createChapter,
    setChapterExtra,
    moveChapter,
    deleteChapter,
    trash,
    restore,
  };
});

/** The book's structure: volumes and chapters, their order and numbers, and the recycle bin (lore included). Titles go through Manuscript. */
export class Plan extends Context.Service<Plan, Effect.Success<typeof make>>()("bunsho/Plan") {
  static readonly layer = Layer.effect(Plan, make);
}
