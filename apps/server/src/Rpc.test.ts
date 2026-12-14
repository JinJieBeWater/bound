import { describe, expect, it } from "@effect/vitest";
import { BunshoRpcs } from "@bunsho/contracts";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Fiber from "effect/Fiber";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Stream from "effect/Stream";
import { HttpServer } from "effect/http";
import { RpcClient, RpcSerialization } from "effect/rpc";
import * as Socket from "effect/socket/Socket";
import { BunHttpServer, BunServices } from "@effect/platform-bun";
import { RpcRoute } from "./Rpc.ts";
import { watching } from "./testing.ts";

/** A server on a free localhost port in this process, and a client connected to it over a real websocket. */
const connect = Effect.gen(function* () {
  const fs = yield* FileSystem.FileSystem;
  const home = yield* fs.makeTempDirectoryScoped({ prefix: "bunsho-home-" });
  // Made before the server, so it is removed after the server closed the book in it.
  const root = yield* fs.makeTempDirectoryScoped({ prefix: "bunsho-book-" });
  const server = yield* Layer.build(
    RpcRoute({ dataDir: home, token: "test-token" }).pipe(Layer.provideMerge(BunHttpServer.layer({ port: 0, hostname: "127.0.0.1" }))),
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
  return { client, root };
});

describe("rpc", () => {
  it.live("writes a book over the websocket and streams the state that changes", () =>
    Effect.gen(function* () {
      const { client, root } = yield* connect;
      const dir = `${root}/夜行`;
      const first = <A, E>(stream: Stream.Stream<A, E>) => Effect.map(Stream.runHead(stream), Option.getOrThrow);
      expect(yield* Effect.flip(first(client.WatchPlan()))).toMatchObject({ _tag: "NoBookOpen" });

      yield* client.CreateBook({ dir, title: "夜行" });
      // The client reads changing state as streams: the current value, then one after each change.
      const plans = yield* watching(client.WatchPlan(), 3);
      const volume = yield* client.CreateVolume({ title: "卷一" });
      const id = yield* client.CreateChapter({ volume });
      const seen = yield* Fiber.join(plans);
      expect(seen.map((u) => (u._tag === "Full" ? u.plan.volumes.flatMap((v) => v.chapters.map((c) => c.id)) : u._tag))).toEqual([[], [], [id]]);

      const path = `chapters/${id}.md`;
      yield* client.ApplyChange({ path, part: "title", base: "", text: "夜雨入城" });
      const texts = yield* watching(client.WatchDocument({ path, part: "body" }), 2);
      const saved = yield* client.ApplyChange({ path, part: "body", base: "", text: "雨下得很急。\n" });
      expect(saved).toEqual({ _tag: "Saved", text: "雨下得很急。\n" });
      expect(yield* Fiber.join(texts)).toEqual(["", "雨下得很急。\n"]);
      yield* client.CommitPending();

      const versions = yield* first(client.WatchVersions({ path }));
      expect(versions.map((v) => v.subject)).toEqual(["写作：第 1 章 夜雨入城", "新建章：第 1 章"]);
      expect(yield* first(client.WatchPlan())).toMatchObject({ _tag: "Full", plan: { words: 5 } });
      expect(yield* first(client.WatchDrafts())).toEqual([]);
      expect((yield* client.Search({ query: "很急" }))[0]).toMatchObject({ path, part: "body" });
      expect(yield* client.RecentBooks()).toEqual([dir]);

      const invalid = yield* Effect.flip(client.ApplyChange({ path: "../x.md", part: "whole", base: "", text: "x" }));
      expect(invalid._tag).toBe("InvalidPath");
    }).pipe(Effect.scoped, Effect.provide(BunServices.layer)),
  );

  it.live("tells the client what failed: git, the disk, or a broken book.json", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const { client, root } = yield* connect;
      const dir = `${root}/夜行`;
      yield* client.CreateBook({ dir, title: "夜行" });
      yield* client.ApplyChange({ path: "lore/人物.md", part: "whole", base: "", text: "陆沉。\n" });

      // Another git holding HEAD's lock makes our commit fail.
      yield* fs.writeFileString(`${dir}/.git/HEAD.lock`, "");
      expect(yield* Effect.flip(client.CommitPending())).toMatchObject({ _tag: "GitFailed" });
      yield* fs.remove(`${dir}/.git/HEAD.lock`);

      yield* fs.makeDirectory(`${dir}/lore/地图.md`);
      const disk = yield* Effect.flip(client.ApplyChange({ path: "lore/地图.md", part: "whole", base: "", text: "城。\n" }));
      expect(disk).toMatchObject({ _tag: "DiskFailed", path: `${dir}/lore/地图.md` });

      yield* fs.writeFileString(`${dir}/book.json`, "{ broken");
      expect(yield* Effect.flip(client.CreateVolume({ title: "卷一" }))).toMatchObject({ _tag: "InvalidBookJson" });
    }).pipe(Effect.scoped, Effect.provide(BunServices.layer)),
  );

  it.live("opening another book ends the first book's streams, and the next book starts clean", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const { client, root } = yield* connect;
      yield* client.CreateBook({ dir: `${root}/甲`, title: "甲" });
      const plans = yield* watching(client.WatchPlan(), 100);
      yield* client.ApplyChange({ path: "lore/人物.md", part: "whole", base: "", text: "陆沉。\n" });

      const other = `${root}/乙`;
      yield* client.CreateBook({ dir: other, title: "乙" });
      expect(new Set((yield* Fiber.join(plans)).map((u) => (u._tag === "Full" ? u.plan.title : u.chapter.path)))).toEqual(new Set(["甲"]));

      // The same words written from outside into the other book are its own external change, not 甲's save.
      const versions = yield* watching(client.WatchVersions({ path: "lore/人物.md" }), 2);
      yield* fs.writeFileString(`${other}/lore/人物.md`, "陆沉。\n");
      expect((yield* Fiber.join(versions)).map((list) => list.map((v) => v.author))).toEqual([[], ["外部改动"]]);
    }).pipe(Effect.scoped, Effect.provide(BunServices.layer)),
  );
});

