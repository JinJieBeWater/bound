import { describe, expect, it } from "@effect/vitest";
import { Database } from "bun:sqlite";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as ConfigProvider from "effect/ConfigProvider";
import * as Layer from "effect/Layer";
import * as TestClock from "effect/testing/TestClock";
import * as BookDb from "./BookDb.ts";
import { Book } from "./BookDb.ts";
import { Library } from "./Library.ts";
import { Plan } from "./Plan.ts";
import { Preferences } from "./Preferences.ts";
import { AppTestLayer as TestLayer, tempDir } from "./testing.ts";

const meta = (file: string) => {
  const db = new Database(file, { readonly: true });
  try {
    return Object.fromEntries(
      db
        .query<{ key: string; value: string }, []>("SELECT key, value FROM meta")
        .all()
        .map((r) => [r.key, r.value]),
    );
  } finally {
    db.close();
  }
};

/** Reads the book from another process, as a second app would. */
const readElsewhere = async (file: string) => {
  const child = Bun.spawn(
    [
      "bun",
      "-e",
      `new (require("bun:sqlite").Database)(${JSON.stringify(file)}).query("SELECT count(*) FROM meta").all()`,
    ],
    {
      stderr: "pipe",
    },
  );
  return { code: await child.exited, stderr: await new Response(child.stderr).text() };
};

describe("Library", () => {
  it.effect("creates a book file with its id and title, and opens it", () =>
    Effect.gen(function* () {
      const library = yield* Library;
      const file = `${yield* tempDir}/夜行.bound`;

      const opened = yield* library.create({ path: file, title: "夜行" });

      expect(opened).toMatchObject({ path: file, title: "夜行" });
      expect((yield* library.use(Book)).file).toBe(file);
      yield* library.close();
      expect(meta(file)).toEqual({ id: opened.id, title: "夜行" });
      expect(opened.id).toMatch(/^[0-9a-f-]{36}$/);
    }).pipe(Effect.provide(TestLayer), Effect.scoped),
  );

  it.effect("refuses to create a book over an existing file", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const file = `${yield* tempDir}/稿.bound`;
      yield* fs.writeFileString(file, "旧稿");
      const error = yield* Effect.flip((yield* Library).create({ path: file, title: "x" }));
      expect(error._tag).toBe("BookExists");
      expect(yield* fs.readFileString(file)).toBe("旧稿");
    }).pipe(Effect.provide(TestLayer), Effect.scoped),
  );

  it.effect("refuses a file that is not a book and writes nothing to it", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const library = yield* Library;
      const dir = yield* tempDir;
      yield* fs.writeFileString(`${dir}/稿.txt`, "旧稿");
      const other = new Database(`${dir}/别的.sqlite`);
      other.run("PRAGMA journal_mode = WAL");
      other.run("CREATE TABLE notes (x TEXT)");
      other.close();
      const before = yield* fs.readFile(`${dir}/别的.sqlite`);

      for (const file of [`${dir}/稿.txt`, `${dir}/别的.sqlite`, `${dir}/没有.bound`]) {
        expect((yield* Effect.flip(library.open(file)))._tag).toBe("NotABook");
      }
      expect(yield* fs.readFileString(`${dir}/稿.txt`)).toBe("旧稿");
      expect(yield* fs.readFile(`${dir}/别的.sqlite`)).toEqual(before);
      expect(yield* fs.exists(`${dir}/没有.bound`)).toBe(false);
      expect((yield* Effect.flip(library.use(Book)))._tag).toBe("NoBookOpen");
      expect(yield* library.recent()).toEqual([]);
    }).pipe(Effect.provide(TestLayer), Effect.scoped),
  );

  it.effect(
    "a book the system will not let it read fails as FileFailed, not as a damaged book",
    () =>
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem;
        const library = yield* Library;
        const file = `${yield* tempDir}/锁.bound`;
        yield* library.create({ path: file, title: "锁" });
        yield* library.close();
        yield* fs.chmod(file, 0o000);
        expect((yield* Effect.flip(library.open(file)))._tag).toBe("FileFailed");
      }).pipe(Effect.provide(TestLayer), Effect.scoped),
  );

  it.effect("holds the book's file while it is open: no second server can read or write it", () =>
    Effect.gen(function* () {
      const library = yield* Library;
      const file = `${yield* tempDir}/夜行.bound`;
      yield* library.create({ path: file, title: "夜行" });

      const second = yield* Effect.flip(Effect.scoped(Layer.build(BookDb.layer(file))));
      expect(second._tag).toBe("BookInUse");
      const elsewhere = yield* Effect.promise(() => readElsewhere(file));
      expect(elsewhere.code).not.toBe(0);
      expect(elsewhere.stderr).toContain("locked");

      yield* library.close();
      expect((yield* Effect.promise(() => readElsewhere(file))).code).toBe(0);
      yield* Effect.scoped(Layer.build(BookDb.layer(file)));
    }).pipe(Effect.provide(TestLayer), Effect.scoped),
  );

  it.effect(
    "opening the open book again returns it; opening another closes the first, unless it fails to open",
    () =>
      Effect.gen(function* () {
        const library = yield* Library;
        const dir = yield* tempDir;
        const first = yield* library.create({ path: `${dir}/一.bound`, title: "一" });
        expect(yield* library.open(`${dir}/一.bound`)).toEqual(first);
        yield* library.create({ path: `${dir}/二.bound`, title: "二" });
        expect((yield* library.use(Book)).file).toBe(`${dir}/二.bound`);
        expect((yield* Effect.promise(() => readElsewhere(`${dir}/一.bound`))).code).toBe(0);
        expect((yield* Effect.flip(library.open(`${dir}/没有.bound`)))._tag).toBe("NotABook");
        expect((yield* library.use(Book)).file).toBe(`${dir}/二.bound`);
      }).pipe(Effect.provide(TestLayer), Effect.scoped),
  );

  it.effect("lists books opened before, newest first, marks a moved file, and forgets one", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const library = yield* Library;
      const dir = yield* tempDir;
      yield* library.create({ path: `${dir}/一.bound`, title: "一" });
      yield* TestClock.adjust("1 minute");
      yield* library.create({ path: `${dir}/二.bound`, title: "二" });
      yield* library.close();
      yield* fs.rename(`${dir}/一.bound`, `${dir}/挪走.bound`);

      const recent = yield* library.recent();
      expect(recent.map((b) => [b.title, b.missing])).toEqual([
        ["二", false],
        ["一", true],
      ]);
      yield* library.forget(`${dir}/一.bound`);
      expect((yield* library.recent()).map((b) => b.title)).toEqual(["二"]);
    }).pipe(Effect.provide(TestLayer), Effect.scoped),
  );

  it.effect("a new book comes with one untitled volume holding its first chapter", () =>
    Effect.gen(function* () {
      const library = yield* Library;
      yield* library.create({ path: `${yield* tempDir}/夜行.bound`, title: "夜行" });
      const plan = yield* library.use(Effect.flatMap(Plan, (p) => p.get()));
      expect(
        plan.volumes.map((v) => [v.title, v.chapters.map((c) => [c.number, c.title])]),
      ).toEqual([["", [[1, ""]]]]);
    }).pipe(Effect.provide(TestLayer), Effect.scoped),
  );

  it.effect("renames the open book, in the book and on the shelf", () =>
    Effect.gen(function* () {
      const library = yield* Library;
      const path = `${yield* tempDir}/夜行.bound`;
      yield* library.create({ path, title: "夜行" });
      yield* library.rename({ title: "夜雨行" });
      expect((yield* library.use(Effect.flatMap(Plan, (p) => p.get()))).title).toBe("夜雨行");
      expect((yield* library.recent()).map((b) => b.title)).toEqual(["夜雨行"]);
      expect((yield* library.open(path)).title).toBe("夜雨行");
      yield* library.close();
      expect(meta(path).title).toBe("夜雨行");
    }).pipe(Effect.provide(TestLayer), Effect.scoped),
  );

  it.effect(
    "puts new books in ~/Documents/bound/, numbered past files that exist, making the folder",
    () =>
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem;
        const library = yield* Library;
        const home = yield* tempDir;
        yield* fs.makeDirectory(`${home}/Documents/bound`, { recursive: true });
        yield* fs.writeFileString(`${home}/Documents/bound/夜行.bound`, "");
        const suggest = (title: string) =>
          library
            .suggestPath({ title })
            .pipe(
              Effect.provide(ConfigProvider.layer(ConfigProvider.fromEnvRecord({ HOME: home }))),
            );
        expect(yield* suggest("夜行")).toBe(`${home}/Documents/bound/夜行 2.bound`);
        expect(yield* suggest("上/下")).toBe(`${home}/Documents/bound/上／下.bound`);
        expect(yield* suggest(" ")).toBe(`${home}/Documents/bound/未命名.bound`);
        // BOUND_BOOKS_DIR (the tests' throwaway folder) takes its place; a folder not there yet is made.
        const elsewhere = `${yield* tempDir}/书`;
        const suggestIn = library
          .suggestPath({ title: "夜行" })
          .pipe(
            Effect.provide(
              ConfigProvider.layer(
                ConfigProvider.fromEnvRecord({ HOME: home, BOUND_BOOKS_DIR: elsewhere }),
              ),
            ),
          );
        const file = yield* suggestIn;
        expect(file).toBe(`${elsewhere}/夜行.bound`);
        yield* library.create({ path: file, title: "夜行" });
        expect(yield* fs.exists(file)).toBe(true);
        // The folder the writer chose in 设置 comes before either.
        const chosen = `${yield* tempDir}/连载`;
        yield* (yield* Preferences).set({ booksDir: chosen });
        expect(yield* suggestIn).toBe(`${chosen}/夜行.bound`);
      }).pipe(Effect.provide(TestLayer), Effect.scoped),
  );
});
