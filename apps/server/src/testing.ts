import * as Deferred from "effect/Deferred";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Queue from "effect/Queue";
import * as Stream from "effect/Stream";
import { BunServices } from "@effect/platform-bun";
import * as SqlClient from "effect/sql/SqlClient";
import { type BookServices, Library } from "./Library.ts";
import { Manuscript, Writer } from "./Manuscript.ts";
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

/** Reads a watch stream in the background; returns the next value it sent, waiting for it when none is waiting. */
export const following = <A, E, R>(stream: Stream.Stream<A, E, R>) =>
  Effect.gen(function* () {
    const queue = yield* Queue.unbounded<A>();
    yield* stream.pipe(
      Stream.runForEach((value) => Queue.offer(queue, value)),
      Effect.forkScoped,
    );
    return Queue.take(queue);
  });

/** A chapter in a volume, both new; returns the chapter's id. */
export const addChapter = (title = "") =>
  Effect.gen(function* () {
    const sql = yield* SqlClient.SqlClient;
    const volume = crypto.randomUUID();
    const id = crypto.randomUUID();
    yield* sql`INSERT INTO volumes ${sql.insert({ id: volume, position: 0 })}`;
    yield* sql`INSERT INTO chapters ${sql.insert({ id, volume, position: 0 })}`;
    if (title !== "") yield* (yield* Manuscript).applyChange({ doc: id, part: "title", base: "", text: title, author: Writer });
    return id;
  });
