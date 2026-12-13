import * as Context from "effect/Context";
import * as Deferred from "effect/Deferred";
import * as Effect from "effect/Effect";
import * as FiberHandle from "effect/FiberHandle";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Stream from "effect/Stream";
import * as BookLayout from "./BookLayout.ts";
import { Events } from "./Events.ts";
import { Manuscript } from "./Manuscript.ts";

/** What a changed path inside the book folder means. */
export const classifyPath = (path: string): "draftRefs" | "manuscript" | "plan" | "ignore" => {
  if (path.startsWith(".git/")) {
    return path.startsWith(".git/refs/heads/draft/") || path === ".git/packed-refs" ? "draftRefs" : "ignore";
  }
  if (path.startsWith(`${BookLayout.APP_DIR}/`) || path === BookLayout.APP_DIR) return "ignore";
  if (path === BookLayout.BOOK_JSON) return "plan";
  return path.endsWith(".md") ? "manuscript" : "ignore";
};

const make = Effect.gen(function* () {
  const fs = yield* FileSystem.FileSystem;
  const events = yield* Events;
  const manuscript = yield* Manuscript;
  const running = yield* FiberHandle.make();

  const handle = (path: string) =>
    Effect.gen(function* () {
      switch (classifyPath(path)) {
        case "draftRefs":
          return yield* events.publish({ _tag: "DraftsChanged" });
        case "plan":
          if (yield* manuscript.noticeChange(path)) yield* events.publish({ _tag: "PlanChanged" });
          return;
        case "manuscript":
          if (yield* manuscript.noticeChange(path)) {
            yield* events.publish({ _tag: "DocumentChanged", path });
            if (path.startsWith(`${BookLayout.CHAPTERS_DIR}/`)) yield* events.publish({ _tag: "PlanChanged" });
          }
          return;
        case "ignore":
          return;
      }
    }).pipe(Effect.catchCause((cause) => Effect.logError(`处理文件变化失败：${path}`, cause)));

  /** Watches the book folder until `stop` or the next `start`; resolves once the watcher is installed. */
  const start = (dir: string) =>
    Effect.gen(function* () {
      const ready = yield* Deferred.make<void>();
      yield* FiberHandle.run(
        running,
        fs.watch(dir, { recursive: true, onReady: () => Deferred.doneUnsafe(ready, Effect.void) }).pipe(
          Stream.runForEach((event) => handle(event.path)),
          Effect.catchCause((cause) => Effect.logError("监听书文件夹失败", cause)),
        ),
      );
      yield* Deferred.await(ready);
    });

  return { start, stop: FiberHandle.clear(running) };
});

/** Notices writes to the open book that did not come through the server, and draft branches. */
export class Watcher extends Context.Service<Watcher, Effect.Success<typeof make>>()("bunsho/Watcher") {
  static readonly layer = Layer.effect(Watcher, make);
}
