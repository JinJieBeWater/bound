import * as Deferred from "effect/Deferred";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Stream from "effect/Stream";
import { BunServices } from "@effect/platform-bun";
import { type BookServices, Library } from "./Library.ts";
import { ServicesLayer } from "./Rpc.ts";

/** A fresh temp folder, removed when the scope closes. */
export const tempDir = Effect.flatMap(Effect.service(FileSystem.FileSystem), (fs) => fs.makeTempDirectoryScoped({ prefix: "bunsho-test-" }));

/** The server's own services, over a fresh temp data folder; tests make their books in temp folders. */
export const AppTestLayer = Effect.map(tempDir, ServicesLayer).pipe(Layer.unwrap, Layer.provideMerge(BunServices.layer));

/** A new book 夜行 in a temp folder, open, with every service on it (`Book` holds its file). */
export const BookTestLayer = Layer.effectContext(
  Effect.gen(function* () {
    const library = yield* Library;
    const root = yield* tempDir;
    yield* library.create({ path: `${root}/夜行.bunsho`, title: "夜行" });
    // Close the book before its temp folder goes.
    yield* Effect.addFinalizer(() => Effect.ignore(library.close()));
    return yield* library.use(Effect.context<BookServices>());
  }),
).pipe(Layer.provideMerge(AppTestLayer));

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
