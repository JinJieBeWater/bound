import type { LoreEntry, Plan, SearchHit } from "@bunsho/contracts";
import { SYNOPSIS } from "@bunsho/contracts";
import { chapterLabel, volumeLabel } from "./format.ts";

/** Where a hit is, as the writer names it: 第十三章 告示, 第一卷 · 入城, 总纲, a lore entry's name. */
export function placeOf(plan: Plan, lore: ReadonlyArray<LoreEntry>, doc: string): { kind: "chapter" | "home" | "lore"; label: string } {
  if (doc === SYNOPSIS) return { kind: "home", label: "总纲" };
  for (const volume of plan.volumes) {
    if (volume.id === doc) return { kind: "home", label: volumeLabel(volume) };
    const chapter = volume.chapters.find((c) => c.id === doc);
    if (chapter) return { kind: "chapter", label: chapterLabel(chapter) };
  }
  const entry = lore.find((e) => e.id === doc);
  return { kind: "lore", label: entry?.name || "设定" };
}

/** The hits in the book's order: by chapter, then where in it; hits outside chapters after them, as they came. */
export function byChapterOrder(plan: Plan, hits: ReadonlyArray<SearchHit>): SearchHit[] {
  const order = new Map(plan.volumes.flatMap((v) => v.chapters).map((c, i) => [c.id, i]));
  const rank = (hit: SearchHit) => order.get(hit.doc) ?? Infinity;
  return [...hits].sort((a, b) => rank(a) - rank(b) || (rank(a) === Infinity ? 0 : a.line - b.line || a.column - b.column));
}

/** The hits in the text of chapters, by chapter in book order: what the sidebar lists. */
export function hitsByChapter(plan: Plan, hits: ReadonlyArray<SearchHit>) {
  const groups: Array<{ chapter: string; label: string; hits: SearchHit[] }> = [];
  for (const hit of byChapterOrder(plan, hits)) {
    if (hit.part !== "text") continue;
    const place = placeOf(plan, [], hit.doc);
    if (place.kind !== "chapter") continue;
    const group = groups.find((g) => g.chapter === hit.doc);
    if (group) group.hits.push(hit);
    else groups.push({ chapter: hit.doc, label: place.label, hits: [hit] });
  }
  return groups;
}

/** The offset of line `line`, column `column` in `text` (UTF-16, as search counts). */
export const offsetOf = (text: string, line: number, column: number) =>
  text.split("\n").slice(0, line).reduce((n, l) => n + l.length + 1, 0) + column;

/** A snippet split into the words that match `query` (ignoring case, as search does) and the text between. */
export function markHits(snippet: string, query: string): Array<{ text: string; hit: boolean }> {
  const needle = query.trim().toLowerCase();
  if (needle === "") return [{ text: snippet, hit: false }];
  const haystack = snippet.toLowerCase();
  const out: Array<{ text: string; hit: boolean }> = [];
  let from = 0;
  for (let at = haystack.indexOf(needle); at !== -1; at = haystack.indexOf(needle, at + needle.length)) {
    if (at > from) out.push({ text: snippet.slice(from, at), hit: false });
    out.push({ text: snippet.slice(at, at + needle.length), hit: true });
    from = at + needle.length;
  }
  if (from < snippet.length) out.push({ text: snippet.slice(from), hit: false });
  return out;
}
