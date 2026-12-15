import { describe, expect, it } from "@effect/vitest";
import * as Duration from "effect/Duration";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as TestClock from "effect/testing/TestClock";
import { Backups, KEPT_BACKUPS } from "./Backups.ts";
import { Book } from "./BookDb.ts";
import { History } from "./History.ts";
import { Library } from "./Library.ts";
import { Manuscript, Writer } from "./Manuscript.ts";
import { addChapter, BookTestLayer } from "./testing.ts";

const backups = Effect.flatMap(Backups, (b) => Effect.andThen(b.settled, b.list()));

describe("Backups", () => {
  it.effect("closing the book copies it, last version included, into a backup that opens as a book", () =>
    Effect.gen(function* () {
      const library = yield* Library;
      const { file } = yield* Book;
      const doc = yield* addChapter("夜雨");
      yield* (yield* Manuscript).applyChange({ doc, part: "text", base: "", text: "雨。", author: Writer });
      const before = (yield* backups).length;

      yield* library.close();
      yield* library.open(file);
      const after = yield* library.use(backups);
      expect(after).toHaveLength(before + 1);
      expect(after.at(-1)).toMatch(/夜行\.backups\/.+\.bunsho$/);

      yield* library.open(after.at(-1)!);
      const ref = { doc, part: "text" } as const;
      expect(yield* library.use(Effect.flatMap(Manuscript, (m) => m.read(ref)))).toBe("雨。");
      expect((yield* library.use(Effect.flatMap(History, (h) => h.versions(ref)))).map((v) => v.words)).toEqual([1]);
    }).pipe(Effect.provide(BookTestLayer), Effect.scoped),
  );

  it.effect("opening a book backs it up only when the newest backup is a day old", () =>
    Effect.gen(function* () {
      const library = yield* Library;
      const { file } = yield* Book;
      const fs = yield* FileSystem.FileSystem;
      const count = Effect.map(fs.readDirectory(file.replace(/\.bunsho$/, ".backups")), (names) => names.length);
      /** Closes the book, waits `gap`, opens it: how many backups the close left, and how many after opening. */
      const reopenAfter = (gap: Duration.Input) =>
        Effect.gen(function* () {
          yield* library.close();
          yield* TestClock.adjust(gap);
          const closed = yield* count;
          yield* library.open(file);
          return { closed, opened: (yield* library.use(backups)).length };
        });

      const soon = yield* reopenAfter("1 hour");
      expect(soon.opened).toBe(soon.closed);
      const late = yield* reopenAfter("25 hours");
      expect(late.opened).toBe(late.closed + 1);
    }).pipe(Effect.provide(BookTestLayer), Effect.scoped),
  );

  it.effect(`keeps the newest ${KEPT_BACKUPS} backups`, () =>
    Effect.gen(function* () {
      const made: Array<string> = [];
      const service = yield* Backups;
      yield* service.settled;
      for (let i = 0; i <= KEPT_BACKUPS; i++) {
        made.push(yield* service.backup());
        yield* TestClock.adjust("1 minute");
      }
      const kept = yield* backups;
      expect(kept).toHaveLength(KEPT_BACKUPS);
      expect(kept).not.toContain(made[0]);
      expect(kept.at(-1)).toBe(made.at(-1));
    }).pipe(Effect.provide(BookTestLayer), Effect.scoped),
  );

  it.effect("opening a backup opens a copy beside the book, which keeps working when the book's backups rotate", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const library = yield* Library;
      const { file } = yield* Book;
      const doc = yield* addChapter("夜雨");
      const service = yield* Backups;
      yield* service.settled;
      for (let i = 0; i < KEPT_BACKUPS; i++) {
        yield* service.backup();
        yield* TestClock.adjust("1 minute");
      }
      const [oldest] = yield* service.list();

      const opened = yield* library.open(oldest!);
      expect(opened.path).not.toContain(".backups/");
      expect(opened.path.startsWith(file.replace(/\.bunsho$/, ""))).toBe(true);
      expect(yield* fs.exists(opened.path)).toBe(true);
      yield* library.use(Effect.flatMap(Manuscript, (m) => m.applyChange({ doc, part: "text", base: "", text: "雨。", author: Writer })));
      expect(yield* library.use(Effect.flatMap(Manuscript, (m) => m.read({ doc, part: "text" })))).toBe("雨。");
    }).pipe(Effect.provide(BookTestLayer), Effect.scoped),
  );
});
