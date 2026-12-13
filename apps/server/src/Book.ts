import { BookJson, FolderNotEmpty, NoBookOpen, NotABook } from "@bunsho/contracts";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Path from "effect/Path";
import * as Ref from "effect/Ref";
import * as Schema from "effect/Schema";
import * as BookLayout from "./BookLayout.ts";
import { Git } from "./Git.ts";
import { Manuscript } from "./Manuscript.ts";
import { Settings } from "./Settings.ts";
import { Watcher } from "./Watcher.ts";

export interface OpenBook {
  /** Absolute path of the book folder. */
  readonly dir: string;
}

const makeCurrent = Effect.gen(function* () {
  const ref = yield* Ref.make(Option.none<OpenBook>());
  return {
    option: Ref.get(ref),
    get: Effect.flatMap(Ref.get(ref), (book) =>
      Option.isSome(book) ? Effect.succeed(book.value) : Effect.fail(new NoBookOpen()),
    ),
    set: (book: Option.Option<OpenBook>) => Ref.set(ref, book),
  };
});

/** The one book the server has open. */
export class CurrentBook extends Context.Service<CurrentBook, Effect.Success<typeof makeCurrent>>()("bunsho/CurrentBook") {
  static readonly layer = Layer.effect(CurrentBook, makeCurrent);
}

export const decodeBookJson = Schema.decodeUnknownEffect(Schema.fromJsonString(BookJson));

const makeLibrary = Effect.gen(function* () {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const git = yield* Git;
  const settings = yield* Settings;
  const current = yield* CurrentBook;
  const manuscript = yield* Manuscript;
  const watcher = yield* Watcher;

  const validate = (dir: string) =>
    Effect.gen(function* () {
      const refuse = (reason: string) => Effect.fail(new NotABook({ dir, reason }));
      const raw = yield* fs.readFileString(path.join(dir, BookLayout.BOOK_JSON)).pipe(Effect.option);
      if (Option.isNone(raw)) return yield* refuse("没有 book.json");
      const decoded = yield* Effect.option(decodeBookJson(raw.value));
      if (Option.isNone(decoded)) return yield* refuse("book.json 的格式不对");
      const toplevel = yield* git.run(dir, ["rev-parse", "--show-toplevel"], { okCodes: [128] }).pipe(Effect.orDie);
      const real = yield* fs.realPath(dir).pipe(Effect.orDie);
      if (toplevel.code !== 0 || toplevel.stdout.trim() !== real) return yield* refuse("不是 git 仓库的根目录");
    });

  const open = (input: string) =>
    Effect.gen(function* () {
      const dir = path.resolve(input);
      yield* validate(dir);
      yield* manuscript.commitPending();
      yield* fs.makeDirectory(path.join(dir, BookLayout.APP_DIR), { recursive: true }).pipe(Effect.orDie);
      yield* current.set(Option.some({ dir }));
      yield* watcher.start(dir);
      yield* settings.addRecentBook(dir).pipe(Effect.orDie);
      return { dir };
    });

  const create = (input: { dir: string; title: string }) =>
    Effect.gen(function* () {
      const dir = path.resolve(input.dir);
      const existing = yield* fs.readDirectory(dir).pipe(Effect.orElseSucceed(() => []));
      if (existing.length > 0) return yield* new FolderNotEmpty({ dir });
      const files: Array<[string, string]> = [
        [BookLayout.BOOK_JSON, `${JSON.stringify({ title: input.title, volumes: [] }, null, 2)}\n`],
        [BookLayout.MASTER_OUTLINE, ""],
        ["AGENTS.md", BookLayout.agentsMd(input.title)],
        [".gitignore", BookLayout.gitignore],
      ];
      yield* Effect.gen(function* () {
        for (const folder of [BookLayout.VOLUMES_DIR, BookLayout.CHAPTERS_DIR, BookLayout.NOTES_DIR]) {
          yield* fs.makeDirectory(path.join(dir, folder), { recursive: true });
        }
        for (const [file, content] of files) yield* fs.writeFileString(path.join(dir, file), content);
        yield* git.init(dir);
        yield* git.commit(dir, {
          files: files.map(([file, content]) => ({ path: file, content })),
          author: yield* git.writer(dir),
          message: `新建《${input.title}》`,
        });
      }).pipe(Effect.orDie);
      return yield* open(dir);
    });

  return {
    create,
    open,
    close: manuscript.commitPending().pipe(Effect.andThen(watcher.stop), Effect.andThen(current.set(Option.none()))),
    recent: settings.recentBooks,
  };
});

/** Creating and opening books, and the list of recent ones. */
export class Library extends Context.Service<Library, Effect.Success<typeof makeLibrary>>()("bunsho/Library") {
  static readonly layer = Layer.effect(Library, makeLibrary);
}
