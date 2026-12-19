import { BoundRpcs } from "@bound/contracts";
import * as Duration from "effect/Duration";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import { RpcClient, RpcSerialization } from "effect/rpc";
import * as Socket from "effect/socket/Socket";
import process from "process";
// The compiled server ships inside the app. `process.spawn` runs only bundled files named
// `asset:/@<package>/<file>`, hence the `@bound` folder.
import bundledServer from "../@bound/bound-server?url";

export interface RunningServer {
  readonly port: number;
  /** The secret part of the rpc path. */
  readonly token: string;
  /** Ends the server; it closes the open book first (last versions, a backup). It also exits by itself when the app dies (stdin closes). */
  readonly stop: () => void;
}

/** Starts the server: the bundled one in the packaged app, `bun <BOUND_SERVER_ENTRY>` in development. */
export function startServer(onLog: (line: string) => void): Promise<RunningServer> {
  const entry = process.env.BOUND_SERVER_ENTRY;
  const child = entry
    ? process.spawn("bun", [entry], { lines: true, stdin: "pipe" })
    : process.spawn(bundledServer, [], { lines: true, stdin: "pipe" });
  return new Promise((resolve, reject) => {
    child.on("stdout", (line) => {
      const listening = /^LISTENING (\d+) (\S+)$/.exec(line);
      if (listening)
        resolve({ port: Number(listening[1]), token: listening[2]!, stop: () => child.kill() });
      else onLog(line);
    });
    child.on("stderr", onLog);
    child.on("exit", (result) => reject(new Error(`server exited: ${JSON.stringify(result)}`)));
  });
}

/**
 * The rpc client layer for a running server. No ping timeout: the server's exit closes the socket at once, and while
 * macOS asks whether bound may use 文稿 the server is blocked until the writer answers, its call still under way.
 */
export const ServerProtocol = (server: Pick<RunningServer, "port" | "token">) =>
  RpcClient.layerProtocolSocket({ pingTimeout: Duration.infinity }).pipe(
    Layer.provide(Socket.layerWebSocket(`ws://127.0.0.1:${server.port}/rpc/${server.token}`)),
    Layer.provide(Socket.layerWebSocketConstructorGlobal),
    Layer.provide(RpcSerialization.layerJson),
  );

export const makeClient = RpcClient.make(BoundRpcs);

/** One request to the server, for the verification client. */
export const serverInfo = (server: RunningServer) =>
  Effect.runPromise(
    Effect.gen(function* () {
      const client = yield* makeClient;
      return yield* client.ServerInfo();
    }).pipe(Effect.scoped, Effect.provide(ServerProtocol(server))),
  );
