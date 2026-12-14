import { describe, expect, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import { Book } from "./Book.ts";
import { Lore } from "./Lore.ts";
import { BookTestLayer, writeFile } from "./testing.ts";

const lore = Effect.gen(function* () {
  const { dir } = yield* Book;
  yield* writeFile(dir, "lore/人物/林夜.md", "---\naliases: [小夜, 林公子]\n---\n主角。\n");
  yield* writeFile(dir, "lore/人物/林.md", "---\naliases: 老林\n---\n林夜的父亲。\n");
  yield* writeFile(dir, "lore/势力/宗门/青云宗.md", "正道第一宗门。\n");
  yield* writeFile(dir, "lore/灵感.md", "---\naliases: [broken\n---\n");
  yield* writeFile(dir, "lore/.林夜.md.swp", "x");
  yield* writeFile(dir, "lore/人物/草稿.txt", "x");
  return yield* Lore;
});

describe("Lore", () => {
  it.effect("lists lore files with their folder as category and their aliases", () =>
    Effect.gen(function* () {
      const entries = yield* (yield* lore).list();
      expect(entries).toEqual([
        { path: "lore/人物/林.md", name: "林", category: "人物", aliases: ["老林"] },
        { path: "lore/人物/林夜.md", name: "林夜", category: "人物", aliases: ["小夜", "林公子"] },
        { path: "lore/势力/宗门/青云宗.md", name: "青云宗", category: "势力/宗门", aliases: [] },
        { path: "lore/灵感.md", name: "灵感", category: "", aliases: [] },
      ]);
    }).pipe(Effect.provide(BookTestLayer), Effect.scoped),
  );

  it.effect.each([
    ["林夜推开门。", ["林夜"]],
    ["林夜和林说话。", ["林夜", "林"]],
    ["小夜回了青云宗", ["青云宗", "林夜"]],
    ["老林叹气", ["林"]],
    ["雨下得很急", []],
    ["  ", []],
  ] as const)("finds what %j names", ([text, names]) =>
    Effect.gen(function* () {
      const found = yield* (yield* lore).find(text);
      expect(found.map((e) => e.name)).toEqual(names);
    }).pipe(Effect.provide(BookTestLayer), Effect.scoped),
  );
});
