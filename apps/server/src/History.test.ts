import { describe, expect, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as TestClock from "effect/testing/TestClock";
import { Book } from "./BookDb.ts";
import { History } from "./History.ts";
import { Library } from "./Library.ts";
import { type Author, KEPT_VERSIONS, Manuscript, Writer } from "./Manuscript.ts";
import { addChapter, BookTestLayer, following } from "./testing.ts";

const claude: Author = { _tag: "Agent", agent: "claude" };

const save = (doc: string, base: string, text: string, author: Author = Writer) =>
  Effect.flatMap(Manuscript, (m) => m.applyChange({ doc, part: "text", base, text, author }));

const versions = (doc: string) => Effect.flatMap(History, (h) => h.versions({ doc, part: "text" }));

describe("History", () => {
  it.effect("keeps a version of a chapter when the writer moves on to another one", () =>
    Effect.gen(function* () {
      const a = yield* addChapter();
      const b = yield* addChapter();
      yield* save(a, "", "雨下得很急。");
      yield* save(a, "雨下得很急。", "雨下得很急。城门关了。");
      expect(yield* versions(a)).toEqual([]);

      yield* save(b, "", "天亮了。");
      expect(yield* versions(a)).toMatchObject([{ author: null, words: 9, delta: 9 }]);
      expect(yield* versions(b)).toEqual([]);
    }).pipe(Effect.provide(BookTestLayer), Effect.scoped),
  );

  it.effect("keeps a version after five quiet minutes", () =>
    Effect.gen(function* () {
      const history = yield* History;
      const a = yield* addChapter();
      const next = yield* following(history.watchVersions({ doc: a, part: "text" }));
      expect(yield* next).toEqual([]);
      yield* save(a, "", "雨。");
      yield* TestClock.adjust("4 minutes");
      yield* save(a, "雨。", "雨停了。");
      yield* TestClock.adjust("5 minutes");
      expect((yield* next).map((v) => v.words)).toEqual([3]);
    }).pipe(Effect.provide(BookTestLayer), Effect.scoped),
  );

  it.effect("keeps a version of what was saved since the last one when the book closes", () =>
    Effect.gen(function* () {
      const library = yield* Library;
      const { file } = yield* Book;
      const a = yield* addChapter();
      yield* save(a, "", "雨。");
      yield* library.close();
      yield* library.open(file);
      expect((yield* library.use(versions(a))).map((v) => v.words)).toEqual([1]);
    }).pipe(Effect.provide(BookTestLayer), Effect.scoped),
  );

  it.effect("an agent's change gets its own version, apart from the writer's text before and after it", () =>
    Effect.gen(function* () {
      const manuscript = yield* Manuscript;
      const a = yield* addChapter();
      yield* save(a, "", "雨。");
      yield* save(a, "雨。", "大雨。", claude);
      yield* save(a, "大雨。", "大雨停了。");
      yield* manuscript.checkpoint({ doc: a, part: "text" });
      yield* manuscript.checkpoint({ doc: a, part: "text" });
      expect((yield* versions(a)).map((v) => [v.author, v.words, v.delta])).toEqual([
        [null, 4, 2],
        ["claude", 2, 1],
        [null, 1, 1],
      ]);
    }).pipe(Effect.provide(BookTestLayer), Effect.scoped),
  );

  it.effect(`keeps the newest ${KEPT_VERSIONS} versions of a text`, () =>
    Effect.gen(function* () {
      const manuscript = yield* Manuscript;
      const a = yield* addChapter();
      let text = "";
      for (let i = 0; i <= KEPT_VERSIONS; i++) {
        yield* save(a, text, `${text}雨`);
        text = `${text}雨`;
        yield* manuscript.checkpoint({ doc: a, part: "text" });
      }
      const kept = yield* versions(a);
      expect(kept).toHaveLength(KEPT_VERSIONS);
      expect(kept.at(-1)?.words).toBe(2);
    }).pipe(Effect.provide(BookTestLayer), Effect.scoped),
  );

  it.effect("restores a version as the writer's save, keeping the replaced text as a version, and compares versions", () =>
    Effect.gen(function* () {
      const history = yield* History;
      const manuscript = yield* Manuscript;
      const ref = { doc: yield* addChapter(), part: "text" } as const;
      yield* save(ref.doc, "", "雨下得很急。");
      yield* manuscript.checkpoint(ref);
      yield* save(ref.doc, "雨下得很急。", "雨停了。");
      const [old] = yield* versions(ref.doc);

      expect(yield* history.compare({ ...ref, from: old!.id, to: null })).toEqual([
        { kind: "same", text: "雨" },
        { kind: "removed", text: "下得很急" },
        { kind: "added", text: "停了" },
        { kind: "same", text: "。" },
      ]);
      expect(yield* history.restore({ ...ref, version: old!.id })).toEqual({ _tag: "Saved", text: "雨下得很急。" });
      expect(yield* manuscript.read(ref)).toBe("雨下得很急。");
      expect(yield* Effect.all((yield* versions(ref.doc)).map((v) => history.textAt({ ...ref, version: v.id })))).toEqual([
        "雨停了。",
        "雨下得很急。",
      ]);
      expect((yield* Effect.flip(history.textAt({ ...ref, version: 999 })))._tag).toBe("VersionNotFound");
    }).pipe(Effect.provide(BookTestLayer), Effect.scoped),
  );
});
