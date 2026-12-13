import {
  type BookJson,
  InvalidName,
  NameTaken,
  NotInPlan,
  type Plan as PlanView,
  type PlanChapter,
  VolumeNotEmpty,
} from "@bunsho/contracts";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Path from "effect/Path";
import { CurrentBook, decodeBookJson } from "./Book.ts";
import * as BookLayout from "./BookLayout.ts";
import { Events } from "./Events.ts";
import { Git } from "./Git.ts";
import { Manuscript } from "./Manuscript.ts";
import * as Prose from "./Prose.ts";

type Volumes = Array<{ name: string; chapters: string[] }>;

const clampIndex = (index: number | undefined, length: number) =>
  index === undefined ? length : Math.max(0, Math.min(length, Math.trunc(index)));

const make = Effect.gen(function* () {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const current = yield* CurrentBook;
  const manuscript = yield* Manuscript;
  const git = yield* Git;
  const events = yield* Events;

  const readFile = (dir: string, file: string) =>
    fs.readFileString(path.join(dir, file)).pipe(Effect.map(BookLayout.normalize), Effect.option);

  const readBookIn = (dir: string) =>
    Effect.gen(function* () {
      const raw = yield* fs.readFileString(path.join(dir, BookLayout.BOOK_JSON)).pipe(Effect.orDie);
      const book = yield* decodeBookJson(raw).pipe(Effect.orDie);
      const volumes: Volumes = book.volumes.map((v) => ({ name: v.name, chapters: [...v.chapters] }));
      return { dir, book, volumes };
    });

  const readBook = Effect.flatMap(current.get, ({ dir }) => readBookIn(dir));

  /** Reads book.json, decides the edit and writes it in one step under the manuscript lock. */
  const edit = <A, E>(
    decide: (book: Effect.Success<ReturnType<typeof readBookIn>>) => Effect.Effect<{ files: Array<{ path: string; content: string | null }>; message: string; result: A }, E>,
  ) => manuscript.writeStructure((dir) => Effect.flatMap(readBookIn(dir), decide));

  const bookFile = (book: BookJson, volumes: Volumes) => ({
    path: BookLayout.BOOK_JSON,
    content: `${JSON.stringify({ ...book, volumes }, null, 2)}\n`,
  });

  const nameFor = (title: string) =>
    Effect.fromNullishOr(BookLayout.fileNameFor(title)).pipe(Effect.mapError(() => new InvalidName({ title })));

  const findVolume = (volumes: Volumes, name: string) =>
    Effect.fromNullishOr(volumes.find((v) => v.name === name)).pipe(Effect.mapError(() => new NotInPlan({ name })));

  const findChapter = (volumes: Volumes, name: string) =>
    Effect.fromNullishOr(volumes.find((v) => v.chapters.includes(name))).pipe(
      Effect.mapError(() => new NotInPlan({ name })),
    );

  const chapterTaken = (dir: string, volumes: Volumes, name: string) =>
    Effect.map(fs.exists(path.join(dir, BookLayout.chapterPath(name))).pipe(Effect.orDie), (onDisk) =>
      onDisk || volumes.some((v) => v.chapters.includes(name)),
    );

  const readPlan = Effect.gen(function* () {
    const { dir, book, volumes } = yield* readBook;
    let words = 0;
    const listed = new Set<string>();
    const planVolumes = [];
    for (const volume of volumes) {
      const chapters: PlanChapter[] = [];
      for (const name of volume.chapters) {
        listed.add(name);
        const file = BookLayout.chapterPath(name);
        const raw = yield* readFile(dir, file);
        const chapter = raw._tag === "Some" ? BookLayout.parseChapter(raw.value) : { outline: "", body: "" };
        const count = Prose.countWords(chapter.body);
        words += count;
        chapters.push({ name, path: file, outline: chapter.outline, words: count, missing: raw._tag === "None" });
      }
      const volumeFile = BookLayout.volumePath(volume.name);
      const outline = yield* readFile(dir, volumeFile);
      planVolumes.push({ name: volume.name, path: volumeFile, outline: outline._tag === "Some" ? outline.value : "", chapters });
    }
    const onDisk = yield* fs.readDirectory(path.join(dir, BookLayout.CHAPTERS_DIR)).pipe(Effect.orElseSucceed(() => []));
    const unlisted = onDisk
      .filter((f) => f.endsWith(".md"))
      .map((f) => f.slice(0, -3))
      .filter((name) => !listed.has(name))
      .sort();
    // Chapters deleted at some point and not back on disk: restorable from their history.
    const removed = yield* git
      .run(dir, ["log", "--diff-filter=D", "--format=", "--name-only", "--", `${BookLayout.CHAPTERS_DIR}/`])
      .pipe(Effect.orDie);
    const onDiskNames = new Set(onDisk.filter((f) => f.endsWith(".md")).map((f) => f.slice(0, -3)));
    const deleted = [
      ...new Set(
        removed.stdout
          .split("\n")
          .filter((l) => l.startsWith(`${BookLayout.CHAPTERS_DIR}/`) && l.endsWith(".md"))
          .map((l) => l.slice(BookLayout.CHAPTERS_DIR.length + 1, -3))
          .filter((name) => !onDiskNames.has(name)),
      ),
    ];
    const master = yield* readFile(dir, BookLayout.MASTER_OUTLINE);
    return {
      title: book.title,
      master: { path: BookLayout.MASTER_OUTLINE, text: master._tag === "Some" ? master.value : "" },
      volumes: planVolumes,
      unlisted,
      deleted,
      words,
    } satisfies PlanView;
  });

  /** The plan, read between writes (a structure edit writes several files). */
  const get = manuscript.snapshot(readPlan);

  const createVolume = (input: { title: string }) =>
    edit(({ book, volumes }) =>
      Effect.gen(function* () {
        const name = yield* nameFor(input.title);
        if (volumes.some((v) => v.name === name)) return yield* new NameTaken({ name });
        volumes.push({ name, chapters: [] });
        return {
          files: [{ path: BookLayout.volumePath(name), content: "" }, bookFile(book, volumes)],
          message: `新建卷：${name}`,
          result: name,
        };
      }),
    );

  const renameVolume = (input: { name: string; title: string }) =>
    edit(({ dir, book, volumes }) =>
      Effect.gen(function* () {
        const volume = yield* findVolume(volumes, input.name);
        const name = yield* nameFor(input.title);
        if (name !== volume.name && volumes.some((v) => v.name === name)) return yield* new NameTaken({ name });
        const outline = yield* readFile(dir, BookLayout.volumePath(volume.name));
        volume.name = name;
        return {
          files:
            name === input.name
              ? []
              : [
                  { path: BookLayout.volumePath(input.name), content: null },
                  { path: BookLayout.volumePath(name), content: outline._tag === "Some" ? outline.value : "" },
                  bookFile(book, volumes),
                ],
          message: `卷改名：${input.name} → ${name}`,
          result: name,
        };
      }),
    );

  const deleteVolume = (input: { name: string }) =>
    edit(({ book, volumes }) =>
      Effect.gen(function* () {
        const volume = yield* findVolume(volumes, input.name);
        if (volume.chapters.length > 0) return yield* new VolumeNotEmpty({ name: input.name });
        return {
          files: [{ path: BookLayout.volumePath(input.name), content: null }, bookFile(book, volumes.filter((v) => v !== volume))],
          message: `删除卷：${input.name}`,
          result: undefined,
        };
      }),
    );

  const moveVolume = (input: { name: string; index: number }) =>
    edit(({ book, volumes }) =>
      Effect.gen(function* () {
        const volume = yield* findVolume(volumes, input.name);
        const rest = volumes.filter((v) => v !== volume);
        rest.splice(clampIndex(input.index, rest.length), 0, volume);
        return { files: [bookFile(book, rest)], message: `调整卷顺序：${input.name}`, result: undefined };
      }),
    );

  const createChapter = (input: { volume: string; title: string; index?: number }) =>
    edit(({ dir, book, volumes }) =>
      Effect.gen(function* () {
        const volume = yield* findVolume(volumes, input.volume);
        const name = yield* nameFor(input.title);
        if (yield* chapterTaken(dir, volumes, name)) return yield* new NameTaken({ name });
        volume.chapters.splice(clampIndex(input.index, volume.chapters.length), 0, name);
        const content = BookLayout.formatChapter({ outline: "", title: input.title.trim(), body: "" });
        return {
          files: [{ path: BookLayout.chapterPath(name), content }, bookFile(book, volumes)],
          message: `新建章：${name}`,
          result: name,
        };
      }),
    );

  const renameChapter = (input: { name: string; title: string }) =>
    edit(({ dir, book, volumes }) =>
      Effect.gen(function* () {
        const volume = yield* findChapter(volumes, input.name);
        const name = yield* nameFor(input.title);
        if (name !== input.name && (yield* chapterTaken(dir, volumes, name))) return yield* new NameTaken({ name });
        const raw = yield* readFile(dir, BookLayout.chapterPath(input.name));
        const content = BookLayout.retitle(raw._tag === "Some" ? raw.value : "", input.title.trim());
        volume.chapters[volume.chapters.indexOf(input.name)] = name;
        return {
          files: [
            ...(name === input.name ? [] : [{ path: BookLayout.chapterPath(input.name), content: null }]),
            { path: BookLayout.chapterPath(name), content },
            bookFile(book, volumes),
          ],
          message: `章改名：${input.name} → ${name}`,
          result: name,
        };
      }),
    );

  /** Moves a chapter to `index` in `volume`; a chapter file book.json does not list is put back this way. */
  const moveChapter = (input: { name: string; volume: string; index: number }) =>
    edit(({ dir, book, volumes }) =>
      Effect.gen(function* () {
        const to = yield* findVolume(volumes, input.volume);
        const from = volumes.find((v) => v.chapters.includes(input.name));
        if (from) from.chapters.splice(from.chapters.indexOf(input.name), 1);
        else if (!(yield* fs.exists(path.join(dir, BookLayout.chapterPath(input.name))).pipe(Effect.orDie))) {
          return yield* new NotInPlan({ name: input.name });
        }
        to.chapters.splice(clampIndex(input.index, to.chapters.length), 0, input.name);
        return { files: [bookFile(book, volumes)], message: `调整章顺序：${input.name}`, result: undefined };
      }),
    );

  const deleteChapter = (input: { name: string }) =>
    edit(({ book, volumes }) =>
      Effect.gen(function* () {
        const volume = yield* findChapter(volumes, input.name);
        volume.chapters.splice(volume.chapters.indexOf(input.name), 1);
        return {
          files: [{ path: BookLayout.chapterPath(input.name), content: null }, bookFile(book, volumes)],
          message: `删除章：${input.name}`,
          result: undefined,
        };
      }),
    );

  return {
    get,
    /** The plan now, and after every change to the book's files (word counts follow saves). */
    watch: events.watch(get, (e) => e._tag === "Written" || e._tag === "DocumentChanged" || e._tag === "PlanChanged"),
    createVolume,
    renameVolume,
    deleteVolume,
    moveVolume,
    createChapter,
    renameChapter,
    moveChapter,
    deleteChapter,
  };
});

/** The book's structure: volumes and chapters, their order and names. Outline text goes through Manuscript. */
export class Plan extends Context.Service<Plan, Effect.Success<typeof make>>()("bunsho/Plan") {
  static readonly layer = Layer.effect(Plan, make);
}
