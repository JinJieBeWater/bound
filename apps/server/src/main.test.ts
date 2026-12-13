import { describe, expect, it, onTestFinished } from "@effect/vitest";
import * as fs from "node:fs/promises";
import * as os from "node:os";
import * as path from "node:path";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import { RpcClient, RpcSerialization } from "effect/rpc";
import * as Socket from "effect/socket/Socket";
import { BunshoRpcs } from "@bunsho/contracts";

const entry = new URL("./main.ts", import.meta.url).pathname;

async function readPort(stdout: ReadableStream<Uint8Array>): Promise<number> {
  const decoder = new TextDecoder();
  let buffered = "";
  for await (const chunk of stdout) {
    buffered += decoder.decode(chunk, { stream: true });
    const match = /^LISTENING (\d+)$/m.exec(buffered);
    if (match) return Number(match[1]);
  }
  throw new Error(`server ended before announcing a port: ${buffered}`);
}

describe("server process", () => {
  it("serves rpc over a localhost websocket and exits when stdin closes", async () => {
    const home = await fs.mkdtemp(path.join(os.tmpdir(), "bunsho-home-"));
    onTestFinished(() => fs.rm(home, { recursive: true, force: true }));
    const child = Bun.spawn(["bun", entry], {
      stdin: "pipe",
      stdout: "pipe",
      stderr: "inherit",
      env: { ...process.env, BUNSHO_SETTINGS: path.join(home, "settings.json") },
    });
    onTestFinished(() => child.kill());
    const port = await readPort(child.stdout);

    const info = await Effect.runPromise(
      Effect.gen(function* () {
        const client = yield* RpcClient.make(BunshoRpcs);
        return yield* client.ServerInfo();
      }).pipe(
        Effect.scoped,
        Effect.provide(
          RpcClient.layerProtocolSocket().pipe(
            Layer.provide(Socket.layerWebSocket(`ws://127.0.0.1:${port}/rpc`)),
            Layer.provide(Socket.layerWebSocketConstructorGlobal),
            Layer.provide(RpcSerialization.layerJson),
          ),
        ),
      ),
    );
    expect(info.version).toMatch(/^\d+\.\d+\.\d+$/);

    child.stdin.end();
    expect(await child.exited).toBe(0);
  });
});
