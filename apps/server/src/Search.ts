import type { DocumentPart, SearchHit } from "@bunsho/contracts";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Path from "effect/Path";
import { CurrentBook } from "./Book.ts";
import * as BookLayout from "./BookLayout.ts";

const MAX_HITS = 500;
const SNIPPET_AROUND = 30;

const snippet = (line: string, column: number, length: number) => {
  const start = Math.max(0, column - SNIPPET_AROUND);
  const end = Math.min(line.length, column + length + SNIPPET_AROUND);
  return `${start > 0 ? "…" : ""}${line.slice(start, end)}${end < line.length ? "…" : ""}`;
};

function findIn(text: string, query: string, at: { path: string; part: DocumentPart }, hits: SearchHit[]) {
  const needle = query.toLowerCase();
  text.split("\n").forEach((line, n) => {
    const haystack = line.toLowerCase();
    for (let i = haystack.indexOf(needle); i !== -1 && hits.length < MAX_HITS; i = haystack.indexOf(needle, i + needle.length)) {
      hits.push({ ...at, line: n, column: i, snippet: snippet(line, i, needle.length) });
    }
  });
}

const make = Effect.gen(function* () {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const current = yield* CurrentBook;

  /** The book's Markdown files, sorted; hidden folders (`.git`, `.novel`) are not walked. */
  const markdownFiles = (dir: string) =>
    Effect.gen(function* () {
      const files: string[] = [];
      for (const entry of yield* fs.readDirectory(dir)) {
        if (entry.startsWith(".")) continue;
        const info = yield* fs.stat(path.join(dir, entry));
        if (info.type === "Directory") {
          const nested = yield* fs.readDirectory(path.join(dir, entry), { recursive: true });
          files.push(...nested.filter((e) => e.endsWith(".md")).map((e) => `${entry}/${e}`));
        } else if (entry.endsWith(".md")) {
          files.push(entry);
        }
      }
      return files.sort();
    });

  /** Searches every chapter (body and outline), outline and note of the book, in memory. */
  const search = (query: string) =>
    Effect.gen(function* () {
      const { dir } = yield* current.get;
      const hits: SearchHit[] = [];
      if (query.trim() === "") return hits;
      for (const file of yield* markdownFiles(dir)) {
        const raw = yield* fs.readFileString(path.join(dir, file));
        if (file.startsWith(`${BookLayout.CHAPTERS_DIR}/`)) {
          const chapter = BookLayout.parseChapter(raw);
          findIn(chapter.outline, query, { path: file, part: "outline" }, hits);
          findIn(chapter.body, query, { path: file, part: "body" }, hits);
        } else {
          findIn(BookLayout.normalize(raw), query, { path: file, part: "whole" }, hits);
        }
        if (hits.length >= MAX_HITS) break;
      }
      return hits;
    }).pipe(Effect.orDie);

  return { search };
});

/** Full-text search over the whole book. */
export class Search extends Context.Service<Search, Effect.Success<typeof make>>()("bunsho/Search") {
  static readonly layer = Layer.effect(Search, make);
}
