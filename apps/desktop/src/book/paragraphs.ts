import { defineSchema, type RichNodeJSON } from "nsh/base";

// The editor holds a text as paragraphs, one per line: an empty line is an empty paragraph. The book stores the text.

/** Paragraphs of plain text: no marks, headings or lists. */
export const schema = defineSchema({ nodes: { doc: { content: "paragraph+" }, paragraph: { content: "text*" }, text: {} }, marks: {} });

export const docOf = (text: string): RichNodeJSON => ({
  type: "doc",
  content: text.split("\n").map((line) => (line === "" ? { type: "paragraph" } : { type: "paragraph", content: [{ type: "text", text: line }] })),
});

export const textOf = (doc: RichNodeJSON): string =>
  (doc.content ?? []).map((paragraph) => (paragraph.content ?? []).map((node) => node.text ?? "").join("")).join("\n");

/** The editor's position of `offset` in the text: a paragraph opens and closes around its line, one position each. */
export function positionOf(text: string, offset: number): number {
  let position = 0;
  let left = offset;
  for (const line of text.split("\n")) {
    if (left <= line.length) return position + 1 + left;
    left -= line.length + 1;
    position += line.length + 2;
  }
  return Math.max(1, position - 1);
}

/** The offset in the text of the editor's `position`. */
export function offsetOf(text: string, position: number): number {
  let start = 1;
  let offset = 0;
  for (const line of text.split("\n")) {
    if (position <= start + line.length) return offset + Math.max(0, position - start);
    offset += line.length + 1;
    start += line.length + 2;
  }
  return text.length;
}
