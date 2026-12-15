import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Logger from "effect/Logger";
import { HttpServer } from "effect/http";
import { BunFileSystem, BunHttpServer, BunRuntime } from "@effect/platform-bun";
import { announce, McpMain } from "./Mcp.ts";
import { RpcRoute, VERSION } from "./Rpc.ts";
import { DataDir } from "./Shelf.ts";

// Any web page in a browser can reach a localhost port; only the app (from our stdout) and `bunsho mcp`
// (from the server file, readable by this user only) know the rpc path.
const token = crypto.randomUUID();

// The app reads the port and token from stdout; `bunsho mcp` from the server file in the data folder.
const AnnouncePort = (dataDir: string) =>
  Layer.effectDiscard(
    Effect.gen(function* () {
      const { address } = yield* HttpServer.HttpServer;
      if (address._tag === "UnixPathAddress") return;
      console.log(`LISTENING ${address.port} ${token}`);
      yield* announce(dataDir, { port: address.port, token });
    }),
  );

// stdout carries only the LISTENING line; logs go to stderr (the app shows them) and to a file for later.
const Logging = (dataDir: string) =>
  Layer.unwrap(
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      yield* fs.makeDirectory(dataDir, { recursive: true });
      return Logger.layer([
        Logger.withConsoleError(Logger.formatSimple),
        Logger.toFile(Logger.formatLogFmt, `${dataDir}/server.log`, { flag: "a" }),
      ]);
    }),
  );

// The app holds our stdin open; when it quits or dies, stdin ends and we shut down, closing the open book.
const ParentGone = Effect.callback<void>((resume) => {
  const done = () => resume(Effect.void);
  process.stdin.on("end", done);
  process.stdin.on("close", done);
  process.stdin.resume();
});

const Server = Layer.unwrap(
  Effect.map(DataDir, (dataDir) =>
    RpcRoute({ dataDir, token }).pipe(
      Layer.merge(AnnouncePort(dataDir)),
      Layer.provide(BunHttpServer.layer({ port: 0, hostname: "127.0.0.1" })),
      Layer.provide(Logging(dataDir)),
    ),
  ),
).pipe(Layer.provide(BunFileSystem.layer));

// `bunsho mcp`: stdout carries the MCP protocol, so logs go to stderr only.
const Mcp = Layer.unwrap(Effect.map(DataDir, (dataDir) => McpMain(dataDir, VERSION))).pipe(
  Layer.provide(BunFileSystem.layer),
  Layer.provide(Logger.layer([Logger.withConsoleError(Logger.formatSimple)])),
);

if (process.argv[2] === "mcp") BunRuntime.runMain(Layer.launch(Mcp));
else BunRuntime.runMain(Layer.launch(Server).pipe(Effect.raceFirst(ParentGone)));
