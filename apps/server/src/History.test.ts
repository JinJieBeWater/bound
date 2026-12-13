import { describe, expect, it } from "@effect/vitest";
import { Book } from "./Book.ts";
import * as Effect from "effect/Effect";
import { History } from "./History.ts";
import { Manuscript, Writer } from "./Manuscript.ts";
import { Plan } from "./Plan.ts";
import { BookTestLayer } from "./testing.ts";

const PATH = "chapters/夜雨入城.md";
const v1 = "雨下得很急。\n\n他走进城门。\n";
const v2 = "雨下得很急。\n\n他冲进城门。\n\n守卫没有抬头。\n";
const v3 = "雨停了。\n\n他冲进城门。\n\n守卫没有抬头。\n";

const threeVersions = Effect.gen(function* () {
  yield* Book;
  const plan = yield* Plan;
  const manuscript = yield* Manuscript;
  yield* plan.createVolume({ title: "卷一" });
  yield* plan.createChapter({ volume: "卷一", title: "夜雨入城" });
  let base = "";
  for (const text of [v1, v2, v3]) {
    yield* manuscript.applyChange({ path: PATH, part: "body", base, text, source: Writer });
    yield* manuscript.commitPending();
    base = text;
  }
  return { history: yield* History, manuscript };
});

describe("History", () => {
  it.effect("lists a chapter's versions newest first, with authors", () =>
    Effect.gen(function* () {
      const { history } = yield* threeVersions;
      const versions = yield* history.versions(PATH);
      expect(versions).toHaveLength(4);
      expect(versions[0]?.subject).toBe("写作：夜雨入城");
      expect(versions[3]?.subject).toBe("新建章：夜雨入城");
      expect(yield* history.textAt({ path: PATH, part: "body", sha: versions[2]!.sha })).toBe(v1);
    }).pipe(Effect.provide(BookTestLayer), Effect.scoped),
  );

  it.effect("compares two versions, or a version and the current text, by character", () =>
    Effect.gen(function* () {
      const { history } = yield* threeVersions;
      const [, second, first] = yield* history.versions(PATH);
      expect(yield* history.compare({ path: PATH, part: "body", from: first!.sha, to: second!.sha })).toEqual([
        { kind: "same", text: "雨下得很急。\n\n他" },
        { kind: "removed", text: "走" },
        { kind: "added", text: "冲" },
        { kind: "same", text: "进城门。\n" },
        { kind: "added", text: "\n守卫没有抬头。\n" },
      ]);
      const toCurrent = yield* history.compare({ path: PATH, part: "body", from: second!.sha, to: "current" });
      expect(toCurrent.filter((s) => s.kind !== "same").map((s) => s.text)).toEqual(["下得很急", "停了"]);
    }).pipe(Effect.provide(BookTestLayer), Effect.scoped),
  );

  it.effect("restores the whole chapter as a new edit by the writer", () =>
    Effect.gen(function* () {
      const { history, manuscript } = yield* threeVersions;
      const [, , first] = yield* history.versions(PATH);
      yield* history.restore({ path: PATH, part: "body", sha: first!.sha });
      expect(yield* manuscript.read({ path: PATH, part: "body" })).toBe(v1);
      expect(manuscript.pendingSource(PATH)).toEqual(Writer);
    }).pipe(Effect.provide(BookTestLayer), Effect.scoped),
  );

  it.effect("restores one paragraph and leaves the others", () =>
    Effect.gen(function* () {
      const { history, manuscript } = yield* threeVersions;
      const [, , first] = yield* history.versions(PATH);
      const hunks = yield* history.restoreHunks({ path: PATH, part: "body", sha: first!.sha });
      expect(hunks.map((h) => [h.fromText, h.toText])).toEqual([
        ["雨停了。", "雨下得很急。"],
        ["他冲进城门。", "他走进城门。"],
        ["守卫没有抬头。\n", ""],
      ]);
      yield* history.restore({ path: PATH, part: "body", sha: first!.sha, hunk: hunks[0]! });
      expect(yield* manuscript.read({ path: PATH, part: "body" })).toBe("雨下得很急。\n\n他冲进城门。\n\n守卫没有抬头。\n");
    }).pipe(Effect.provide(BookTestLayer), Effect.scoped),
  );

  it.effect("refuses a paragraph restore listed before the text changed", () =>
    Effect.gen(function* () {
      const { history, manuscript } = yield* threeVersions;
      const [, , first] = yield* history.versions(PATH);
      const [hunk] = yield* history.restoreHunks({ path: PATH, part: "body", sha: first!.sha });
      yield* manuscript.applyChange({ path: PATH, part: "body", base: v3, text: "雨又下了。\n\n他冲进城门。\n\n守卫没有抬头。\n", source: Writer });
      const error = yield* Effect.flip(history.restore({ path: PATH, part: "body", sha: first!.sha, hunk: hunk! }));
      expect(error._tag).toBe("StaleChange");
    }).pipe(Effect.provide(BookTestLayer), Effect.scoped),
  );
});
