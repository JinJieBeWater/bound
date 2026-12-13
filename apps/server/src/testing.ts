import * as Deferred from "effect/Deferred";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Stream from "effect/Stream";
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

/**
 * Starts reading `n` values of a watch stream and returns once the first arrived (the stream is
 * subscribed by then); join the fiber for all `n`.
 */
export const watching = <A, E, R>(stream: Stream.Stream<A, E, R>, n: number) =>
  Effect.gen(function* () {
    const started = yield* Deferred.make<void>();
    const fiber = yield* stream.pipe(
      Stream.tap(() => Deferred.succeed(started, undefined)),
      Stream.take(n),
      Stream.runCollect,
      Effect.map((values) => Array.from(values)),
      Effect.forkScoped,
    );
    yield* Deferred.await(started);
    return fiber;
  });
