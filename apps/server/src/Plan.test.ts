import { describe, expect, it } from "@effect/vitest";
import type { Plan as PlanView } from "@bound/contracts";
import * as Effect from "effect/Effect";
import * as TestClock from "effect/testing/TestClock";
import { Manuscript, Writer } from "./Manuscript.ts";
import { Plan } from "./Plan.ts";
import { BookTestLayer, following } from "./testing.ts";

/** Each volume as `number title: chapters`, a chapter as its number (`-` for none) and title. */
const outline = (plan: PlanView) =>
  plan.volumes.map(
    (v) =>
      `${v.number ?? "-"} ${v.title}: ${v.chapters.map((c) => `${c.number ?? "-"}${c.title}`).join(" ")}`,
  );

const titled = (doc: string, title: string) =>
  Effect.flatMap(Manuscript, (m) =>
    m.applyChange({ doc, part: "title", base: "", text: title, author: Writer }),
  );

/** The volume a new book comes with, titled 卷一. */
const firstVolume = Effect.gen(function* () {
  const id = (yield* (yield* Plan).get()).volumes[0]!.id;
  yield* titled(id, "卷一");
  return id;
});

const chapter = (volume: string, title: string, index?: number) =>
  Effect.gen(function* () {
    const id = yield* (yield* Plan).createChapter({
      volume,
      ...(index === undefined ? {} : { index }),
    });
    yield* titled(id, title);
    return id;
  });

describe("Plan", () => {
  it.effect("a new book has one untitled volume", () =>
    Effect.gen(function* () {
      expect(outline(yield* (yield* Plan).get())).toEqual(["1 : "]);
    }).pipe(Effect.provide(BookTestLayer), Effect.scoped),
  );

  it.effect(
    "numbers chapters in order; an extra chapter (番外) takes no number, nor a volume of only extra chapters",
    () =>
      Effect.gen(function* () {
        const plan = yield* Plan;
        const one = yield* firstVolume;
        yield* chapter(one, "甲");
        const side = yield* chapter(one, "外");
        yield* chapter(one, "乙");
        yield* plan.setChapterExtra({ id: side, extra: true });
        const extras = yield* plan.createVolume({ title: "番外" });
        const late = yield* chapter(extras, "雪夜");
        yield* plan.setChapterExtra({ id: late, extra: true });
        yield* plan.createVolume({ title: "卷二" });
        yield* chapter((yield* plan.get()).volumes[2]!.id, "丙");

        expect(outline(yield* plan.get())).toEqual([
          "1 卷一: 1甲 -外 2乙",
          "- 番外: -雪夜",
          "2 卷二: 3丙",
        ]);
        yield* chapter(extras, "春日");
        expect(outline(yield* plan.get())[1]).toBe("- 番外: -雪夜 -春日");
        yield* plan.setChapterExtra({ id: late, extra: false });
        expect(outline(yield* plan.get())).toEqual([
          "1 卷一: 1甲 -外 2乙",
          "2 番外: 3雪夜 -春日",
          "3 卷二: 4丙",
        ]);
        expect((yield* plan.get()).volumes[0]!.chapters[1]).toMatchObject({
          extra: true,
          number: null,
        });
      }).pipe(Effect.provide(BookTestLayer), Effect.scoped),
  );

  it.effect("moves chapters within and across volumes, and volumes within the book", () =>
    Effect.gen(function* () {
      const plan = yield* Plan;
      const one = yield* firstVolume;
      const two = yield* plan.createVolume({ title: "卷二" });
      const ids: Record<string, string> = {};
      for (const title of ["甲", "乙", "丙"]) ids[title] = yield* chapter(one, title);

      yield* plan.moveChapter({ id: ids["丙"]!, volume: one, index: 0 });
      yield* plan.moveChapter({ id: ids["甲"]!, volume: two, index: 9 });
      expect(outline(yield* plan.get())).toEqual(["1 卷一: 1丙 2乙", "2 卷二: 3甲"]);
      yield* plan.moveVolume({ id: two, index: 0 });
      expect(outline(yield* plan.get())).toEqual(["1 卷二: 1甲", "2 卷一: 2丙 3乙"]);
      expect(
        (yield* Effect.flip(plan.moveChapter({ id: "没有", volume: one, index: 0 })))._tag,
      ).toBe("NotInPlan");
    }).pipe(Effect.provide(BookTestLayer), Effect.scoped),
  );

  it.effect(
    "deletes into the recycle bin and restores where it was, bringing a deleted volume back in its place",
    () =>
      Effect.gen(function* () {
        const plan = yield* Plan;
        const one = yield* firstVolume;
        const two = yield* plan.createVolume({ title: "卷二" });
        yield* plan.createVolume({ title: "卷三" });
        const a = yield* chapter(two, "甲");
        const b = yield* chapter(two, "乙");
        yield* chapter(two, "丙");

        expect((yield* Effect.flip(plan.deleteVolume({ id: two })))._tag).toBe("VolumeNotEmpty");
        yield* plan.deleteChapter({ id: b });
        yield* chapter(two, "丁", 1);
        expect(outline(yield* plan.get())[1]).toBe("2 卷二: 1甲 2丁 3丙");
        yield* plan.restore({ id: b });
        expect(outline(yield* plan.get())[1]).toBe("2 卷二: 1甲 2乙 3丁 4丙");

        yield* plan.deleteChapter({ id: b });
        yield* TestClock.adjust("1 second");
        for (const { id } of (yield* plan.get()).volumes[1]!.chapters)
          yield* plan.deleteChapter({ id });
        yield* plan.deleteVolume({ id: two });
        expect(outline(yield* plan.get())).toEqual(["1 卷一: ", "2 卷三: "]);
        const trash = yield* plan.trash();
        expect(trash.volumes.map((v) => v.title)).toEqual(["卷二"]);
        expect(trash.chapters.at(-1)?.title).toBe("乙");
        expect(new Set(trash.chapters.slice(0, 3).map((c) => c.title))).toEqual(
          new Set(["甲", "丁", "丙"]),
        );

        yield* plan.restore({ id: a });
        expect(outline(yield* plan.get())).toEqual(["1 卷一: ", "2 卷二: 1甲", "3 卷三: "]);
        expect((yield* Effect.flip(plan.restore({ id: a })))._tag).toBe("NotInPlan");
        expect(one).toBeDefined();
      }).pipe(Effect.provide(BookTestLayer), Effect.scoped),
  );

  it.effect(
    "watching sends the whole plan, one chapter after its text changes, and the whole plan after a move",
    () =>
      Effect.gen(function* () {
        const plan = yield* Plan;
        const manuscript = yield* Manuscript;
        const volume = yield* firstVolume;
        const a = yield* plan.createChapter({ volume });
        const b = yield* plan.createChapter({ volume });
        const next = yield* following(plan.watch());
        expect(yield* next).toMatchObject({ _tag: "Full", plan: { words: 0 } });

        yield* manuscript.applyChange({
          doc: b,
          part: "text",
          base: "",
          text: "雨下得很急。",
          author: Writer,
        });
        expect(yield* next).toEqual({
          _tag: "Chapter",
          chapter: { id: b, number: 2, title: "", extra: false, words: 5 },
          words: 5,
        });
        yield* manuscript.applyChange({
          doc: b,
          part: "outline",
          base: "",
          text: "入城。",
          author: Writer,
        });
        yield* plan.moveChapter({ id: b, volume, index: 0 });
        const moved = yield* next;
        expect(moved._tag === "Full" && moved.plan.volumes[0]!.chapters.map((c) => c.id)).toEqual([
          b,
          a,
        ]);
      }).pipe(Effect.provide(BookTestLayer), Effect.scoped),
  );

  it.effect(
    "watching a volume's outlines sends every chapter's outline now and after one changes",
    () =>
      Effect.gen(function* () {
        const plan = yield* Plan;
        const manuscript = yield* Manuscript;
        const volume = yield* firstVolume;
        const a = yield* chapter(volume, "甲");
        const b = yield* chapter(volume, "乙");
        const other = yield* chapter(yield* plan.createVolume({ title: "卷二" }), "丙");
        yield* manuscript.applyChange({
          doc: a,
          part: "outline",
          base: "",
          text: "进城。",
          author: Writer,
        });

        const next = yield* following(plan.watchOutlines({ volume }));
        expect(yield* next).toEqual([
          { id: a, outline: "进城。" },
          { id: b, outline: "" },
        ]);
        yield* manuscript.applyChange({
          doc: other,
          part: "outline",
          base: "",
          text: "别处。",
          author: Writer,
        });
        yield* manuscript.applyChange({
          doc: b,
          part: "outline",
          base: "",
          text: "夜宿。",
          author: Writer,
        });
        expect(yield* next).toEqual([
          { id: a, outline: "进城。" },
          { id: b, outline: "夜宿。" },
        ]);
        expect((yield* Effect.flip(plan.outlines({ volume: "没有" })))._tag).toBe("NotInPlan");
      }).pipe(Effect.provide(BookTestLayer), Effect.scoped),
  );
});
