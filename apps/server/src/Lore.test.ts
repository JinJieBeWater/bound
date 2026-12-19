import { describe, expect, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as SqlClient from "effect/sql/SqlClient";
import { Lore } from "./Lore.ts";
import { Manuscript, Writer } from "./Manuscript.ts";
import { Plan } from "./Plan.ts";
import { BookTestLayer, following } from "./testing.ts";

const lore = Effect.gen(function* () {
  const service = yield* Lore;
  yield* service.create({ name: "林夜", category: "人物", aliases: ["小夜", "林公子"] });
  yield* service.create({ name: "林", category: "人物", aliases: ["老林"] });
  yield* service.create({ name: "青云宗", category: "势力/宗门" });
  yield* service.create({ name: "灵感", category: "" });
  return service;
});

describe("Lore", () => {
  it.effect("lists entries by category and name, with their aliases", () =>
    Effect.gen(function* () {
      const entries = yield* (yield* lore).list();
      expect(entries.map(({ id: _, ...e }) => e)).toEqual([
        { name: "灵感", category: "", aliases: [] },
        { name: "林", category: "人物", aliases: ["老林"] },
        { name: "林夜", category: "人物", aliases: ["小夜", "林公子"] },
        { name: "青云宗", category: "势力/宗门", aliases: [] },
      ]);
    }).pipe(Effect.provide(BookTestLayer), Effect.scoped),
  );

  it.effect.each([
    ["林夜推开门。", ["林夜"]],
    ["林夜和林说话。", ["林夜", "林"]],
    ["小夜回了青云宗", ["青云宗", "林夜"]],
    ["老林叹气", ["林"]],
    ["雨下得很急", []],
    ["  ", []],
  ] as const)("finds what %j names", ([text, names]) =>
    Effect.gen(function* () {
      const found = yield* (yield* lore).find(text);
      expect(found.map((e) => e.name)).toEqual(names);
    }).pipe(Effect.provide(BookTestLayer), Effect.scoped),
  );

  it.effect(
    "renames through the text, changes category and aliases, and goes to the recycle bin and back",
    () =>
      Effect.gen(function* () {
        const service = yield* Lore;
        const plan = yield* Plan;
        const id = yield* service.create({ name: "陆沉", category: "人物" });
        const next = yield* following(service.watch());
        expect((yield* next).map((e) => e.name)).toEqual(["陆沉"]);

        yield* (yield* Manuscript).applyChange({
          doc: id,
          part: "title",
          base: "陆沉",
          text: "陆沉舟",
          author: Writer,
        });
        expect((yield* next).map((e) => e.name)).toEqual(["陆沉舟"]);
        yield* service.setInfo({ id, category: "人物/主角", aliases: ["阿沉"] });
        expect(yield* next).toEqual([
          { id, name: "陆沉舟", category: "人物/主角", aliases: ["阿沉"] },
        ]);

        yield* service.delete({ id });
        expect(yield* next).toEqual([]);
        expect((yield* plan.trash()).lore).toMatchObject([
          { id, name: "陆沉舟", category: "人物/主角" },
        ]);
        expect(yield* service.find("阿沉来了")).toEqual([]);
        yield* plan.restore({ id });
        expect((yield* next).map((e) => e.name)).toEqual(["陆沉舟"]);
        expect(
          (yield* Effect.flip(service.setInfo({ id: "没有", category: "", aliases: [] })))._tag,
        ).toBe("NotInPlan");
      }).pipe(Effect.provide(BookTestLayer), Effect.scoped),
  );

  it.effect("refuses to read entries whose stored aliases are not a list of names", () =>
    Effect.gen(function* () {
      const service = yield* Lore;
      const id = yield* service.create({ name: "陆沉", category: "人物" });
      yield* (yield* SqlClient.SqlClient)`UPDATE lore SET aliases = '{"broken"' WHERE id = ${id}`;
      expect((yield* Effect.flip(service.list()))._tag).toBe("SchemaError");
    }).pipe(Effect.provide(BookTestLayer), Effect.scoped),
  );
});
