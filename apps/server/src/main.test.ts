import { describe, expect, it, onTestFinished } from "@effect/vitest";
import * as fs from "node:fs/promises";
import * as os from "node:os";
import * as path from "node:path";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import { RpcClient, RpcSerialization } from "effect/rpc";
import * as Socket from "effect/socket/Socket";
import { BoundRpcs } from "@bound/contracts";

const entry = new URL("./main.ts", import.meta.url).pathname;

async function readAnnouncement(
  stdout: ReadableStream<Uint8Array>,
): Promise<{ port: number; token: string }> {
  const decoder = new TextDecoder();
  let buffered = "";
  for await (const chunk of stdout) {
    buffered += decoder.decode(chunk, { stream: true });
    const match = /^LISTENING (\d+) (\S+)$/m.exec(buffered);
    if (match) return { port: Number(match[1]), token: match[2]! };
  }
  throw new Error(`server ended before announcing a port: ${buffered}`);
}

/** Whether a websocket to `url` opens; a web page in the browser could try any localhost port. */
const opens = (url: string) =>
  new Promise<boolean>((resolve) => {
    const ws = new WebSocket(url, { headers: { Origin: "https://example.com" } } as never);
    ws.onopen = () => {
      ws.close();
      resolve(true);
    };
    ws.onerror = () => resolve(false);
  });

describe("server process", () => {
  it("serves rpc over a localhost websocket only at its secret path, tells `bound mcp` where, and exits when stdin closes", async () => {
    const home = await fs.mkdtemp(path.join(os.tmpdir(), "bound-home-"));
    onTestFinished(() => fs.rm(home, { recursive: true, force: true }));
    const child = Bun.spawn(["bun", entry], {
      stdin: "pipe",
      stdout: "pipe",
      stderr: "inherit",
      env: { ...process.env, BOUND_DATA_DIR: home },
    });
    onTestFinished(() => child.kill());
    const { port, token } = await readAnnouncement(child.stdout);
    expect(await opens(`ws://127.0.0.1:${port}/rpc`)).toBe(false);
    expect(JSON.parse(await fs.readFile(path.join(home, "server.json"), "utf8"))).toEqual({
      port,
      token,
      pid: child.pid,
    });

    const info = await Effect.runPromise(
      Effect.gen(function* () {
        const client = yield* RpcClient.make(BoundRpcs);
        return yield* client.ServerInfo();
      }).pipe(
        Effect.scoped,
        Effect.provide(
          RpcClient.layerProtocolSocket().pipe(
            Layer.provide(Socket.layerWebSocket(`ws://127.0.0.1:${port}/rpc/${token}`)),
            Layer.provide(Socket.layerWebSocketConstructorGlobal),
            Layer.provide(RpcSerialization.layerJson),
          ),
        ),
      ),
    );
    expect(info).toEqual({ version: expect.stringMatching(/^\d+\.\d+\.\d+$/), dataDir: home });

    child.stdin.end();
    expect(await child.exited).toBe(0);
    expect(await fs.readdir(home)).toContain("server.log");
    expect(await fs.readdir(home)).not.toContain("server.json");
  });
});
