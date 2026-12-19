import { describe, expect, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as SqlClient from "effect/sql/SqlClient";
import { Manuscript, Writer } from "./Manuscript.ts";
import { addChapter, BookTestLayer, following } from "./testing.ts";

const agent = { _tag: "Agent", agent: "claude" } as const;

const words = (id: string) =>
  Effect.flatMap(SqlClient.SqlClient, (sql) =>
    Effect.map(
      sql<{ words: number }>`SELECT words FROM chapters WHERE id = ${id}`,
      (r) => r[0]?.words,
    ),
  );

describe("Manuscript", () => {
  it.effect(
    "merges an edit made on an older text with what was written since, sentence by sentence",
    () =>
      Effect.gen(function* () {
        const manuscript = yield* Manuscript;
        const doc = yield* addChapter("夜雨");
        const base = "雨下得很急。街上没有人。城门已经关了。\n";
        yield* manuscript.applyChange({ doc, part: "text", base: "", text: base, author: Writer });
        yield* manuscript.applyChange({
          doc,
          part: "text",
          base,
          text: "雨下得很急。街上没有人。城门早已关了。\n",
          author: Writer,
        });

        const result = yield* manuscript.applyChange({
          doc,
          part: "text",
          base,
          text: "雨下得很大。街上没有人。城门已经关了。\n",
          author: agent,
        });

        expect(result).toEqual({ _tag: "Saved", text: "雨下得很大。街上没有人。城门早已关了。\n" });
        expect(yield* manuscript.read({ doc, part: "text" })).toBe(
          "雨下得很大。街上没有人。城门早已关了。\n",
        );
        expect(yield* words(doc)).toBe(16);
      }).pipe(Effect.provide(BookTestLayer), Effect.scoped),
  );

  it.effect(
    "the writer wins a clash on one sentence; an agent's clashing change is stale and writes nothing",
    () =>
      Effect.gen(function* () {
        const manuscript = yield* Manuscript;
        const doc = yield* addChapter();
        yield* manuscript.applyChange({
          doc,
          part: "outline",
          base: "",
          text: "入城。",
          author: Writer,
        });
        yield* manuscript.applyChange({
          doc,
          part: "outline",
          base: "入城。",
          text: "夜里入城。",
          author: Writer,
        });

        expect(
          yield* manuscript.applyChange({
            doc,
            part: "outline",
            base: "入城。",
            text: "雨中入城。",
            author: agent,
          }),
        ).toEqual({ _tag: "Stale" });
        expect(yield* manuscript.read({ doc, part: "outline" })).toBe("夜里入城。");
        expect(
          yield* manuscript.applyChange({
            doc,
            part: "outline",
            base: "入城。",
            text: "清晨入城。",
            author: Writer,
          }),
        ).toEqual({
          _tag: "Saved",
          text: "清晨入城。",
        });
      }).pipe(Effect.provide(BookTestLayer), Effect.scoped),
  );

  it.effect(
    "refuses a document that does not exist, a part it does not have, and one in the recycle bin",
    () =>
      Effect.gen(function* () {
        const sql = yield* SqlClient.SqlClient;
        const manuscript = yield* Manuscript;
        const doc = yield* addChapter("夜雨");
        const write = (ref: { doc: string; part: "title" | "outline" | "text" }) =>
          Effect.flip(manuscript.applyChange({ ...ref, base: "", text: "x", author: Writer }));

        expect((yield* write({ doc: "没有", part: "text" }))._tag).toBe("NoSuchDocument");
        expect((yield* write({ doc: "synopsis", part: "title" }))._tag).toBe("NoSuchDocument");
        yield* sql`UPDATE chapters SET deleted_at = '2026-12-15' WHERE id = ${doc}`;
        expect((yield* write({ doc, part: "text" }))._tag).toBe("NoSuchDocument");
        expect(yield* manuscript.read({ doc, part: "title" })).toBe("夜雨");
        yield* manuscript.applyChange({
          doc: "synopsis",
          part: "text",
          base: "",
          text: "总纲。",
          author: Writer,
        });
        expect(yield* manuscript.read({ doc: "synopsis", part: "text" })).toBe("总纲。");
      }).pipe(Effect.provide(BookTestLayer), Effect.scoped),
  );

  it.effect("streams a text: now, then after each write to it and only to it", () =>
    Effect.gen(function* () {
      const manuscript = yield* Manuscript;
      const doc = yield* addChapter();
      const next = yield* following(manuscript.watch({ doc, part: "text" }));
      expect(yield* next).toBe("");
      yield* manuscript.applyChange({ doc, part: "title", base: "", text: "夜雨", author: Writer });
      yield* manuscript.applyChange({ doc, part: "text", base: "", text: "雨。", author: Writer });
      expect(yield* next).toBe("雨。");
      yield* manuscript.applyChange({
        doc,
        part: "text",
        base: "雨。",
        text: "雨停了。",
        author: Writer,
      });
      expect(yield* next).toBe("雨停了。");
    }).pipe(Effect.provide(BookTestLayer), Effect.scoped),
  );
});
