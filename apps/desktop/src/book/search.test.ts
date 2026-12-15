import { expect, test } from "nsh/test";
import { hitsByChapter, offsetOf, placeOf } from "./search.ts";

const plan = {
  title: "照夜",
  words: 0,
  volumes: [
    { id: "v1", number: 1, title: "入城", chapters: [{ id: "c1", number: 1, title: "告示", extra: false, words: 1 }, { id: "c2", number: 2, title: "画像", extra: false, words: 1 }] },
  ],
};
const hit = (doc: string, part: "title" | "outline" | "text", line = 0) => ({ doc, part, line, column: 0, snippet: "" });

test("names where a hit is", () => {
  expect(placeOf(plan, [], "c2")).toEqual({ kind: "chapter", label: "第二章 画像" });
  expect(placeOf(plan, [], "v1")).toEqual({ kind: "home", label: "第一卷 · 入城" });
  expect(placeOf(plan, [], "synopsis")).toEqual({ kind: "home", label: "总纲" });
  expect(placeOf(plan, [{ id: "l1", name: "陆衡", category: "", aliases: [] }], "l1")).toEqual({ kind: "lore", label: "陆衡" });
});

test("groups text hits by chapter, leaving out titles and outlines", () => {
  const groups = hitsByChapter(plan, [hit("c1", "text"), hit("c1", "outline"), hit("c2", "text"), hit("c1", "text", 3)]);
  expect(groups.map((g) => [g.label, g.hits.length])).toEqual([["第一章 告示", 2], ["第二章 画像", 1]]);
});

test("turns a line and column into an offset", () => {
  expect(offsetOf("雨下得很急。\n陆衡来了。", 1, 0)).toBe(7);
  expect(offsetOf("雨下得很急。\n陆衡来了。", 1, 2)).toBe(9);
});
