import { expect, test } from "nsh/test";
import { createRichEditor } from "nsh/base";
import { docOf, markedParagraphs, offsetOf, positionOf, schema, textOf } from "./paragraphs.ts";

const samples = [
  "",
  "雨是从黄昏开始下的。",
  "雨。\n\n夜里。",
  "雨。\n\n\n\n夜里。",
  "\n\n雨。\n夜里。\n\n",
  "  \n\t\n 雨 。 \n　",
  `${"长".repeat(20000)}\n${"段".repeat(5000)}`,
];

test("a text goes to paragraphs, a line each, and back the same to the character", () => {
  for (const text of samples) expect(textOf(docOf(text))).toBe(text);
  expect(docOf("雨。\n\n夜里")).toEqual({
    type: "doc",
    content: [
      { type: "paragraph", content: [{ type: "text", text: "雨。" }] },
      { type: "paragraph" },
      { type: "paragraph", content: [{ type: "text", text: "夜里" }] },
    ],
  });
});

test("the editor keeps every sample as it was given", () => {
  for (const text of samples) {
    const editor = createRichEditor({ schema, plugins: [], doc: docOf(text) });
    expect(textOf(editor.doc)).toBe(text);
    editor.dispose();
  }
});

test("an offset in the text is a position in the paragraphs, and back", () => {
  const text = "雨。\n\n夜里。";
  // The first paragraph's text starts at 1; each paragraph takes its length and two (its open and close).
  expect(positionOf(text, 0)).toBe(1);
  expect(positionOf(text, 2)).toBe(3);
  expect(positionOf(text, 3)).toBe(5);
  expect(positionOf(text, 4)).toBe(7);
  expect(positionOf(text, 7)).toBe(10);
  for (let offset = 0; offset <= text.length; offset++)
    expect(offsetOf(text, positionOf(text, offset))).toBe(offset);
});

test("a compared text splits into paragraphs at its line breaks, a change over one going on in the next", () => {
  expect(
    markedParagraphs([
      { kind: "same", text: "雨。\n夜" },
      { kind: "added", text: "里\n\n灯" },
      { kind: "removed", text: "火" },
    ]),
  ).toEqual([
    [{ kind: "same", text: "雨。" }],
    [
      { kind: "same", text: "夜" },
      { kind: "added", text: "里" },
    ],
    [],
    [
      { kind: "added", text: "灯" },
      { kind: "removed", text: "火" },
    ],
  ]);
});
