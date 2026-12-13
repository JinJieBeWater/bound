import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import { BunServices } from "@effect/platform-bun";
import { CurrentBook, Library } from "./Book.ts";
import { Events } from "./Events.ts";
import { Git } from "./Git.ts";
import { Manuscript } from "./Manuscript.ts";
import { Drafts } from "./Drafts.ts";
import { History } from "./History.ts";
import { Plan } from "./Plan.ts";
import { Search } from "./Search.ts";
import { Settings } from "./Settings.ts";
import { Watcher } from "./Watcher.ts";

/** Services over a fresh temp home; every test makes its own books in temp folders. */
export const ServerTestLayer = Effect.gen(function* () {
  const fs = yield* FileSystem.FileSystem;
  const home = yield* fs.makeTempDirectoryScoped({ prefix: "bunsho-home-" });
  return Layer.mergeAll(Library.layer, Plan.layer, History.layer, Drafts.layer, Search.layer).pipe(
    Layer.provideMerge(Watcher.layer),
    Layer.provideMerge(Manuscript.layer),
    Layer.provideMerge(Events.layer),
    Layer.provideMerge(CurrentBook.layer),
    Layer.provideMerge(Settings.layer(`${home}/settings.json`)),
    Layer.provideMerge(Git.layer),
  );
}).pipe(Layer.unwrap, Layer.provideMerge(BunServices.layer));

/** A new, open book in a temp folder. */
export const tempBook = (title = "夜行") =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;
    const root = yield* fs.makeTempDirectoryScoped({ prefix: "bunsho-book-" });
    return yield* (yield* Library).create({ dir: `${root}/${title}`, title });
  });

export const writeFile = (dir: string, path: string, content: string) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;
    const full = `${dir}/${path}`;
    yield* fs.makeDirectory(full.slice(0, full.lastIndexOf("/")), { recursive: true });
    yield* fs.writeFileString(full, content);
  });

export const readFile = (dir: string, path: string) =>
  Effect.flatMap(Effect.service(FileSystem.FileSystem), (fs) => fs.readFileString(`${dir}/${path}`));
