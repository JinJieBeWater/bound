import * as Clock from "effect/Clock";
import * as Context from "effect/Context";
import * as Duration from "effect/Duration";
import * as Effect from "effect/Effect";
import * as Fiber from "effect/Fiber";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Path from "effect/Path";
import * as SqlClient from "effect/sql/SqlClient";
import { Book } from "./BookDb.ts";

/** Backups kept beside a book; making one more removes the oldest. */
export const KEPT_BACKUPS = 10;
/** Opening a book whose newest backup is older than this makes a new one. */
export const BACKUP_EVERY = Duration.days(1);

const make = Effect.gen(function* () {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const sql = yield* SqlClient.SqlClient;
  const { file } = yield* Book;
  const dir = path.join(path.dirname(file), `${path.basename(file, ".bunsho")}.backups`);

  /** The backup files, oldest first (their names are the times they were made). */
  const list = Effect.fn("Backups.list")(function* () {
    const names = yield* fs.readDirectory(dir).pipe(Effect.orElseSucceed(() => []));
    return names.filter((name) => name.endsWith(".bunsho")).sort().map((name) => path.join(dir, name));
  });

  /** Copies the whole book into a new backup file, then drops the oldest beyond `KEPT_BACKUPS`. */
  const backup = Effect.fn("Backups.backup")(function* () {
    const at = new Date(yield* Clock.currentTimeMillis).toISOString().replaceAll(":", "-");
    yield* fs.makeDirectory(dir, { recursive: true });
    let target = path.join(dir, `${at}.bunsho`);
    for (let n = 1; yield* fs.exists(target); n++) target = path.join(dir, `${at}~${n}.bunsho`);
    yield* sql`VACUUM INTO ${target}`;
    const all = yield* list();
    yield* Effect.forEach(all.slice(0, Math.max(0, all.length - KEPT_BACKUPS)), (old) => fs.remove(old, { force: true }), { discard: true });
    return target;
  });

  const due = Effect.gen(function* () {
    const newest = (yield* list()).at(-1);
    if (newest === undefined) return true;
    // `2026-12-15T18-30-00.000Z.bunsho`, or `…Z~1.bunsho` for a second one in the same millisecond.
    const made = Date.parse(path.basename(newest).slice(0, 24).replace(/T(\d\d)-(\d\d)-(\d\d)/, "T$1:$2:$3"));
    return Number.isNaN(made) || (yield* Clock.currentTimeMillis) - made >= Duration.toMillis(BACKUP_EVERY);
  });

  const warn = (what: string) => Effect.catchCause((cause) => Effect.logWarning(what, cause));

  // In the background, so opening the book does not wait for a copy of all of it.
  const atOpen = yield* Effect.forkScoped(
    due.pipe(
      Effect.flatMap((yes) => (yes ? Effect.asVoid(backup()) : Effect.void)),
      warn("打开书时备份失败"),
    ),
  );
  // Released after the services that write the book, so the copy has their last words; a failure never blocks closing.
  yield* Effect.addFinalizer(() => Fiber.await(atOpen).pipe(Effect.andThen(backup()), warn("关闭书时备份失败")));

  return {
    list,
    backup,
    /** Waits for the backup opening the book may have started. */
    settled: Effect.asVoid(Fiber.await(atOpen)),
  };
});

/** Whole-book copies beside the book file, in `<name>.backups/`: when it closes, and when it opens a day after the last one. */
export class Backups extends Context.Service<Backups, Effect.Success<typeof make>>()("bunsho/Backups") {
  static readonly layer = Layer.effect(Backups, make);
}
