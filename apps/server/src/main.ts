import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import { HttpServer } from "effect/http";
import { BunHttpServer, BunRuntime } from "@effect/platform-bun";
import { RpcRoute } from "./Rpc.ts";
import { defaultSettingsPath } from "./Settings.ts";

// Any web page in a browser can reach a localhost port; only the app, which reads this token
// from our stdout, knows the rpc path.
const token = crypto.randomUUID();

const AnnouncePort = Layer.effectDiscard(
  Effect.gen(function* () {
    const { address } = yield* HttpServer.HttpServer;
    if (address._tag !== "UnixPathAddress") console.log(`LISTENING ${address.port} ${token}`);
  }),
);

// The app holds our stdin open; when it quits or dies, stdin ends and we shut down, committing pending words.
const stdinClosed = new Promise<void>((resolve) => {
  process.stdin.on("end", resolve);
  process.stdin.on("close", resolve);
  process.stdin.resume();
});
const ParentGone = Effect.promise(() => stdinClosed);

const Main = RpcRoute({ settingsPath: process.env.BUNSHO_SETTINGS ?? defaultSettingsPath(), token }).pipe(
  Layer.merge(AnnouncePort),
  Layer.provide(BunHttpServer.layer({ port: 0, hostname: "127.0.0.1" })),
);

BunRuntime.runMain(Layer.launch(Main).pipe(Effect.raceFirst(ParentGone)));
