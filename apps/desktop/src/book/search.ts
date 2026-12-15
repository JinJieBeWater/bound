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

/** The hits in the text of chapters, by chapter in book order: what the sidebar lists. */
export function hitsByChapter(plan: Plan, hits: ReadonlyArray<SearchHit>) {
  const groups: Array<{ chapter: string; label: string; hits: SearchHit[] }> = [];
  for (const hit of hits) {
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
