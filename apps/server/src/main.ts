import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Logger from "effect/Logger";
import { HttpServer } from "effect/http";
import { BunFileSystem, BunHttpServer, BunRuntime } from "@effect/platform-bun";
import { announce, McpMain } from "./Mcp.ts";
import { RpcRoute, VERSION } from "./Rpc.ts";
import { defaultDataDir } from "./Shelf.ts";

const dataDir = process.env.BUNSHO_DATA_DIR ?? defaultDataDir();

// Any web page in a browser can reach a localhost port; only the app (from our stdout) and `bunsho mcp`
// (from the server file, readable by this user only) know the rpc path.
const token = crypto.randomUUID();

// The app reads the port and token from stdout; `bunsho mcp` from the server file in the data folder.
const AnnouncePort = Layer.effectDiscard(
  Effect.gen(function* () {
    const { address } = yield* HttpServer.HttpServer;
    if (address._tag === "UnixPathAddress") return;
    console.log(`LISTENING ${address.port} ${token}`);
    yield* announce(dataDir, { port: address.port, token });
  }),
).pipe(Layer.provide(BunFileSystem.layer));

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

// The app holds our stdin open; when it quits or dies, stdin ends and we shut down, closing the open book.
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

if (process.argv[2] === "mcp") {
  // stdout carries the MCP protocol: logs go to stderr only.
  const McpLogging = Logger.layer([Logger.withConsoleError(Logger.formatSimple)]);
  BunRuntime.runMain(Layer.launch(McpMain(dataDir, VERSION).pipe(Layer.provide(BunFileSystem.layer), Layer.provide(McpLogging))));
} else {
  BunRuntime.runMain(Layer.launch(Main).pipe(Effect.raceFirst(ParentGone)));
}
