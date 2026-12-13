import type { BookEvent } from "@bunsho/contracts";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as PubSub from "effect/PubSub";
import * as Stream from "effect/Stream";

const make = Effect.gen(function* () {
  const pubsub = yield* PubSub.unbounded<BookEvent>();
  return {
    publish: (event: BookEvent) => PubSub.publish(pubsub, event),
    /** Events from now on, for one listener (a test, an rpc stream). */
    subscribe: PubSub.subscribe(pubsub),
    stream: Stream.fromPubSub(pubsub),
  };
});

/** Changes in the open book that clients should hear about. */
export class Events extends Context.Service<Events, Effect.Success<typeof make>>()("bunsho/Events") {
  static readonly layer = Layer.effect(Events, make);
}
