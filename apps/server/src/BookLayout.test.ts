import { describe, expect, it } from "@effect/vitest";
import * as BookLayout from "./BookLayout.ts";

const chapter = [
  "---",
  "outline: |",
  "  主角夜里进城，撞见追兵；借雨声脱身。",
  "  结尾钩子：城门口的告示上有他的画像。",
  "---",
  "# 夜雨入城",
  "",
  "雨下得很急。",
  "",
  "他走进城门。",
  "",
].join("\n");

describe("parseChapter / formatChapter", () => {
  it("reads outline, title and body", () => {
    expect(BookLayout.parseChapter(chapter)).toEqual({
      outline: "主角夜里进城，撞见追兵；借雨声脱身。\n结尾钩子：城门口的告示上有他的画像。\n",
      title: "夜雨入城",
      body: "雨下得很急。\n\n他走进城门。\n",
    });
  });

  it("writes what it reads", () => {
    expect(BookLayout.formatChapter(BookLayout.parseChapter(chapter))).toBe(chapter);
  });

  it("writes an empty outline and an empty body", () => {
    const text = BookLayout.formatChapter({ outline: "", title: "新章", body: "" });
    expect(text).toBe('---\noutline: ""\n---\n# 新章\n\n');
    expect(BookLayout.parseChapter(text)).toEqual({ outline: "", title: "新章", body: "" });
  });

  it("reads a file an agent wrote without frontmatter or heading", () => {
    expect(BookLayout.parseChapter("只有正文。\n")).toEqual({ outline: "", title: "", body: "只有正文。\n" });
  });

  it("reads CRLF and a byte order mark as plain line breaks", () => {
    const windows = "﻿" + chapter.replaceAll("\n", "\r\n");
    expect(BookLayout.parseChapter(windows)).toEqual(BookLayout.parseChapter(chapter));
  });
});

describe("readPart / replacePart", () => {
  it("replaces the body and keeps frontmatter and heading byte for byte", () => {
    const withExtraKey = chapter.replace("---\n# ", "pov: 陆沉\n---\n# ");
    const next = BookLayout.replacePart(withExtraKey, "body", "新的正文。\n");
    expect(next).toBe(withExtraKey.slice(0, withExtraKey.indexOf("雨下得")) + "新的正文。\n");
    expect(BookLayout.readPart(next, "body")).toBe("新的正文。\n");
  });

  it("replaces the outline and keeps other frontmatter keys and the body", () => {
    const withExtraKey = chapter.replace("---\n# ", "pov: 陆沉\n---\n# ");
    const next = BookLayout.replacePart(withExtraKey, "outline", "改过的章纲。");
    expect(BookLayout.readPart(next, "outline")).toBe("改过的章纲。");
    expect(next).toContain("pov: 陆沉");
    expect(next.slice(next.indexOf("# 夜雨入城"))).toBe(chapter.slice(chapter.indexOf("# 夜雨入城")));
  });

  it("adds frontmatter when replacing the outline of a file without one", () => {
    const next = BookLayout.replacePart("# 标题\n\n正文。\n", "outline", "章纲");
    expect(BookLayout.parseChapter(next)).toEqual({ outline: "章纲", title: "标题", body: "正文。\n" });
  });

  it("treats whole as the file itself", () => {
    expect(BookLayout.readPart(chapter, "whole")).toBe(chapter);
    expect(BookLayout.replacePart(chapter, "whole", "x")).toBe("x");
  });
});

describe("retitle", () => {
  it("rewrites the heading and keeps the rest", () => {
    const next = BookLayout.retitle(chapter, "雨夜进城");
    expect(BookLayout.parseChapter(next)).toEqual({ ...BookLayout.parseChapter(chapter), title: "雨夜进城" });
    expect(next.replace("雨夜进城", "夜雨入城")).toBe(chapter);
  });

  it("adds a heading to a file without one", () => {
    expect(BookLayout.parseChapter(BookLayout.retitle("正文。\n", "新章"))).toEqual({ outline: "", title: "新章", body: "正文。\n" });
  });
});

describe("names", () => {
  it.each([
    ["夜雨入城", "夜雨入城"],
    ["  上/下 : 篇 ", "上／下 ： 篇"],
    [".隐藏", "．隐藏"],
  ])("turns title %j into file name %j", (title, name) => {
    expect(BookLayout.fileNameFor(title)).toBe(name);
  });

  it("refuses an empty title", () => {
    expect(BookLayout.fileNameFor("   ")).toBeUndefined();
  });

  it("puts chapters and volumes in their folders", () => {
    expect(BookLayout.chapterPath("夜雨入城")).toBe("chapters/夜雨入城.md");
    expect(BookLayout.volumePath("第一卷")).toBe("volumes/第一卷.md");
  });
});
