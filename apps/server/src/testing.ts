import * as Deferred from "effect/Deferred";
import * as PubSub from "effect/PubSub";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Stream from "effect/Stream";
import { BunServices } from "@effect/platform-bun";
import * as BookLayout from "./BookLayout.ts";
import type { BookEvent } from "./Events.ts";
import { type BookServices, Library } from "./Library.ts";
import { Manuscript, Writer } from "./Manuscript.ts";
import { Plan } from "./Plan.ts";
import { ServicesLayer } from "./Rpc.ts";

/** The server's own services, over a fresh temp data folder; tests make their books in temp folders. */
export const AppTestLayer = Effect.gen(function* () {
  const fs = yield* FileSystem.FileSystem;
  return ServicesLayer(yield* fs.makeTempDirectoryScoped({ prefix: "bunsho-data-" }));
}).pipe(Layer.unwrap, Layer.provideMerge(BunServices.layer));

/** A new book 夜行 in a temp folder, open, with every service on it (`Book` holds its folder). */
export const BookTestLayer = Layer.effectContext(
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;
    const library = yield* Library;
    const root = yield* fs.makeTempDirectoryScoped({ prefix: "bunsho-book-" });
    yield* library.create({ dir: `${root}/夜行`, title: "夜行" });
    // Close the book (committing pending words) before its temp folder goes.
    yield* Effect.addFinalizer(() => Effect.ignore(library.close()));
    return yield* library.use(Effect.context<BookServices>());
  }),
).pipe(Layer.provideMerge(AppTestLayer));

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

/**
 * A chapter under a fixed id (new chapters get random ones), titled and committed, at the end of the first
 * volume (卷一, made when the book has none). Returns its path.
 */
export const addChapter = (id: string, title: string) =>
  Effect.gen(function* () {
    const plan = yield* Plan;
    const manuscript = yield* Manuscript;
    const path = BookLayout.chapterPath(id);
    yield* manuscript.applyChange({ path, part: "title", base: "", text: title, source: Writer });
    const first = (yield* plan.get()).volumes[0];
    const volume = first?.id ?? (yield* plan.createVolume({ title: "卷一" }));
    yield* plan.moveChapter({ id, volume, index: first?.chapters.length ?? 0 });
    yield* manuscript.commitPending();
    return path;
  });

/** Reads `sub` until an event with `tag` that `match` accepts arrives, and returns it. */
export const takeUntil = <T extends BookEvent["_tag"]>(sub: PubSub.Subscription<BookEvent>, tag: T, match: (e: Extract<BookEvent, { _tag: T }>) => boolean = () => true) =>
  Effect.gen(function* () {
    while (true) {
      const event = yield* PubSub.take(sub);
      if (event._tag === tag && match(event as Extract<BookEvent, { _tag: T }>)) return event as Extract<BookEvent, { _tag: T }>;
    }
  });
