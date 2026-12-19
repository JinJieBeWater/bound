import * as DateTime from "effect/DateTime";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Path from "effect/Path";
import * as SqlClient from "effect/sql/SqlClient";
import { Book } from "./BookDb.ts";

/** Backups kept beside a book; making one more removes the oldest. */
export const KEPT_BACKUPS = 10;

const make = Effect.gen(function* () {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const sql = yield* SqlClient.SqlClient;
  const { file } = yield* Book;
  const dir = path.join(path.dirname(file), `${path.basename(file, ".bound")}.backups`);

  /** The backup files, oldest first (their names are the times they were made). */
  const list = Effect.fn("Backups.list")(function* () {
    const names = yield* fs.readDirectory(dir).pipe(Effect.orElseSucceed(() => []));
    return names
      .filter((name) => name.endsWith(".bound"))
      .sort()
      .map((name) => path.join(dir, name));
  });

  /** Copies the whole book into a new backup file, then drops the oldest beyond `KEPT_BACKUPS`. */
  const backup = Effect.fn("Backups.backup")(function* () {
    const at = DateTime.formatIso(yield* DateTime.now).replaceAll(":", "-");
    yield* fs.makeDirectory(dir, { recursive: true });
    let target = path.join(dir, `${at}.bound`);
    for (let n = 1; yield* fs.exists(target); n++) target = path.join(dir, `${at}~${n}.bound`);
    yield* sql`VACUUM INTO ${target}`;
    const all = yield* list();
    yield* Effect.forEach(
      all.slice(0, Math.max(0, all.length - KEPT_BACKUPS)),
      (old) => fs.remove(old, { force: true }),
      { discard: true },
    );
    return target;
  });

  // Released after the services that write the book, so the copy has their last words; a failure never blocks closing.
  yield* Effect.addFinalizer(() =>
    backup().pipe(Effect.catchCause((cause) => Effect.logWarning("关闭书时备份失败", cause))),
  );

  return { list, backup };
});

/** Whole-book copies beside the book file, in `<name>.backups/`, made when the book closes. */
export class Backups extends Context.Service<Backups, Effect.Success<typeof make>>()(
  "bound/Backups",
) {
  static readonly layer = Layer.effect(Backups, make);
}
