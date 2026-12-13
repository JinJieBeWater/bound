import { describe, expect, it } from "@effect/vitest";
import { Book } from "./Book.ts";
import * as Effect from "effect/Effect";
import { Manuscript, Writer } from "./Manuscript.ts";
import { Plan } from "./Plan.ts";
import { Search } from "./Search.ts";
import { BookTestLayer, writeFile } from "./testing.ts";

describe("Search", () => {
  it.effect("finds text in bodies, outlines, notes and outlines of volumes, with positions in each part", () =>
    Effect.gen(function* () {
      const { dir } = yield* Book;
      const plan = yield* Plan;
      const manuscript = yield* Manuscript;
      yield* plan.createVolume({ title: "卷一" });
      yield* plan.createChapter({ volume: "卷一", title: "夜雨入城" });
      yield* manuscript.applyChange({ path: "chapters/夜雨入城.md", part: "body", base: "", text: "雨下得很急。\n\n陆沉走进城门。\n", source: Writer });
      yield* manuscript.applyChange({ path: "chapters/夜雨入城.md", part: "outline", base: "", text: "陆沉夜里进城。", source: Writer });
      yield* manuscript.applyChange({ path: "notes/人物.md", part: "whole", base: "", text: "# 人物\n\n陆沉：主角。\n", source: Writer });
      yield* manuscript.applyChange({ path: "volumes/卷一.md", part: "whole", base: "", text: "陆沉入京。", source: Writer });
      yield* writeFile(dir, ".novel/worktrees/x/chapters/a.md", "陆沉\n");

      const hits = yield* (yield* Search).search("陆沉");
      expect(hits.map((h) => [h.path, h.part, h.line, h.column])).toEqual([
        ["chapters/夜雨入城.md", "outline", 0, 0],
        ["chapters/夜雨入城.md", "body", 2, 0],
        ["notes/人物.md", "whole", 2, 0],
        ["volumes/卷一.md", "whole", 0, 0],
      ]);
      expect(hits[1]?.snippet).toBe("陆沉走进城门。");
    }).pipe(Effect.provide(BookTestLayer), Effect.scoped),
  );

  it.effect("matches Latin letters in any case, and returns nothing for an empty query", () =>
    Effect.gen(function* () {
      yield* Book;
      const manuscript = yield* Manuscript;
      yield* manuscript.applyChange({ path: "notes/设定.md", part: "whole", base: "", text: "系统叫 System。\n", source: Writer });
      const search = yield* Search;
      expect((yield* search.search("system")).map((h) => h.column)).toEqual([4]);
      expect(yield* search.search("  ")).toEqual([]);
    }).pipe(Effect.provide(BookTestLayer), Effect.scoped),
  );
});
