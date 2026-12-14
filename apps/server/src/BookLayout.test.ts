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

describe("parseChapter", () => {
  it("reads outline, title and body", () => {
    expect(BookLayout.parseChapter(chapter)).toEqual({
      outline: "主角夜里进城，撞见追兵；借雨声脱身。\n结尾钩子：城门口的告示上有他的画像。\n",
      title: "夜雨入城",
      body: "雨下得很急。\n\n他走进城门。\n",
    });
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

describe("title part", () => {
  it("rewrites the heading and keeps the rest", () => {
    const next = BookLayout.replacePart(chapter, "title", "雨夜进城");
    expect(BookLayout.readPart(next, "title")).toBe("雨夜进城");
    expect(next.replace("雨夜进城", "夜雨入城")).toBe(chapter);
  });

  it("adds a heading to a file without one, after its frontmatter", () => {
    expect(BookLayout.parseChapter(BookLayout.replacePart("正文。\n", "title", "新章"))).toEqual({ outline: "", title: "新章", body: "正文。\n" });
    const untitled = BookLayout.replacePart("", "outline", "章纲");
    expect(BookLayout.parseChapter(BookLayout.replacePart(untitled, "title", "新章"))).toEqual({ outline: "章纲", title: "新章", body: "" });
  });

  it("keeps a title on one line, and removes the heading for a blank one", () => {
    expect(BookLayout.readPart(BookLayout.replacePart(chapter, "title", "雨夜\n进城 "), "title")).toBe("雨夜 进城");
    const untitled = BookLayout.replacePart(chapter, "title", "  ");
    expect(BookLayout.parseChapter(untitled)).toEqual({ ...BookLayout.parseChapter(chapter), title: "" });
    expect(untitled).not.toContain("# ");
  });

  it("reads a volume file's title and outline", () => {
    const volume = "# 第一卷 起风\n\n主角进城，卷入旧案。\n";
    expect(BookLayout.readPart(volume, "title")).toBe("第一卷 起风");
    expect(BookLayout.readPart(volume, "body")).toBe("主角进城，卷入旧案。\n");
  });
});

describe("scene breaks", () => {
  it("keeps a body that starts with --- as body, through later outline and title saves", () => {
    const body = "---\n\n第二幕，他进了城。\n\n---\n\n第三幕。\n";
    const file = BookLayout.replacePart("", "body", body);
    expect(file).toBe(body);
    expect(BookLayout.parseChapter(file)).toEqual({ outline: "", title: "", body });
    const outlined = BookLayout.replacePart(file, "outline", "新章纲");
    expect(BookLayout.parseChapter(outlined)).toEqual({ outline: "新章纲", title: "", body });
    expect(BookLayout.parseChapter(BookLayout.replacePart(file, "title", "第二幕"))).toEqual({ outline: "", title: "第二幕", body });
  });
});

describe("frontmatter or scene break", () => {
  it.each([
    ["---\noutline: 进城。\n---\n正文。\n", "进城。", "正文。\n"],
    ["---\n---\n正文。\n", "", "正文。\n"],
    ["---\n\n第二幕。\n\n---\n\n第三幕。\n", "", "---\n\n第二幕。\n\n---\n\n第三幕。\n"],
    ["---\n第二幕，他进了城。\n---\n第三幕。\n", "", "---\n第二幕，他进了城。\n---\n第三幕。\n"],
    ["---\noutline: [坏了\n---\n正文。\n", "", "正文。\n"],
  ])("reads %j", (raw, outline, body) => {
    expect(BookLayout.parseChapter(raw)).toMatchObject({ outline, body });
  });
});

describe("ids", () => {
  it("makes six lowercase letters and digits, skipping taken ones", () => {
    const seen = new Set<string>();
    for (let i = 0; i < 200; i++) seen.add(BookLayout.newId(() => false));
    expect([...seen].every((id) => /^[0-9a-z]{6}$/.test(id))).toBe(true);
    let calls = 0;
    const id = BookLayout.newId(() => ++calls < 3);
    expect(calls).toBe(3);
    expect(id).toMatch(/^[0-9a-z]{6}$/);
  });

  it("puts chapters and volumes in their folders", () => {
    expect(BookLayout.chapterPath("k3f9qz")).toBe("chapters/k3f9qz.md");
    expect(BookLayout.volumePath("q7m2xa")).toBe("volumes/q7m2xa.md");
  });
});
