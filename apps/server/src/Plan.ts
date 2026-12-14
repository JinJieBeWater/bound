import {
  type BookJson,
  type DeletedChapter,
  InvalidBookJson,
  NotInPlan,
  type Plan as PlanView,
  type PlanChapter,
  type PlanVolume,
  VolumeNotEmpty,
} from "@bunsho/contracts";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Path from "effect/Path";
import { Book, decodeBookJson } from "./Book.ts";
import * as BookLayout from "./BookLayout.ts";
import { Events } from "./Events.ts";
import { type CommitFile, Git } from "./Git.ts";
import { Manuscript } from "./Manuscript.ts";
import * as Prose from "./Prose.ts";

type Volume = { id: string; extra?: boolean; chapters: string[] };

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
    const volumes: Array<Volume> = book.volumes.map((v) => ({ ...v, chapters: [...v.chapters] }));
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

  /** Chapters deleted through the app and not back in book.json or on disk, newest deletion first. */
  const readDeleted = (present: ReadonlySet<string>) =>
    Effect.gen(function* () {
      const seen = new Set<string>();
      const gone = (yield* git.trailers(dir, BookLayout.DELETED_CHAPTER)).filter((t) => {
        if (present.has(t.value) || seen.has(t.value)) return false;
        seen.add(t.value);
        return true;
      });
      const files = yield* git.showMany(
        dir,
        gone.map((t) => `${t.parent}:${BookLayout.chapterPath(t.value)}`),
      );
      return gone.map(
        (t, i): DeletedChapter => ({
          id: t.value,
          path: BookLayout.chapterPath(t.value),
          title: Option.match(files[i] ?? Option.none(), { onNone: () => "", onSome: (raw) => BookLayout.parseChapter(raw).title }),
          sha: t.parent,
        }),
      );
    });

  const readPlan = Effect.gen(function* () {
    const { book, volumes } = yield* readBook;
    let words = 0;
    let volumeNumber = 0;
    let chapterNumber = 0;
    const listed = new Set<string>();
    const planVolumes: Array<PlanVolume> = [];
    for (const volume of volumes) {
      const extra = volume.extra === true;
      const chapters: Array<PlanChapter> = [];
      for (const id of volume.chapters) {
        listed.add(id);
        const file = BookLayout.chapterPath(id);
        const raw = yield* readFile(file);
        const chapter = Option.match(raw, { onNone: () => ({ outline: "", title: "", body: "" }), onSome: BookLayout.parseChapter });
        const count = Prose.countWords(chapter.body);
        words += count;
        chapters.push({
          id,
          path: file,
          number: extra ? null : ++chapterNumber,
          title: chapter.title,
          outline: chapter.outline,
          words: count,
          missing: Option.isNone(raw),
        });
      }
      const file = BookLayout.volumePath(volume.id);
      const raw = Option.getOrElse(yield* readFile(file), () => "");
      planVolumes.push({
        id: volume.id,
        path: file,
        number: extra ? null : ++volumeNumber,
        title: BookLayout.readPart(raw, "title"),
        outline: BookLayout.readPart(raw, "body"),
        extra,
        chapters,
      });
    }
    const onDisk = yield* chapterFiles;
    const synopsis = yield* readFile(BookLayout.SYNOPSIS);
    return {
      title: book.title,
      synopsis: { path: BookLayout.SYNOPSIS, text: Option.getOrElse(synopsis, () => "") },
      volumes: planVolumes,
      unlisted: onDisk.filter((id) => !listed.has(id)).sort(),
      deleted: yield* readDeleted(new Set([...listed, ...onDisk])),
      words,
    } satisfies PlanView;
  });

  /** The plan, read between writes (a structure edit writes several files). */
  const get = Effect.fn("Plan.get")(function* () {
    return yield* manuscript.snapshot(readPlan);
  });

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
            { path: BookLayout.chapterPath(id), content: body.slice(at).replace(/^\n+/, "") },
            bookFile(book, volumes),
          ],
          message: `拆章：${was}`,
          trailers: [[BookLayout.SPLIT_FROM, input.id]],
          result: id,
        };
      }),
    );
  });

  /** The next chapter in the same volume joins this one: its body after this body, its outline after this outline. */
  const mergeChapter = Effect.fn("Plan.mergeChapter")(function* (input: { id: string }) {
    return yield* edit(({ book, volumes }) =>
      Effect.gen(function* () {
        const volume = yield* findChapter(volumes, input.id);
        const next = volume.chapters[volume.chapters.indexOf(input.id) + 1];
        if (next === undefined) return yield* new NotInPlan({ id: input.id });
        const path = BookLayout.chapterPath(input.id);
        const raw = Option.getOrElse(yield* readFile(path), () => "");
        const message = `合章：${yield* labelOf(volumes, BookLayout.chapterPath(next))} 并入 ${BookLayout.label({ volumes }, path, raw)}`;
        const other = BookLayout.parseChapter(Option.getOrElse(yield* readFile(BookLayout.chapterPath(next)), () => ""));
        const join = (a: string, b: string, gap: string) => (a.trim() === "" ? b : b.trim() === "" ? a : `${a.trimEnd()}${gap}${b}`);
        const outline = join(BookLayout.readPart(raw, "outline"), other.outline, "\n");
        const joined = BookLayout.replacePart(raw, "body", join(BookLayout.readPart(raw, "body"), other.body, "\n\n"));
        const merged = outline === BookLayout.readPart(raw, "outline") ? joined : BookLayout.replacePart(joined, "outline", outline);
        volume.chapters.splice(volume.chapters.indexOf(next), 1);
        return {
          files: [{ path, content: merged }, { path: BookLayout.chapterPath(next), content: null }, bookFile(book, volumes)],
          message,
          trailers: [[BookLayout.MERGED_FROM, next]],
          result: undefined,
        };
      }),
    );
  });

  return {
    get,
    splitChapter,
    mergeChapter,
    /** The plan now, and after every change to the book's files (word counts follow saves). */
    watch: () => events.watch(get(), (e) => e._tag === "Written" || e._tag === "DocumentChanged" || e._tag === "PlanChanged"),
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
