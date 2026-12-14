import { describe, expect, it } from "@effect/vitest";
import * as BookLayout from "./BookLayout.ts";

const chapter = [
  "---",
  "title: 夜雨入城",
  "outline: |",
  "  主角夜里进城，撞见追兵；借雨声脱身。",
  "  结尾钩子：城门口的告示上有他的画像。",
  "---",
  "雨下得很急。",
  "",
  "他走进城门。",
  "",
].join("\n");

describe("parseChapter", () => {
  it("reads title and outline from the frontmatter, and the body after it", () => {
    expect(BookLayout.parseChapter(chapter)).toEqual({
      outline: "主角夜里进城，撞见追兵；借雨声脱身。\n结尾钩子：城门口的告示上有他的画像。\n",
      title: "夜雨入城",
      body: "雨下得很急。\n\n他走进城门。\n",
    });
  });

  it("reads a file an agent wrote without frontmatter as all body, a # line included", () => {
    expect(BookLayout.parseChapter("# 第一节\n\n只有正文。\n")).toEqual({ outline: "", title: "", body: "# 第一节\n\n只有正文。\n" });
  });

  it("reads CRLF and a byte order mark as plain line breaks", () => {
    const windows = "\uFEFF" + chapter.replaceAll("\n", "\r\n");
    expect(BookLayout.parseChapter(windows)).toEqual(BookLayout.parseChapter(chapter));
  });
});

describe("readPart / replacePart", () => {
  const withExtraKey = chapter.replace("title: 夜雨入城\n", "title: 夜雨入城\npov: 陆沉\n");

  it("replaces the body and keeps the frontmatter byte for byte", () => {
    const next = BookLayout.replacePart(withExtraKey, "body", "新的正文。\n");
    expect(next).toBe(withExtraKey.slice(0, withExtraKey.indexOf("雨下得")) + "新的正文。\n");
    expect(BookLayout.readPart(next, "body")).toBe("新的正文。\n");
  });

  it.each([
    ["outline", "改过的章纲。"],
    ["title", "雨夜进城"],
  ] as const)("replaces the %s and keeps the other keys and the body", (part, value) => {
    const next = BookLayout.replacePart(withExtraKey, part, value);
    expect(BookLayout.readPart(next, part)).toBe(value);
    expect(next).toContain("pov: 陆沉");
    expect(BookLayout.readPart(next, "body")).toBe("雨下得很急。\n\n他走进城门。\n");
  });

  it("adds frontmatter to a file without one, and drops it once its last key is cleared", () => {
    const titled = BookLayout.replacePart("正文。\n", "title", "新章");
    expect(titled).toBe("---\ntitle: 新章\n---\n正文。\n");
    const outlined = BookLayout.replacePart(titled, "outline", "章纲");
    expect(BookLayout.parseChapter(outlined)).toEqual({ outline: "章纲", title: "新章", body: "正文。\n" });
    expect(BookLayout.replacePart(BookLayout.replacePart(outlined, "title", "  "), "outline", "")).toBe("正文。\n");
  });

  it("keeps a title on one line", () => {
    expect(BookLayout.readPart(BookLayout.replacePart(chapter, "title", "雨夜\n进城 "), "title")).toBe("雨夜 进城");
  });

  it("reads a volume file's title, and its body as the outline", () => {
    const volume = "---\ntitle: 第一卷 起风\n---\n主角进城，卷入旧案。\n";
    expect(BookLayout.readPart(volume, "title")).toBe("第一卷 起风");
    expect(BookLayout.readPart(volume, "body")).toBe("主角进城，卷入旧案。\n");
  });

  it("treats whole as the file itself", () => {
    expect(BookLayout.readPart(chapter, "whole")).toBe(chapter);
    expect(BookLayout.replacePart(chapter, "whole", "x")).toBe("x");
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
