import { describe, expect, it } from "@effect/vitest";
import { BoundRpcs } from "@bound/contracts";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Stream from "effect/Stream";
import { HttpServer } from "effect/http";
import { RpcClient, RpcSerialization } from "effect/rpc";
import * as Socket from "effect/socket/Socket";
import { BunHttpServer, BunServices } from "@effect/platform-bun";
import { RpcRoute } from "./Rpc.ts";

/** A server on a free localhost port in this process, and a client connected to it over a real websocket. */
const connect = Effect.gen(function* () {
  const fs = yield* FileSystem.FileSystem;
  const home = yield* fs.makeTempDirectoryScoped({ prefix: "bound-home-" });
  // Made before the server, so it is removed after the server closed the book in it.
  const root = yield* fs.makeTempDirectoryScoped({ prefix: "bound-book-" });
  const server = yield* Layer.build(
    RpcRoute({ dataDir: home, token: "test-token" }).pipe(
      Layer.provideMerge(BunHttpServer.layer({ port: 0, hostname: "127.0.0.1" })),
    ),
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
  const client = yield* RpcClient.make(BoundRpcs).pipe(Effect.provide(protocol));
  return { client, root };
});

describe("rpc", () => {
  it.live("creates, lists, closes and reopens a book over the websocket", () =>
    Effect.gen(function* () {
      const { client, root } = yield* connect;
      const path = `${root}/夜行.bound`;

      const created = yield* client.CreateBook({ path, title: "夜行" });
      expect(created).toMatchObject({ path, title: "夜行" });
      expect((yield* Effect.flip(client.CreateBook({ path, title: "夜行" })))._tag).toBe(
        "BookExists",
      );
      yield* client.CloseBook();
      expect(yield* client.OpenBook({ path })).toEqual(created);
      expect((yield* client.RecentBooks()).map((b) => b.path)).toEqual([path]);

      const notABook = yield* Effect.flip(client.OpenBook({ path: `${root}/没有.bound` }));
      expect(notABook).toMatchObject({ _tag: "NotABook", path: `${root}/没有.bound` });

      const synopsis = { doc: "synopsis", part: "text" } as const;
      expect(yield* client.ApplyChange({ ...synopsis, base: "", text: "总纲。" })).toEqual({
        _tag: "Saved",
        text: "总纲。",
      });
      expect(
        yield* Effect.map(Stream.runHead(client.WatchDocument(synopsis)), Option.getOrThrow),
      ).toBe("总纲。");
      expect(
        yield* Effect.flip(client.ApplyChange({ doc: "没有", part: "text", base: "", text: "x" })),
      ).toMatchObject({ _tag: "NoSuchDocument" });

      const volume = yield* client.CreateVolume({ title: "卷一" });
      const chapter = yield* client.CreateChapter({ volume });
      yield* client.ApplyChange({ doc: chapter, part: "text", base: "", text: "雨。" });
      expect(
        yield* Effect.map(Stream.runHead(client.WatchPlan()), Option.getOrThrow),
      ).toMatchObject({ _tag: "Full", plan: { words: 1 } });
      yield* client.DeleteChapter({ id: chapter });
      expect((yield* client.ListTrash()).chapters.map((c) => c.id)).toEqual([chapter]);
      expect(yield* Effect.flip(client.DeleteVolume({ id: "没有" }))).toMatchObject({
        _tag: "NotInPlan",
      });

      yield* client.ForgetBook({ path });
      expect(yield* client.RecentBooks()).toEqual([]);
    }).pipe(Effect.scoped, Effect.provide(BunServices.layer)),
  );
});
