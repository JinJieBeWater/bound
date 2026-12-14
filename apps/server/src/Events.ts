import * as Context from "effect/Context";
import * as Deferred from "effect/Deferred";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as PubSub from "effect/PubSub";
import * as Stream from "effect/Stream";

/** What changed in the open book. */
export type BookEvent =
  /** The server wrote this file (a save, a structure edit, an accepted draft change, a restore). */
  | { readonly _tag: "Written"; readonly path: string }
  /** A file changed outside the app; its text was committed as 外部改动. */
  | { readonly _tag: "DocumentChanged"; readonly path: string }
  /** book.json changed outside the app. */
  | { readonly _tag: "PlanChanged" }
  /** A `draft/*` branch appeared, moved or went away. */
  | { readonly _tag: "DraftsChanged" }
  | { readonly _tag: "Committed"; readonly sha: string; readonly author: string; readonly paths: ReadonlyArray<string> };

const sameJson = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

const make = Effect.gen(function* () {
  const pubsub = yield* PubSub.unbounded<BookEvent>();
  const closed = yield* Deferred.make<void>();
  // Closing the book ends every watch stream on it; clients subscribe again on the next book.
  yield* Effect.addFinalizer(() => Deferred.succeed(closed, undefined));

  return {
    publish: Effect.fn("Events.publish")(function* (event: BookEvent) {
      yield* PubSub.publish(pubsub, event);
    }),
    /** Events from now on, for one listener. */
    subscribe: PubSub.subscribe(pubsub),
    /** Completes when the book closes: streams on the book end with it. */
    closed: Deferred.await(closed),
    /**
     * `compute` now, and again after each event `relevant` picks; equal consecutive values are dropped.
     * The subscription starts before the first value, so no change slips between them. Ends when the book closes.
     */
    watch: <A, E, R>(compute: Effect.Effect<A, E, R>, relevant: (event: BookEvent) => boolean) =>
      Stream.unwrap(
        Effect.gen(function* () {
          const subscription = yield* PubSub.subscribe(pubsub);
          const first = yield* compute;
          return Stream.concat(
            Stream.succeed(first),
            Stream.fromSubscription(subscription).pipe(
              Stream.filter(relevant),
              Stream.mapEffect(() => compute),
            ),
          ).pipe(Stream.changesWith<A>(sameJson));
        }),
      ).pipe(Stream.interruptWhen(Deferred.await(closed))),
  };
});

/** Changes in the open book, for the watch streams clients read state from. */
export class Events extends Context.Service<Events, Effect.Success<typeof make>>()("bunsho/Events") {
  static readonly layer = Layer.effect(Events, make);
}
