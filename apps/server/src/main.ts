import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import { HttpServer } from "effect/http";
import { BunHttpServer, BunRuntime } from "@effect/platform-bun";
import { RpcRoute } from "./Rpc.ts";
import { defaultSettingsPath } from "./Settings.ts";

// The desktop app reads the port from this line.
const AnnouncePort = Layer.effectDiscard(
  Effect.gen(function* () {
    const { address } = yield* HttpServer.HttpServer;
    if (address._tag !== "UnixPathAddress") console.log(`LISTENING ${address.port}`);
  }),
);

// The app holds our stdin open; when it quits or dies, stdin ends and we shut down, committing pending words.
const stdinClosed = new Promise<void>((resolve) => {
  process.stdin.on("end", resolve);
  process.stdin.on("close", resolve);
  process.stdin.resume();
});
const ParentGone = Effect.promise(() => stdinClosed);

const Main = RpcRoute(process.env.BUNSHO_SETTINGS ?? defaultSettingsPath()).pipe(
  Layer.merge(AnnouncePort),
  Layer.provide(BunHttpServer.layer({ port: 0, hostname: "127.0.0.1" })),
);

BunRuntime.runMain(Layer.launch(Main).pipe(Effect.raceFirst(ParentGone)));
