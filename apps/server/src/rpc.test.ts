import { describe, expect, it } from "@effect/vitest";
import { BunshoRpcs } from "@bunsho/contracts";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Fiber from "effect/Fiber";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Stream from "effect/Stream";
import { HttpServer } from "effect/http";
import { RpcClient, RpcSerialization } from "effect/rpc";
import * as Socket from "effect/socket/Socket";
import { BunHttpServer, BunServices } from "@effect/platform-bun";
import { RpcRoute } from "./Rpc.ts";

/** A server on a free localhost port in this process, and a client connected to it over a real websocket. */
const connect = Effect.gen(function* () {
  const fs = yield* FileSystem.FileSystem;
  const home = yield* fs.makeTempDirectoryScoped({ prefix: "bunsho-home-" });
  const server = yield* Layer.build(
    RpcRoute({ settingsPath: `${home}/settings.json`, token: "test-token" }).pipe(Layer.provideMerge(BunHttpServer.layer({ port: 0, hostname: "127.0.0.1" }))),
  );
  const { address } = Context.get(server, HttpServer.HttpServer);
  if (address._tag === "UnixPathAddress") throw new Error("expected a tcp address");
  const protocol = yield* Layer.build(
    RpcClient.layerProtocolSocket().pipe(
      Layer.provide(Socket.layerWebSocket(`ws://127.0.0.1:${address.port}/rpc/test-token`)),
      Layer.provide(Socket.layerWebSocketConstructorGlobal),
      Layer.provide(RpcSerialization.layerJson),
    ),
  );
  const client = yield* RpcClient.make(BunshoRpcs).pipe(Effect.provide(protocol));
  return { client, root: yield* fs.makeTempDirectoryScoped({ prefix: "bunsho-book-" }) };
});

describe("rpc", () => {
  it.live("writes a book over the websocket: structure, text, commits, history and events", () =>
    Effect.gen(function* () {
      const { client, root } = yield* connect;
      const dir = `${root}/夜行`;
      expect(yield* Effect.flip(client.GetPlan())).toMatchObject({ _tag: "NoBookOpen" });

      yield* client.CreateBook({ dir, title: "夜行" });
      const events = yield* client.Events().pipe(Stream.take(1), Stream.runCollect, Effect.forkScoped);
      yield* client.CreateVolume({ title: "卷一" });
      expect(Array.from(yield* Fiber.join(events))[0]).toMatchObject({ _tag: "Committed", paths: ["volumes/卷一.md", "book.json"] });

      const name = yield* client.CreateChapter({ volume: "卷一", title: "夜雨入城" });
      const path = `chapters/${name}.md`;
      const saved = yield* client.ApplyChange({ path, part: "body", base: "", text: "雨下得很急。\n" });
      expect(saved).toEqual({ _tag: "Saved", text: "雨下得很急。\n" });
      yield* client.CommitPending();

      const versions = yield* client.Versions({ path });
      expect(versions.map((v) => v.subject)).toEqual(["写作：夜雨入城", "新建章：夜雨入城"]);
      expect((yield* client.GetPlan()).words).toBe(5);
      expect((yield* client.Search({ query: "很急" }))[0]).toMatchObject({ path, part: "body" });
      expect(yield* client.RecentBooks()).toEqual([dir]);

      const invalid = yield* Effect.flip(client.ApplyChange({ path: "../x.md", part: "whole", base: "", text: "x" }));
      expect(invalid._tag).toBe("InvalidPath");
    }).pipe(Effect.scoped, Effect.provide(BunServices.layer)),
  );
});
