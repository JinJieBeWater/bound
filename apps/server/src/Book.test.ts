import { describe, expect, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as Exit from "effect/Exit";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import { BunServices } from "@effect/platform-bun";
import { CurrentBook, Library } from "./Book.ts";
import { Git } from "./Git.ts";
import { Settings } from "./Settings.ts";

const TestLayer = Effect.gen(function* () {
  const fs = yield* FileSystem.FileSystem;
  const home = yield* fs.makeTempDirectoryScoped({ prefix: "bunsho-home-" });
  return Library.layer.pipe(
    Layer.provideMerge(CurrentBook.layer),
    Layer.provideMerge(Settings.layer(`${home}/settings.json`)),
    Layer.provideMerge(Git.layer),
  );
}).pipe(Layer.unwrap, Layer.provideMerge(BunServices.layer));

const tempDir = Effect.flatMap(Effect.service(FileSystem.FileSystem), (fs) => fs.makeTempDirectoryScoped({ prefix: "bunsho-book-" }));

describe("Library", () => {
  it.effect("creates a book folder with its files, git and a first commit, and opens it", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const library = yield* Library;
      const dir = `${yield* tempDir}/夜行`;

      yield* library.create({ dir, title: "夜行" });

      expect(JSON.parse(yield* fs.readFileString(`${dir}/book.json`))).toEqual({ title: "夜行", volumes: [] });
      for (const file of ["总纲.md", "AGENTS.md", ".gitignore"]) expect(yield* fs.exists(`${dir}/${file}`)).toBe(true);
      for (const folder of ["volumes", "chapters", "notes"]) expect(yield* fs.exists(`${dir}/${folder}`)).toBe(true);
      expect(yield* fs.readFileString(`${dir}/.gitignore`)).toContain(".novel/");
      const log = yield* (yield* Git).logFollow(dir, "book.json");
      expect(log).toHaveLength(1);
      expect((yield* (yield* Git).run(dir, ["status", "--porcelain"])).stdout).toBe("");

      expect((yield* (yield* CurrentBook).get).dir).toBe(dir);
      expect(yield* library.recent).toEqual([dir]);
    }).pipe(Effect.scoped, Effect.provide(TestLayer)),
  );

  it.effect("refuses to create a book in a folder that has files", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const dir = yield* tempDir;
      yield* fs.writeFileString(`${dir}/稿.txt`, "x");
      const exit = yield* Effect.exit((yield* Library).create({ dir, title: "x" }));
      expect(Exit.isFailure(exit) && exit.cause.toString()).toContain("FolderNotEmpty");
    }).pipe(Effect.scoped, Effect.provide(TestLayer)),
  );

  it.effect("refuses a folder that is not a book and writes nothing to it", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const library = yield* Library;
      const dir = yield* tempDir;
      yield* fs.writeFileString(`${dir}/稿.md`, "旧稿");
      yield* fs.writeFileString(`${dir}/book.json`, "{ not json");

      const exit = yield* Effect.exit(library.open(dir));
      expect(Exit.isFailure(exit) && exit.cause.toString()).toContain("NotABook");
      expect((yield* fs.readDirectory(dir)).sort()).toEqual(["book.json", "稿.md"]);
      expect(Option.isNone(yield* (yield* CurrentBook).option)).toBe(true);
      expect(yield* library.recent).toEqual([]);
    }).pipe(Effect.scoped, Effect.provide(TestLayer)),
  );

  it.effect("keeps recent books newest first, without duplicates, at most ten", () =>
    Effect.gen(function* () {
      const library = yield* Library;
      const root = yield* tempDir;
      const dirs = Array.from({ length: 12 }, (_, i) => `${root}/书${i}`);
      for (const dir of dirs) yield* library.create({ dir, title: "书" });
      yield* library.open(dirs[3]!);

      const recent = yield* library.recent;
      expect(recent).toHaveLength(10);
      expect(recent[0]).toBe(dirs[3]);
      expect(recent[1]).toBe(dirs[11]);
      expect(new Set(recent).size).toBe(10);
    }).pipe(Effect.scoped, Effect.provide(TestLayer)),
  );
});
