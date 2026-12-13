import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Logger from "effect/Logger";
import { HttpServer } from "effect/http";
import { BunFileSystem, BunHttpServer, BunRuntime } from "@effect/platform-bun";
import { RpcRoute } from "./Rpc.ts";
import { defaultDataDir } from "./Settings.ts";

const dataDir = process.env.BUNSHO_DATA_DIR ?? defaultDataDir();

// Any web page in a browser can reach a localhost port; only the app, which reads this token
// from our stdout, knows the rpc path.
const token = crypto.randomUUID();

const AnnouncePort = Layer.effectDiscard(
  Effect.gen(function* () {
    const { address } = yield* HttpServer.HttpServer;
    if (address._tag !== "UnixPathAddress") console.log(`LISTENING ${address.port} ${token}`);
  }),
);

// stdout carries only the LISTENING line; logs go to stderr (the app shows them) and to a file for later.
const Logging = Layer.unwrap(
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;
    yield* fs.makeDirectory(dataDir, { recursive: true });
    return Logger.layer([
      Logger.withConsoleError(Logger.formatSimple),
      Logger.toFile(Logger.formatLogFmt, `${dataDir}/server.log`, { flag: "a" }),
    ]);
  }),
).pipe(Layer.provide(BunFileSystem.layer));

// The app holds our stdin open; when it quits or dies, stdin ends and we shut down, committing pending words.
const stdinClosed = new Promise<void>((resolve) => {
  process.stdin.on("end", resolve);
  process.stdin.on("close", resolve);
  process.stdin.resume();
});
const ParentGone = Effect.promise(() => stdinClosed);

const Main = RpcRoute({ dataDir, token }).pipe(
  Layer.merge(AnnouncePort),
  Layer.provide(BunHttpServer.layer({ port: 0, hostname: "127.0.0.1" })),
  Layer.provide(Logging),
);

BunRuntime.runMain(Layer.launch(Main).pipe(Effect.raceFirst(ParentGone)));
