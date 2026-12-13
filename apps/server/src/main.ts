import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import { HttpRouter, HttpServer } from "effect/http";
import { RpcSerialization, RpcServer } from "effect/rpc";
import { BunHttpServer, BunRuntime } from "@effect/platform-bun";
import { BunshoRpcs } from "@bunsho/contracts";
import { RpcHandlers } from "./Rpc.ts";

const RpcRoute = RpcServer.layerHttp({ group: BunshoRpcs, path: "/rpc", protocol: "websocket" }).pipe(
  Layer.provide(RpcHandlers),
  Layer.provide(RpcSerialization.layerJson),
);

// The desktop app reads the port from this line.
const AnnouncePort = Layer.effectDiscard(
  Effect.gen(function* () {
    const { address } = yield* HttpServer.HttpServer;
    if (address._tag !== "UnixPathAddress") console.log(`LISTENING ${address.port}`);
  }),
);

// The app holds our stdin open; when it quits or dies, stdin ends and we shut down cleanly.
const stdinClosed = new Promise<void>((resolve) => {
  process.stdin.on("end", resolve);
  process.stdin.on("close", resolve);
  process.stdin.resume();
});
const ParentGone = Effect.promise(() => stdinClosed);

const Main = HttpRouter.serve(RpcRoute, { disableListenLog: true, disableLogger: true }).pipe(
  Layer.merge(AnnouncePort),
  Layer.provide(BunHttpServer.layer({ port: 0, hostname: "127.0.0.1" })),
);

BunRuntime.runMain(Layer.launch(Main).pipe(Effect.raceFirst(ParentGone)));
