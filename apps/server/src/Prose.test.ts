import { describe, expect, it } from "@effect/vitest";
import * as Prose from "./Prose.ts";

describe("splitSentences", () => {
  it.each([
    [
      "雨下得很急。他走进城门！“站住！”有人喝道。",
      ["雨下得很急。", "他走进城门！", "“站住！”", "有人喝道。"],
    ],
    ["第一段没有句号\n第二段。\n\n", ["第一段没有句号\n", "第二段。\n", "\n"]],
    ["他想……算了吧？好", ["他想……", "算了吧？", "好"]],
    ["", []],
  ])("splits %j losslessly", (text, expected) => {
    const sentences = Prose.splitSentences(text);
    expect(sentences).toEqual(expected);
    expect(sentences.join("")).toBe(text);
  });
});

describe("merge3", () => {
  const base = "雨下得很急。他走进城门。守卫没有抬头。\n\n第二段。";

  it("merges edits to different sentences of one paragraph", () => {
    const ours = "雨下得很大。他走进城门。守卫没有抬头。\n\n第二段。";
    const theirs = "雨下得很急。他走进城门。守卫没有抬头，打着哈欠。\n\n第二段。";
    expect(Prose.merge3(base, ours, theirs)).toEqual({
      _tag: "Clean",
      text: "雨下得很大。他走进城门。守卫没有抬头，打着哈欠。\n\n第二段。",
    });
  });

  it("takes identical edits once", () => {
    const both = "雨下得很急。他走进了城门。守卫没有抬头。\n\n第二段。";
    expect(Prose.merge3(base, both, both)).toEqual({ _tag: "Clean", text: both });
  });

  it("merges an edit to a sentence with words the other side only added right before or after it", () => {
    const ours = "雨下得很急。他走进城门。守卫没有抬头。\n\n第二段，改了。";
    const appended = `${base}\n\n第三段。`;
    expect(Prose.merge3(base, ours, appended)).toEqual({
      _tag: "Clean",
      text: `${ours}\n\n第三段。`,
    });
    expect(Prose.merge3(base, appended, ours)).toEqual({
      _tag: "Clean",
      text: `${ours}\n\n第三段。`,
    });
    const first = "夜里。雨下得很大。他走进城门。守卫没有抬头。\n\n第二段。";
    expect(
      Prose.merge3(base, first, "雨下得很急。他走进城门。守卫没有抬头。\n\n第二段。")._tag,
    ).toBe("Clean");
    expect(
      Prose.merge3(
        base,
        "雨下得很大。他走进城门。守卫没有抬头。\n\n第二段。",
        "夜里。雨下得很急。他走进城门。守卫没有抬头。\n\n第二段。",
      ),
    ).toEqual({
      _tag: "Clean",
      text: "夜里。雨下得很大。他走进城门。守卫没有抬头。\n\n第二段。",
    });
  });

  it("still reports a conflict when the other side went on writing the edited sentence", () => {
    expect(Prose.merge3("雨", "雪", "雨停了。")._tag).toBe("Conflict");
  });

  it("reports a conflict on the same sentence with both sides", () => {
    const ours = "雨下得很急。他冲进城门。守卫没有抬头。\n\n第二段。";
    const theirs = "雨下得很急。他溜进城门。守卫没有抬头。\n\n第二段。";
    const result = Prose.merge3(base, ours, theirs);
    expect(result._tag).toBe("Conflict");
    if (result._tag !== "Conflict") return;
    expect(result.chunks).toEqual([
      { _tag: "Ok", text: "雨下得很急。" },
      { _tag: "Conflict", base: "他走进城门。", ours: "他冲进城门。", theirs: "他溜进城门。" },
      { _tag: "Ok", text: "守卫没有抬头。\n\n第二段。" },
    ]);
  });
});

describe("diffChars", () => {
  it("marks added and removed characters", () => {
    expect(Prose.diffChars("他走进城门。", "他冲进了城门。")).toEqual([
      { kind: "same", text: "他" },
      { kind: "removed", text: "走" },
      { kind: "added", text: "冲" },
      { kind: "same", text: "进" },
      { kind: "added", text: "了" },
      { kind: "same", text: "城门。" },
    ]);
  });
});

describe("paragraphHunks", () => {
  const from = "第一段。\n\n第二段。\n\n第三段。\n";
  const to = "第一段。\n\n第二段改了。\n\n第三段。\n\n第四段。\n";

  it("finds one hunk per changed run of paragraphs", () => {
    const hunks = Prose.paragraphHunks(from, to);
    expect(hunks.map((h) => [h.fromText, h.toText])).toEqual([
      ["第二段。", "第二段改了。"],
      ["", "第四段。\n"],
    ]);
  });

  it("reproduces the target when every hunk is applied", () => {
    const hunks = Prose.paragraphHunks(from, to);
    const applied = [...hunks].reverse().reduce((text, hunk) => Prose.applyHunk(text, hunk), from);
    expect(applied).toBe(to);
  });

  it("applies one hunk alone", () => {
    const [first] = Prose.paragraphHunks(from, to);
    expect(Prose.applyHunk(from, first!)).toBe("第一段。\n\n第二段改了。\n\n第三段。\n");
  });
});

describe("countWords", () => {
  it.each([
    ["雨下得很急。", 5],
    ["他看了眼手表，2026年12月，system重启。", 13],
    ["# 夜雨入城\n\n**越来越近**，像鼓。\n> 引文\n- 列表", 14],
    ["", 0],
    ["圆周率是3.14，don't panic。", 7],
    ["GPT-4 和 café", 4],
    ["第12章 *林夜* `代码`", 7],
  ])("counts %j as %i", (text, expected) => {
    expect(Prose.countWords(text)).toBe(expected);
  });
});
