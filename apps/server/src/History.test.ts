import { describe, expect, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as TestClock from "effect/testing/TestClock";
import { History } from "./History.ts";
import { type Author, Manuscript, Writer } from "./Manuscript.ts";
import { addChapter, BookTestLayer, following } from "./testing.ts";

const claude: Author = { _tag: "Agent", agent: "claude" };

const save = (
  doc: string,
  base: string,
  text: string,
  author: Author = Writer,
  part: "title" | "outline" | "text" = "text",
) => Effect.flatMap(Manuscript, (m) => m.applyChange({ doc, part, base, text, author }));

const versions = (doc: string) => Effect.flatMap(History, (h) => h.versions({ doc }));

describe("History", () => {
  it.effect(
    "one person's saves within ten minutes are one version of the chapter; later ones start the next",
    () =>
      Effect.gen(function* () {
        const history = yield* History;
        const a = yield* addChapter("夜雨");
        const next = yield* following(history.watchVersions({ doc: a }));
        expect((yield* next).map((v) => v.words)).toEqual([0]);
        yield* save(a, "", "雨下得很急。");
        expect((yield* next).map((v) => v.words)).toEqual([5]);
        yield* TestClock.adjust("9 minutes");
        yield* save(a, "雨下得很急。", "雨下得很急。城门关了。", Writer, "text");
        yield* save(a, "", "进城。", Writer, "outline");
        expect((yield* versions(a)).map((v) => [v.words, v.delta])).toEqual([[9, 9]]);

        yield* TestClock.adjust("2 minutes");
        yield* save(a, "雨下得很急。城门关了。", "雨停了。城门关了。");
        expect((yield* versions(a)).map((v) => [v.words, v.delta])).toEqual([
          [7, -2],
          [9, 9],
        ]);
        const [, first] = yield* versions(a);
        expect(yield* history.textAt({ doc: a, part: "outline", version: first!.id })).toBe(
          "进城。",
        );
        expect(yield* history.textAt({ doc: a, part: "title", version: first!.id })).toBe("夜雨");
      }).pipe(Effect.provide(BookTestLayer), Effect.scoped),
  );

  it.effect("an agent's change is a version of its own, between the writer's", () =>
    Effect.gen(function* () {
      const a = yield* addChapter();
      yield* save(a, "", "雨。");
      yield* save(a, "雨。", "大雨。", claude);
      yield* save(a, "大雨。", "大雨停了。");
      expect((yield* versions(a)).map((v) => [v.author, v.words, v.delta])).toEqual([
        [null, 4, 2],
        ["claude", 2, 1],
        [null, 1, 1],
      ]);
    }).pipe(Effect.provide(BookTestLayer), Effect.scoped),
  );

  it.effect("versions a day old thin out to the last one of each day", () =>
    Effect.gen(function* () {
      const epoch = new Date(0);
      yield* TestClock.adjust(
        new Date(epoch.getFullYear(), epoch.getMonth(), epoch.getDate() + 1).getTime(),
      );
      const a = yield* addChapter();
      let text = "";
      // Days are the writer's own (local) days. Day 1 at 00:00, 06:00, 12:00, 18:00; day 2 at 00:00 …: one save every six hours for three days.
      for (let i = 0; i < 12; i++) {
        yield* save(a, text, `${text}雨`);
        text = `${text}雨`;
        yield* TestClock.adjust("6 hours");
      }
      // Now day 4 00:00: day 1 and day 2 are over a day old; day 3 (the last 24 hours) is kept whole.
      expect((yield* versions(a)).map((v) => v.words)).toEqual([12, 11, 10, 9, 8, 4]);
    }).pipe(Effect.provide(BookTestLayer), Effect.scoped),
  );

  it.effect(
    "restoring puts the whole chapter back as a new version, which can be undone the same way",
    () =>
      Effect.gen(function* () {
        const history = yield* History;
        const manuscript = yield* Manuscript;
        const a = yield* addChapter("夜雨");
        yield* save(a, "", "雨下得很急。");
        const [old] = yield* versions(a);
        yield* TestClock.adjust("11 minutes");
        yield* save(a, "夜雨", "雨停", Writer, "title");
        yield* save(a, "雨下得很急。", "雨停了。");

        expect(yield* history.compare({ doc: a, part: "text", from: old!.id, to: null })).toEqual([
          { kind: "same", text: "雨" },
          { kind: "removed", text: "下得很急" },
          { kind: "added", text: "停了" },
          { kind: "same", text: "。" },
        ]);
        yield* history.restore({ doc: a, version: old!.id });
        expect(yield* manuscript.read({ doc: a, part: "text" })).toBe("雨下得很急。");
        expect(yield* manuscript.read({ doc: a, part: "title" })).toBe("夜雨");
        const [restored, replaced] = yield* versions(a);
        expect(restored!.words).toBe(5);
        yield* history.restore({ doc: a, version: replaced!.id });
        expect(yield* manuscript.read({ doc: a, part: "text" })).toBe("雨停了。");
        expect(
          (yield* Effect.flip(history.textAt({ doc: a, part: "text", version: 999 })))._tag,
        ).toBe("VersionNotFound");
      }).pipe(Effect.provide(BookTestLayer), Effect.scoped),
  );
});
