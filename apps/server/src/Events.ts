import type { TextPart } from "@bound/contracts";
import * as Context from "effect/Context";
import * as Deferred from "effect/Deferred";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as PubSub from "effect/PubSub";
import * as Stream from "effect/Stream";

import type { DocKind } from "./Manuscript.ts";

/** What changed in the open book. */
export type BookEvent =
  /** A text was written (a save, an accepted draft change, a restore). */
  | {
      readonly _tag: "Written";
      readonly doc: string;
      readonly part: TextPart;
      readonly kind: DocKind;
    }
  /** Volumes or chapters were added, moved, deleted or restored, or a chapter became an extra or stopped being one. */
  | { readonly _tag: "StructureChanged" }
  /** A lore entry was added, deleted, restored, or its category or aliases changed. */
  | { readonly _tag: "LoreChanged" }
  /** A draft was submitted, or a change in one accepted or rejected. */
  | { readonly _tag: "DraftsChanged" }
  /** A document's versions changed (every save changes its newest). */
  | { readonly _tag: "Versioned"; readonly doc: string };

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
export class Events extends Context.Service<Events, Effect.Success<typeof make>>()("bound/Events") {
  static readonly layer = Layer.effect(Events, make);
}
