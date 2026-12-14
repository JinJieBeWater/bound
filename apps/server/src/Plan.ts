import {
  type BookJson,
  type DeletedChapter,
  InvalidBookJson,
  NotInPlan,
  NothingToMerge,
  type Plan as PlanView,
  type PlanChapter,
  type PlanUpdate,
  type PlanVolume,
  VolumeNotEmpty,
} from "@bunsho/contracts";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Path from "effect/Path";
import * as PubSub from "effect/PubSub";
import * as Semaphore from "effect/Semaphore";
import * as Stream from "effect/Stream";
import { Book, decodeBookJson } from "./Book.ts";
import * as BookLayout from "./BookLayout.ts";
import { type BookEvent, Events } from "./Events.ts";
import { type CommitFile, Git } from "./Git.ts";
import { Manuscript } from "./Manuscript.ts";
import * as Prose from "./Prose.ts";

type Volume = { id: string; extra?: boolean; chapters: string[] };

interface ChapterInfo {
  readonly title: string;
  readonly outline: string;
  readonly words: number;
}

interface Structure {
  readonly title: string;
  readonly volumes: ReadonlyArray<Volume>;
  /** Each volume file's text. */
  readonly volumeText: ReadonlyMap<string, string>;
  readonly synopsis: string;
  readonly deleted: ReadonlyArray<DeletedChapter>;
}

const clampIndex = (index: number | undefined, length: number) =>
  index === undefined ? length : Math.max(0, Math.min(length, Math.trunc(index)));


const make = Effect.gen(function* () {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const { dir } = yield* Book;
  const manuscript = yield* Manuscript;
  const git = yield* Git;
  const events = yield* Events;

  /** A book file's text; none when it does not exist. */
  const readFile = (file: string) =>
    fs.readFileString(path.join(dir, file)).pipe(
      Effect.map((text) => Option.some(BookLayout.normalize(text))),
      Effect.catchIf(
        (e) => e.reason._tag === "NotFound",
        () => Effect.succeed(Option.none<string>()),
      ),
    );

  const readBook = Effect.gen(function* () {
    const raw = yield* fs.readFileString(path.join(dir, BookLayout.BOOK_JSON));
    const book = yield* decodeBookJson(raw).pipe(Effect.mapError((e) => new InvalidBookJson({ reason: e.message })));
    // An id listed again (book.json edited by hand) counts once, where it first appears; the next write drops the rest.
    const seen = new Set<string>();
    const volumes: Array<Volume> = book.volumes
      .filter((v) => !seen.has(v.id) && seen.add(v.id))
      .map((v) => ({ ...v, chapters: v.chapters.filter((id) => !seen.has(id) && seen.add(id)) }));
    return { book, volumes };
  });

  /** Chapter ids with a file in `chapters/`. */
  const chapterFiles = Effect.map(
    fs.readDirectory(path.join(dir, BookLayout.CHAPTERS_DIR)).pipe(
      Effect.catchIf(
        (e) => e.reason._tag === "NotFound",
        () => Effect.succeed([]),
      ),
    ),
    (entries) => entries.filter((f) => f.endsWith(".md")).map((f) => f.slice(0, -3)),
  );

  /** Reads book.json, decides the edit and writes it in one step under the manuscript lock. */
  const edit = <A, E>(
    decide: (
      book: Effect.Success<typeof readBook>,
    ) => Effect.Effect<{ files: Array<CommitFile>; message: string; trailers?: Array<[string, string]>; result: A }, E>,
  ) => manuscript.writeStructure(Effect.flatMap(readBook, decide));

  const bookFile = (book: BookJson, volumes: ReadonlyArray<Volume>) => ({
    path: BookLayout.BOOK_JSON,
    content: `${JSON.stringify(
      { ...book, volumes: volumes.map((v) => (v.extra ? { id: v.id, extra: true, chapters: v.chapters } : { id: v.id, chapters: v.chapters })) },
      null,
      2,
    )}\n`,
  });

  /** A fresh id, unused in book.json and on disk (an agent may have made a file by hand). */
  const freshId = (volumes: ReadonlyArray<Volume>, folder: string) =>
    Effect.gen(function* () {
      const onDisk = new Set(
        (yield* fs.readDirectory(path.join(dir, folder)).pipe(Effect.orElseSucceed(() => []))).map((f) => f.replace(/\.md$/, "")),
      );
      const used = new Set(volumes.flatMap((v) => [v.id, ...v.chapters]));
      return BookLayout.newId((id) => used.has(id) || onDisk.has(id));
    });

  /** How a commit message names a chapter or volume file as book.json `volumes` order it. */
  const labelOf = (volumes: ReadonlyArray<Volume>, file: string) =>
    Effect.map(readFile(file), (raw) => BookLayout.label({ volumes }, file, Option.getOrNull(raw)));

  const findVolume = (volumes: ReadonlyArray<Volume>, id: string) =>
    Effect.fromNullishOr(volumes.find((v) => v.id === id)).pipe(Effect.mapError(() => new NotInPlan({ id })));

  const findChapter = (volumes: ReadonlyArray<Volume>, id: string) =>
    Effect.fromNullishOr(volumes.find((v) => v.chapters.includes(id))).pipe(Effect.mapError(() => new NotInPlan({ id })));

  /** Chapters deleted through the app, newest deletion first, each once; `sha` is the version before its deletion. */
  const readDeleted = Effect.gen(function* () {
    const seen = new Set<string>();
    const gone = (yield* git.trailers(dir, BookLayout.DELETED_CHAPTER)).filter((t) => !seen.has(t.value) && seen.add(t.value));
    const files = yield* git.showMany(
      dir,
      gone.map((t) => `${t.parent}:${BookLayout.chapterPath(t.value)}`),
    );
    return gone.map(
      (t, i): DeletedChapter => ({
        id: t.value,
        path: BookLayout.chapterPath(t.value),
        title: Option.match(files[i] ?? Option.none(), { onNone: () => "", onSome: (raw) => BookLayout.readPart(raw, "title") }),
        sha: t.parent,
      }),
    );
  });

  // What the plan shows, kept in memory: every chapter file read once when the book opens, then only the files
  // that change. `inbox` holds the book's events since the last sync; reads drain it first, so they are never stale.
  const inbox = yield* events.subscribe;
  const planLock = yield* Semaphore.make(1);
  const chapters = new Map<string, ChapterInfo>();
  let structure: Structure | undefined;
  // Each change the cache takes in gets the next version; watchers send what changed after the last one they sent.
  let version = 0;
  let structureVersion = 0;
  const chapterVersion = new Map<string, number>();

  const readChapter = (id: string) =>
    Effect.map(readFile(BookLayout.chapterPath(id)), (raw) => {
      if (Option.isNone(raw)) chapters.delete(id);
      else {
        const chapter = BookLayout.parseChapter(raw.value);
        chapters.set(id, { title: chapter.title, outline: chapter.outline, words: Prose.countWords(chapter.body) });
      }
    });

  /** book.json, the volume files, the synopsis and the deleted chapters: read on open and after structure changes. */
  const readStructure = Effect.gen(function* () {
    const { book, volumes } = yield* readBook;
    const volumeFiles = yield* Effect.forEach(volumes, (v) => readFile(BookLayout.volumePath(v.id)), { concurrency: 16 });
    // A listed chapter the cache lacks was written while book.json was being changed; read it now.
    const unread = volumes.flatMap((v) => v.chapters).filter((id) => !chapters.has(id));
    yield* Effect.forEach(unread, readChapter, { concurrency: 16, discard: true });
    structure = {
      title: book.title,
      volumes,
      volumeText: new Map(volumes.map((v, i) => [v.id, Option.getOrElse(volumeFiles[i] ?? Option.none(), () => "")])),
      synopsis: Option.getOrElse(yield* readFile(BookLayout.SYNOPSIS), () => ""),
      deleted: yield* readDeleted,
    };
    return structure;
  });

  const load = Effect.gen(function* () {
    yield* Effect.forEach(yield* chapterFiles, readChapter, { concurrency: 16, discard: true });
    yield* readStructure;
  });

  const isStructure = (event: BookEvent) =>
    event._tag === "PlanChanged" ||
    ((event._tag === "Written" || event._tag === "DocumentChanged") &&
      (event.path === BookLayout.BOOK_JSON || event.path === BookLayout.SYNOPSIS || event.path.startsWith(`${BookLayout.VOLUMES_DIR}/`)));

  const chapterOf = (event: BookEvent) =>
    (event._tag === "Written" || event._tag === "DocumentChanged") && event.path.startsWith(`${BookLayout.CHAPTERS_DIR}/`) && event.path.endsWith(".md")
      ? event.path.slice(BookLayout.CHAPTERS_DIR.length + 1, -".md".length)
      : undefined;

  /** Applies the events since the last sync to the cache. */
  const sync = planLock.withPermits(1)(
    Effect.gen(function* () {
      let restructured = structure === undefined;
      for (const event of yield* PubSub.takeUpTo(inbox, Number.POSITIVE_INFINITY)) {
        const id = chapterOf(event);
        if (id !== undefined) {
          yield* readChapter(id);
          chapterVersion.set(id, ++version);
        } else if (isStructure(event)) {
          restructured = true;
          structureVersion = ++version;
        }
      }
      return { current: restructured ? yield* readStructure : structure! };
    }),
  );

  /** The plan from what is in memory. */
  const assemble = (current: Structure): PlanView => {
    let words = 0;
    let volumeNumber = 0;
    let chapterNumber = 0;
    const listed = new Set<string>();
    const volumes = current.volumes.map((volume): PlanVolume => {
      const extra = volume.extra === true;
      const rows = volume.chapters.map((id): PlanChapter => {
        listed.add(id);
        const info = chapters.get(id);
        words += info?.words ?? 0;
        return {
          id,
          path: BookLayout.chapterPath(id),
          number: extra ? null : ++chapterNumber,
          title: info?.title ?? "",
          outline: info?.outline ?? "",
          words: info?.words ?? 0,
          missing: info === undefined,
        };
      });
      const text = current.volumeText.get(volume.id) ?? "";
      return {
        id: volume.id,
        path: BookLayout.volumePath(volume.id),
        number: extra ? null : ++volumeNumber,
        title: BookLayout.readPart(text, "title"),
        outline: BookLayout.readPart(text, "body"),
        extra,
        chapters: rows,
      };
    });
    const onDisk = [...chapters.keys()];
    const present = new Set([...listed, ...onDisk]);
    return {
      title: current.title,
      synopsis: { path: BookLayout.SYNOPSIS, text: current.synopsis },
      volumes,
      unlisted: onDisk.filter((id) => !listed.has(id)).sort(),
      deleted: current.deleted.filter((d) => !present.has(d.id)),
      words,
    };
  };

  /** The plan, read between writes (a structure edit writes several files). */
  const get = Effect.fn("Plan.get")(function* () {
    return yield* manuscript.snapshot(Effect.map(sync, ({ current }) => assemble(current)));
  });

  /**
   * The whole plan, then after each change either one chapter (its text changed: title, outline, words) or the
   * whole plan again (book.json, a volume, the synopsis or the set of chapter files changed). Every watcher keeps
   * the version it last sent and sends what changed after it, so a write reaches each watcher, once.
   */
  const watch = () =>
    Stream.unwrap(
      Effect.gen(function* () {
        const subscription = yield* events.subscribe;
        let seen = 0;
        const since = (all: boolean) =>
          manuscript.snapshot(
            Effect.map(sync, ({ current }): Array<PlanUpdate> => {
              const plan = assemble(current);
              const last = seen;
              seen = version;
              if (all || structureVersion > last) return [{ _tag: "Full", plan }];
              const rows = plan.volumes.flatMap((v) => v.chapters);
              const changed = [...chapterVersion].filter(([, at]) => at > last).map(([id]) => rows.find((row) => row.id === id));
              if (changed.some((row) => row?.missing)) return [{ _tag: "Full", plan }];
              return changed.flatMap((chapter) => (chapter ? [{ _tag: "Chapter", chapter, words: plan.words } as const] : []));
            }),
          );
        const first = yield* since(true);
        return Stream.concat(
          Stream.fromIterable(first),
          Stream.fromSubscription(subscription).pipe(
            Stream.filter((e) => chapterOf(e) !== undefined || isStructure(e)),
            Stream.mapEffect(() => since(false)),
            Stream.flatMap((updates) => Stream.fromIterable(updates)),
          ),
        );
      }),
    ).pipe(Stream.interruptWhen(events.closed));

  const createVolume = Effect.fn("Plan.createVolume")(function* (input: { title?: string; extra?: boolean; index?: number }) {
    return yield* edit(({ book, volumes }) =>
      Effect.gen(function* () {
        const id = yield* freshId(volumes, BookLayout.VOLUMES_DIR);
        volumes.splice(clampIndex(input.index, volumes.length), 0, { id, ...(input.extra ? { extra: true } : {}), chapters: [] });
        const file = BookLayout.volumePath(id);
        const content = BookLayout.replacePart("", "title", input.title ?? "");
        return {
          files: [{ path: file, content }, bookFile(book, volumes)],
          message: `新建卷：${BookLayout.label({ volumes }, file, content)}`,
          result: id,
        };
      }),
    );
  });

  const setVolumeExtra = Effect.fn("Plan.setVolumeExtra")(function* (input: { id: string; extra: boolean }) {
    return yield* edit(({ book, volumes }) =>
      Effect.gen(function* () {
        const volume = yield* findVolume(volumes, input.id);
        const was = yield* labelOf(volumes, BookLayout.volumePath(input.id));
        if (input.extra) volume.extra = true;
        else delete volume.extra;
        return { files: [bookFile(book, volumes)], message: `${input.extra ? "设为番外卷" : "设为正文卷"}：${was}`, result: undefined };
      }),
    );
  });

  const deleteVolume = Effect.fn("Plan.deleteVolume")(function* (input: { id: string }) {
    return yield* edit(({ book, volumes }) =>
      Effect.gen(function* () {
        const volume = yield* findVolume(volumes, input.id);
        if (volume.chapters.length > 0) return yield* new VolumeNotEmpty({ id: input.id });
        const was = yield* labelOf(volumes, BookLayout.volumePath(input.id));
        return {
          files: [{ path: BookLayout.volumePath(input.id), content: null }, bookFile(book, volumes.filter((v) => v !== volume))],
          message: `删除卷：${was}`,
          result: undefined,
        };
      }),
    );
  });

  const moveVolume = Effect.fn("Plan.moveVolume")(function* (input: { id: string; index: number }) {
    return yield* edit(({ book, volumes }) =>
      Effect.gen(function* () {
        const volume = yield* findVolume(volumes, input.id);
        const was = yield* labelOf(volumes, BookLayout.volumePath(input.id));
        const rest = volumes.filter((v) => v !== volume);
        rest.splice(clampIndex(input.index, rest.length), 0, volume);
        return { files: [bookFile(book, rest)], message: `调整卷顺序：${was}`, result: undefined };
      }),
    );
  });

  const createChapter = Effect.fn("Plan.createChapter")(function* (input: { volume: string; index?: number }) {
    return yield* edit(({ book, volumes }) =>
      Effect.gen(function* () {
        const volume = yield* findVolume(volumes, input.volume);
        const id = yield* freshId(volumes, BookLayout.CHAPTERS_DIR);
        volume.chapters.splice(clampIndex(input.index, volume.chapters.length), 0, id);
        return {
          files: [{ path: BookLayout.chapterPath(id), content: "" }, bookFile(book, volumes)],
          message: `新建章：${BookLayout.label({ volumes }, BookLayout.chapterPath(id), "")}`,
          result: id,
        };
      }),
    );
  });

  /** Moves a chapter to `index` in `volume`; a chapter file book.json does not list is put back this way. */
  const moveChapter = Effect.fn("Plan.moveChapter")(function* (input: { id: string; volume: string; index: number }) {
    return yield* edit(({ book, volumes }) =>
      Effect.gen(function* () {
        const to = yield* findVolume(volumes, input.volume);
        const was = yield* labelOf(volumes, BookLayout.chapterPath(input.id));
        const from = volumes.find((v) => v.chapters.includes(input.id));
        if (from) from.chapters.splice(from.chapters.indexOf(input.id), 1);
        else if (!(yield* fs.exists(path.join(dir, BookLayout.chapterPath(input.id))))) {
          return yield* new NotInPlan({ id: input.id });
        }
        to.chapters.splice(clampIndex(input.index, to.chapters.length), 0, input.id);
        return { files: [bookFile(book, volumes)], message: `调整章顺序：${was}`, result: undefined };
      }),
    );
  });

  const deleteChapter = Effect.fn("Plan.deleteChapter")(function* (input: { id: string }) {
    return yield* edit(({ book, volumes }) =>
      Effect.gen(function* () {
        const volume = yield* findChapter(volumes, input.id);
        const was = yield* labelOf(volumes, BookLayout.chapterPath(input.id));
        volume.chapters.splice(volume.chapters.indexOf(input.id), 1);
        return {
          files: [{ path: BookLayout.chapterPath(input.id), content: null }, bookFile(book, volumes)],
          message: `删除章：${was}`,
          trailers: [[BookLayout.DELETED_CHAPTER, input.id]],
          result: undefined,
        };
      }),
    );
  });

  /** The rest of the chapter's body from `at` becomes a new, untitled chapter right after it; the outline stays. */
  const splitChapter = Effect.fn("Plan.splitChapter")(function* (input: { id: string; at: number }) {
    return yield* edit(({ book, volumes }) =>
      Effect.gen(function* () {
        const volume = yield* findChapter(volumes, input.id);
        const path = BookLayout.chapterPath(input.id);
        const raw = Option.getOrElse(yield* readFile(path), () => "");
        const body = BookLayout.readPart(raw, "body");
        const at = clampIndex(input.at, body.length);
        const was = BookLayout.label({ volumes }, path, raw);
        const id = yield* freshId(volumes, BookLayout.CHAPTERS_DIR);
        volume.chapters.splice(volume.chapters.indexOf(input.id) + 1, 0, id);
        return {
          files: [
            { path, content: BookLayout.replacePart(raw, "body", body.slice(0, at)) },
            { path: BookLayout.chapterPath(id), content: BookLayout.replacePart("", "body", body.slice(at).replace(/^\n+/, "")) },
            bookFile(book, volumes),
          ],
          message: `拆章：${was}`,
          trailers: [[BookLayout.SPLIT_FROM, input.id]],
          result: id,
        };
      }),
    );
  });

  /** The next chapter (across volumes of the same kind, regular or extra) joins this one: body after body, outline after outline. */
  const mergeChapter = Effect.fn("Plan.mergeChapter")(function* (input: { id: string }) {
    return yield* edit(({ book, volumes }) =>
      Effect.gen(function* () {
        const volume = yield* findChapter(volumes, input.id);
        const order = volumes.filter((v) => (v.extra === true) === (volume.extra === true)).flatMap((v) => v.chapters);
        const next = order[order.indexOf(input.id) + 1];
        if (next === undefined) return yield* new NothingToMerge({ id: input.id });
        const path = BookLayout.chapterPath(input.id);
        const raw = Option.getOrElse(yield* readFile(path), () => "");
        const message = `合章：${yield* labelOf(volumes, BookLayout.chapterPath(next))} 并入 ${BookLayout.label({ volumes }, path, raw)}`;
        const other = BookLayout.parseChapter(Option.getOrElse(yield* readFile(BookLayout.chapterPath(next)), () => ""));
        const join = (a: string, b: string, gap: string) => (a.trim() === "" ? b : b.trim() === "" ? a : `${a.trimEnd()}${gap}${b}`);
        const outline = join(BookLayout.readPart(raw, "outline"), other.outline, "\n");
        const joined = BookLayout.replacePart(raw, "body", join(BookLayout.readPart(raw, "body"), other.body, "\n\n"));
        const merged = outline === BookLayout.readPart(raw, "outline") ? joined : BookLayout.replacePart(joined, "outline", outline);
        const from = volumes.find((v) => v.chapters.includes(next))!;
        from.chapters.splice(from.chapters.indexOf(next), 1);
        return {
          files: [{ path, content: merged }, { path: BookLayout.chapterPath(next), content: null }, bookFile(book, volumes)],
          message,
          trailers: [[BookLayout.MERGED_FROM, next]],
          result: undefined,
        };
      }),
    );
  });

  // A book.json an outside tool broke opens anyway; reading the plan reports it.
  yield* load.pipe(Effect.catchTag("InvalidBookJson", () => Effect.void));

  return {
    get,
    splitChapter,
    mergeChapter,
    watch,
    createVolume,
    setVolumeExtra,
    deleteVolume,
    moveVolume,
    createChapter,
    moveChapter,
    deleteChapter,
  };
});

/** The book's structure: volumes and chapters by id, their order and numbers. Titles and outlines go through Manuscript. */
export class Plan extends Context.Service<Plan, Effect.Success<typeof make>>()("bunsho/Plan") {
  static readonly layer = Layer.effect(Plan, make);
}
