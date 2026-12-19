import * as Deferred from "effect/Deferred";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Queue from "effect/Queue";
import * as SqlClient from "effect/sql/SqlClient";
import * as Stream from "effect/Stream";
import { BunServices } from "@effect/platform-bun";
import { type BookServices, Library } from "./Library.ts";
import { Manuscript, Writer } from "./Manuscript.ts";
import { Plan } from "./Plan.ts";
import { ServicesLayer } from "./Rpc.ts";

/** A fresh temp folder, removed when the scope closes. */
export const tempDir = Effect.flatMap(Effect.service(FileSystem.FileSystem), (fs) =>
  fs.makeTempDirectoryScoped({ prefix: "bound-test-" }),
);

/** The server's own services, over a fresh temp data folder; tests make their books in temp folders. */
export const AppTestLayer = Effect.map(tempDir, ServicesLayer).pipe(
  Layer.unwrap,
  Layer.provideMerge(BunServices.layer),
);

/** A new book 夜行 in a temp folder with one empty volume, open, with every service on it (`Book` holds its file). */
export const BookTestLayer = Layer.effectContext(
  Effect.gen(function* () {
    const library = yield* Library;
    const root = yield* tempDir;
    yield* library.create({ path: `${root}/夜行.bound`, title: "夜行" });
    // Tests build their own chapters: start from the new book's volume, without the chapter it comes with.
    yield* library.use(Effect.flatMap(SqlClient.SqlClient, (sql) => sql`DELETE FROM chapters`));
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

/** A chapter at the end of the first volume (卷一, made when the book has none); returns its id. */
export const addChapter = (title = "") =>
  Effect.gen(function* () {
    const plan = yield* Plan;
    const volume =
      (yield* plan.get()).volumes[0]?.id ?? (yield* plan.createVolume({ title: "卷一" }));
    const id = yield* plan.createChapter({ volume });
    if (title !== "")
      yield* (yield* Manuscript).applyChange({
        doc: id,
        part: "title",
        base: "",
        text: title,
        author: Writer,
      });
    return id;
  });
