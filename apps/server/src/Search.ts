import { SYNOPSIS, type SearchHit, TextPart } from "@bound/contracts";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Schema from "effect/Schema";
import * as SqlClient from "effect/sql/SqlClient";
import { Lore } from "./Lore.ts";
import { Plan } from "./Plan.ts";
import * as Rows from "./Rows.ts";

const MAX_HITS = 500;
const SNIPPET_AROUND = 30;
const PART_ORDER: ReadonlyArray<TextPart> = ["title", "outline", "text"];

const snippet = (line: string, column: number, length: number) => {
  const start = Math.max(0, column - SNIPPET_AROUND);
  const end = Math.min(line.length, column + length + SNIPPET_AROUND);
  return `${start > 0 ? "…" : ""}${line.slice(start, end)}${end < line.length ? "…" : ""}`;
};

function findIn(
  text: string,
  query: string,
  at: { doc: string; part: TextPart },
  hits: SearchHit[],
) {
  const needle = query.toLowerCase();
  text.split("\n").forEach((line, n) => {
    const haystack = line.toLowerCase();
    for (
      let i = haystack.indexOf(needle);
      i !== -1 && hits.length < MAX_HITS;
      i = haystack.indexOf(needle, i + needle.length)
    ) {
      hits.push({ ...at, line: n, column: i, snippet: snippet(line, i, needle.length) });
    }
  });
}

/** `%`, `_` and the escape itself match literally in a LIKE pattern. */
const likeLiteral = (text: string) => text.replace(/[\\%_]/g, (c) => `\\${c}`);

const make = Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;
  const plan = yield* Plan;
  const lore = yield* Lore;

  const containing = Rows.by(
    Schema.Struct({ doc: Schema.String, part: TextPart, body: Schema.String }),
    (pattern) => sql`SELECT doc, part, body FROM texts WHERE body LIKE ${pattern} ESCAPE '\\'`,
  );

  /** Searches the synopsis, every volume and chapter (title, outline, text) and the lore, in that order. Not the recycle bin. */
  const search = Effect.fn("Search.search")(function* (query: string) {
    const hits: SearchHit[] = [];
    if (query.trim() === "") return hits;
    const { volumes } = yield* plan.get();
    const order = [
      SYNOPSIS,
      ...volumes.flatMap((v) => [v.id, ...v.chapters.map((c) => c.id)]),
      ...(yield* lore.list()).map((e) => e.id),
    ];
    const rank = new Map(order.map((doc, i) => [doc, i]));
    const rows = yield* containing(`%${likeLiteral(query)}%`);
    const found = rows
      .filter((row) => rank.has(row.doc))
      .sort(
        (a, b) =>
          rank.get(a.doc)! - rank.get(b.doc)! ||
          PART_ORDER.indexOf(a.part) - PART_ORDER.indexOf(b.part),
      );
    for (const row of found) {
      findIn(row.body, query, { doc: row.doc, part: row.part }, hits);
      if (hits.length >= MAX_HITS) break;
    }
    return hits;
  });

  return { search };
});

/** Full-text search over the book, scanning its texts. */
export class Search extends Context.Service<Search, Effect.Success<typeof make>>()("bound/Search") {
  static readonly layer = Layer.effect(Search, make);
}
