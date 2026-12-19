import { describe, expect, it } from "@effect/vitest";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Fiber from "effect/Fiber";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as TestClock from "effect/testing/TestClock";
import { McpTest } from "effect/ai";
import { HttpServer } from "effect/http";
import { RpcClient, RpcSerialization } from "effect/rpc";
import * as Socket from "effect/socket/Socket";
import { BunHttpServer, BunServices } from "@effect/platform-bun";
import { BoundRpcs } from "@bound/contracts";
import { announce, PROTOCOLS, Registrations } from "./Mcp.ts";
import { RpcRoute } from "./Rpc.ts";

/** A server in this process that announced itself in a temp data folder, a client of it, and an MCP client of `bound mcp`'s tools. */
const setup = Effect.gen(function* () {
  const fs = yield* FileSystem.FileSystem;
  const dataDir = yield* fs.makeTempDirectoryScoped({ prefix: "bound-home-" });
  const root = yield* fs.makeTempDirectoryScoped({ prefix: "bound-book-" });
  const server = yield* Layer.build(
    RpcRoute({ dataDir, token: "t" }).pipe(
      Layer.provideMerge(BunHttpServer.layer({ port: 0, hostname: "127.0.0.1" })),
    ),
  );
  const { address } = Context.get(server, HttpServer.HttpServer);
  if (address._tag === "UnixPathAddress") throw new Error("expected a tcp address");
  yield* announce(dataDir, { port: address.port, token: "t" });
  const protocol = yield* Layer.build(
    RpcClient.layerProtocolSocket().pipe(
      Layer.provide(Socket.layerWebSocket(`ws://127.0.0.1:${address.port}/rpc/t`)),
      Layer.provide(Socket.layerWebSocketConstructorGlobal),
      Layer.provide(RpcSerialization.layerJson),
    ),
  );
  const client = yield* RpcClient.make(BoundRpcs).pipe(Effect.provide(protocol));
  const mcp = yield* McpTest.makeClient(Registrations(dataDir), { protocols: PROTOCOLS });
  const call = (name: string, args: Record<string, unknown> = {}) =>
    Effect.map(mcp.callTool({ name, arguments: args }), (result) => {
      const text = result.content.map((c) => (c.type === "text" ? c.text : "")).join("");
      // A string success comes as itself; any other result as its value in JSON.
      const value = (() => {
        try {
          return JSON.parse(text) as unknown;
        } catch {
          return text;
        }
      })();
      return { error: result.isError === true, text: value };
    });
  return { client, call, root, dataDir };
});

describe("bound mcp", () => {
  it.live(
    "every tool works on the open book, and none writes the book; the draft reaches the writer",
    () =>
      Effect.gen(function* () {
        const { client, call, root } = yield* setup;
        yield* client.CreateBook({ path: `${root}/夜行.bound`, title: "夜行" });
        const volume = yield* client.CreateVolume({ title: "卷一" });
        const chapter = yield* client.CreateChapter({ volume });
        yield* client.ApplyChange({ doc: chapter, part: "text", base: "", text: "雨下得很急。\n" });
        yield* client.ApplyChange({
          doc: "agent-notes",
          part: "text",
          base: "",
          text: "不要用感叹号。",
        });
        const book = Effect.gen(function* () {
          const toc = yield* client.AgentToc();
          const docs = [
            "synopsis",
            ...toc.volumes.flatMap((v) => [v.id, ...v.chapters.map((c) => c.id)]),
            ...toc.lore.map((l) => l.id),
          ];
          return {
            toc,
            texts: yield* client.ReadDocuments({ docs }),
            trash: yield* client.ListTrash(),
          };
        });
        const before = yield* book;

        const toc = yield* call("toc");
        expect(toc.error).toBe(false);
        expect(toc.text).toMatchObject({ notes: "不要用感叹号。" });
        expect((yield* call("read", { docs: [chapter] })).text).toEqual([
          { doc: chapter, kind: "chapter", title: "", outline: "", text: "雨下得很急。\n" },
        ]);
        expect((yield* call("search", { query: "很急" })).text).toMatchObject([
          { doc: chapter, part: "text" },
        ]);
        const draft = (yield* call("create_draft", { agent: "claude", task: "润色" }))
          .text as string;
        expect(
          yield* call("edit", { draft, doc: chapter, part: "text", old: "很急", new: "很大" }),
        ).toEqual({
          error: false,
          text: expect.stringContaining("Done"),
        });
        const missing = yield* call("edit", {
          draft,
          doc: chapter,
          part: "text",
          old: "下雪",
          new: "x",
        });
        expect(missing).toEqual({
          error: true,
          text: expect.stringContaining("找不到要替换的原文"),
        });
        expect(
          (yield* call("create_chapter", {
            draft,
            after: chapter,
            title: "第二章",
            outline: "",
            text: "天亮了。",
          })).error,
        ).toBe(false);
        expect(
          (yield* call("create_lore", {
            draft,
            name: "陆沉",
            category: "人物",
            aliases: [],
            text: "主角。",
          })).error,
        ).toBe(false);
        expect(yield* book).toEqual(before);

        expect((yield* call("submit_draft", { draft, note: "改了一处，加了一章。" })).error).toBe(
          false,
        );
        expect(
          (yield* call("edit", { draft, doc: chapter, part: "text", old: "很大", new: "x" })).text,
        ).toContain("can no longer change");
        expect(yield* book).toEqual(before);
        expect((yield* client.OpenDraft({ id: draft })).changes.map((c) => c._tag)).toEqual([
          "Edit",
          "NewChapter",
          "NewLore",
        ]);
        expect((yield* call("draft_status", { draft })).text).toMatchObject({
          draft: { submitted: true, closed: false },
        });
      }).pipe(Effect.scoped, Effect.provide(BunServices.layer)),
  );

  it.live("tells the agent when bound is not running or has no book open", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const { call, dataDir } = yield* setup;
      expect(yield* call("toc")).toEqual({
        error: true,
        text: "bound has no book open; ask the writer to open one.",
      });
      const file = `${dataDir}/server.json`;
      yield* fs.writeFileString(
        file,
        JSON.stringify({ ...JSON.parse(yield* fs.readFileString(file)), pid: 2 ** 22 + 1 }),
      );
      expect(yield* call("toc")).toEqual({
        error: true,
        text: "bound is not running; ask the writer to start it.",
      });
      yield* fs.remove(file);
      expect(yield* call("toc")).toEqual({
        error: true,
        text: "bound is not running; ask the writer to start it.",
      });
    }).pipe(Effect.scoped, Effect.provide(BunServices.layer)),
  );

  it.effect("gives up on a server file whose process does not answer", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const dataDir = yield* fs.makeTempDirectoryScoped({ prefix: "bound-home-" });
      // This process is alive but serves nothing on port 9.
      yield* fs.writeFileString(
        `${dataDir}/server.json`,
        JSON.stringify({ port: 9, token: "t", pid: process.pid }),
      );
      const mcp = yield* McpTest.makeClient(Registrations(dataDir), { protocols: PROTOCOLS });
      const result = yield* Effect.forkScoped(mcp.callTool({ name: "toc", arguments: {} }));
      yield* TestClock.adjust("30 seconds");
      const { isError, content } = yield* Fiber.join(result);
      expect({ isError, content }).toEqual({
        isError: true,
        content: [
          {
            type: "text",
            text: JSON.stringify("bound did not answer; ask the writer whether it is running."),
          },
        ],
      });
    }).pipe(Effect.scoped, Effect.provide(BunServices.layer)),
  );
});
