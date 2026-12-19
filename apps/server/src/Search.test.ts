import { describe, expect, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import { Lore } from "./Lore.ts";
import { Manuscript, Writer } from "./Manuscript.ts";
import { Plan } from "./Plan.ts";
import { Search } from "./Search.ts";
import { addChapter, BookTestLayer } from "./testing.ts";

const write = (doc: string, part: "title" | "outline" | "text", text: string) =>
  Effect.flatMap(Manuscript, (m) => m.applyChange({ doc, part, base: "", text, author: Writer }));

describe("Search", () => {
  it.effect(
    "finds text in the synopsis, volumes, chapters and lore, in book order, with positions in each text",
    () =>
      Effect.gen(function* () {
        const plan = yield* Plan;
        const entry = yield* (yield* Lore).create({ name: "人物", category: "" });
        yield* write(entry, "text", "# 人物\n\n陆沉：主角。\n");
        const chapter = yield* addChapter("陆沉入城");
        yield* write(chapter, "text", "雨下得很急。\n\n陆沉走进城门。\n");
        yield* write(chapter, "outline", "陆沉夜里进城。");
        const volume = (yield* plan.get()).volumes[0]!.id;
        yield* write(volume, "outline", "陆沉入京。");
        yield* write("synopsis", "text", "陆沉的一生。");
        yield* write("agent-notes", "text", "陆沉要写得冷。");
        const gone = yield* addChapter("陆沉之死");
        yield* plan.deleteChapter({ id: gone });

        const hits = yield* (yield* Search).search("陆沉");
        expect(hits.map((h) => [h.doc, h.part, h.line, h.column])).toEqual([
          ["synopsis", "text", 0, 0],
          [volume, "outline", 0, 0],
          [chapter, "title", 0, 0],
          [chapter, "outline", 0, 0],
          [chapter, "text", 2, 0],
          [entry, "text", 2, 0],
        ]);
        expect(hits[4]?.snippet).toBe("陆沉走进城门。");
      }).pipe(Effect.provide(BookTestLayer), Effect.scoped),
  );

  it.effect(
    "matches Latin letters in any case, takes % and _ literally, and returns nothing for an empty query",
    () =>
      Effect.gen(function* () {
        yield* write("synopsis", "text", "系统叫 System，完成度 50%_好。\n");
        const search = yield* Search;
        expect((yield* search.search("system")).map((h) => h.column)).toEqual([4]);
        expect((yield* search.search("0%_")).map((h) => h.column)).toEqual([16]);
        expect(yield* search.search("%")).toHaveLength(1);
        expect(yield* search.search("系_")).toEqual([]);
        expect(yield* search.search("  ")).toEqual([]);
      }).pipe(Effect.provide(BookTestLayer), Effect.scoped),
  );
});
