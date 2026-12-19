import { BoundRpcs } from "@bound/contracts";
import { cleanup, signal, type Accessor } from "nsh";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Fiber from "effect/Fiber";
import * as Layer from "effect/Layer";
import * as ManagedRuntime from "effect/ManagedRuntime";
import * as Stream from "effect/Stream";
import { RpcClient } from "effect/rpc";
import { ServerProtocol, type RunningServer } from "./server.ts";

const make = RpcClient.make(BoundRpcs);
type ClientShape = Effect.Success<typeof make>;

/** The rpc client of the server this app started, for the app's whole life. */
class Client extends Context.Service<Client, ClientShape>()("bound/desktop/Client") {}

let runtime: ManagedRuntime.ManagedRuntime<Client, unknown> | undefined;

/** Connects the app to its running server; every `call` and `watch` goes through this connection. */
export function connect(server: Pick<RunningServer, "port" | "token">) {
  runtime = ManagedRuntime.make(
    Layer.effect(Client, make).pipe(Layer.provide(ServerProtocol(server))),
  );
}

const ready = () => {
  if (runtime === undefined) throw new Error("not connected to the server");
  return runtime;
};

/** One request to the server. Its failure rejects with the contract's tagged error. */
export function call<A, E>(request: (client: ClientShape) => Effect.Effect<A, E>): Promise<A> {
  return ready().runPromise(Effect.flatMap(Client, request));
}

/**
 * A watch rpc as a signal: `undefined` until its first value, then each value it sends. The stream stops when the
 * calling scope (component, effect) is cleaned up.
 */
export function watch<A, E>(
  open: (client: ClientShape) => Stream.Stream<A, E>,
): Accessor<A | undefined> {
  const value = signal<A | undefined>(undefined);
  const fiber = ready().runFork(
    Stream.runForEach(Stream.unwrap(Effect.map(Client, open)), (next) =>
      Effect.sync(() => value.set(next)),
    ),
  );
  cleanup(() => void ready().runFork(Fiber.interrupt(fiber)));
  return value;
}
