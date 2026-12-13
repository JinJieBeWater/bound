import * as Deferred from "effect/Deferred";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import type { PlatformError } from "effect/PlatformError";
import * as Stream from "effect/Stream";
import { Book } from "./Book.ts";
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

/**
 * Notices writes to the open book that did not come through the server, and draft branches, for as long
 * as the book is open. Opening fails when the folder cannot be watched.
 */
export const layer = Layer.effectDiscard(
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;
    const { dir } = yield* Book;
    const events = yield* Events;
    const manuscript = yield* Manuscript;

    const handle = Effect.fn("Watcher.handle")(
      function* (path: string) {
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
      },
      (effect, path) => Effect.catchCause(effect, (cause) => Effect.logWarning(`处理文件变化失败：${path}`, cause)),
    );

    const ready = yield* Deferred.make<void, PlatformError>();
    yield* fs.watch(dir, { recursive: true, onReady: () => Deferred.doneUnsafe(ready, Effect.void) }).pipe(
      Stream.runForEach((event) => handle(event.path)),
      Effect.tapError((error) => Deferred.fail(ready, error)),
      Effect.catchCause((cause) => Effect.logError("监听书文件夹失败", cause)),
      Effect.forkScoped,
    );
    yield* Deferred.await(ready);
  }),
);
