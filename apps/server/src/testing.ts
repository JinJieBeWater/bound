import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import { BunServices } from "@effect/platform-bun";
import { Library } from "./Book.ts";
import { ServicesLayer } from "./Rpc.ts";

/** Every service, over a fresh temp home; every test makes its own books in temp folders. */
export const ServerTestLayer = Effect.gen(function* () {
  const fs = yield* FileSystem.FileSystem;
  const home = yield* fs.makeTempDirectoryScoped({ prefix: "bunsho-home-" });
  return ServicesLayer(`${home}/settings.json`);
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
