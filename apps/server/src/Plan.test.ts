import { describe, expect, it } from "@effect/vitest";
import type { Plan as PlanView } from "@bunsho/contracts";
import * as Effect from "effect/Effect";
import * as TestClock from "effect/testing/TestClock";
import { Manuscript, Writer } from "./Manuscript.ts";
import { Plan } from "./Plan.ts";
import { BookTestLayer, following } from "./testing.ts";

/** Each volume as `title: chapter titles`, with numbers. */
const outline = (plan: PlanView) =>
  plan.volumes.map((v) => `${v.number ?? "番外"} ${v.title}: ${v.chapters.map((c) => `${c.number ?? "-"}${c.title}`).join(" ")}`);

const titled = (doc: string, title: string) =>
  Effect.flatMap(Manuscript, (m) => m.applyChange({ doc, part: "title", base: "", text: title, author: Writer }));

describe("Plan", () => {
  it.effect("numbers volumes and chapters in order; an extra volume takes no numbers", () =>
    Effect.gen(function* () {
      const plan = yield* Plan;
      const one = yield* plan.createVolume({ title: "卷一" });
      const extra = yield* plan.createVolume({ title: "番外", extra: true });
      const two = yield* plan.createVolume({ title: "卷二" });
      for (const [volume, title] of [[one, "甲"], [one, "乙"], [extra, "外"], [two, "丙"]] as const) {
        yield* titled(yield* plan.createChapter({ volume }), title);
      }
      const first = yield* plan.createChapter({ volume: one, index: 0 });
      yield* titled(first, "序");

      expect(outline(yield* plan.get())).toEqual(["1 卷一: 1序 2甲 3乙", "番外 番外: -外", "2 卷二: 4丙"]);
      yield* plan.setVolumeExtra({ id: extra, extra: false });
      expect(outline(yield* plan.get())).toEqual(["1 卷一: 1序 2甲 3乙", "2 番外: 4外", "3 卷二: 5丙"]);
    }).pipe(Effect.provide(BookTestLayer), Effect.scoped),
  );

  it.effect("moves chapters within and across volumes, and volumes within the book", () =>
    Effect.gen(function* () {
      const plan = yield* Plan;
      const one = yield* plan.createVolume({ title: "卷一" });
      const two = yield* plan.createVolume({ title: "卷二" });
      const ids: Record<string, string> = {};
      for (const title of ["甲", "乙", "丙"]) {
        ids[title] = yield* plan.createChapter({ volume: one });
        yield* titled(ids[title]!, title);
      }

      yield* plan.moveChapter({ id: ids["丙"]!, volume: one, index: 0 });
      yield* plan.moveChapter({ id: ids["甲"]!, volume: two, index: 9 });
      expect(outline(yield* plan.get())).toEqual(["1 卷一: 1丙 2乙", "2 卷二: 3甲"]);
      yield* plan.moveVolume({ id: two, index: 0 });
      expect(outline(yield* plan.get())).toEqual(["1 卷二: 1甲", "2 卷一: 2丙 3乙"]);
      expect((yield* Effect.flip(plan.moveChapter({ id: "没有", volume: one, index: 0 })))._tag).toBe("NotInPlan");
    }).pipe(Effect.provide(BookTestLayer), Effect.scoped),
  );

  it.effect("deletes into the recycle bin and restores at the end of the volume, bringing a deleted volume back", () =>
    Effect.gen(function* () {
      const plan = yield* Plan;
      const one = yield* plan.createVolume({ title: "卷一" });
      const two = yield* plan.createVolume({ title: "卷二" });
      const a = yield* plan.createChapter({ volume: one });
      yield* titled(a, "甲");
      const b = yield* plan.createChapter({ volume: one });
      yield* titled(b, "乙");

      expect((yield* Effect.flip(plan.deleteVolume({ id: one })))._tag).toBe("VolumeNotEmpty");
      yield* plan.deleteChapter({ id: a });
      yield* TestClock.adjust("1 second");
      yield* plan.deleteChapter({ id: b });
      yield* plan.deleteVolume({ id: one });
      expect(outline(yield* plan.get())).toEqual(["1 卷二: "]);
      const trash = yield* plan.trash();
      expect(trash.volumes.map((v) => v.title)).toEqual(["卷一"]);
      expect(trash.chapters.map((c) => c.title)).toEqual(["乙", "甲"]);

      yield* plan.restore({ id: a });
      expect(outline(yield* plan.get())).toEqual(["1 卷二: ", "2 卷一: 1甲"]);
      yield* plan.restore({ id: b });
      expect(outline(yield* plan.get())).toEqual(["1 卷二: ", "2 卷一: 1甲 2乙"]);
      expect(yield* plan.trash()).toEqual({ volumes: [], chapters: [], lore: [] });
      expect((yield* Effect.flip(plan.restore({ id: a })))._tag).toBe("NotInPlan");
      expect(two).toBeDefined();
    }).pipe(Effect.provide(BookTestLayer), Effect.scoped),
  );

  it.effect("watching sends the whole plan, one chapter after its text changes, and the whole plan after a move", () =>
    Effect.gen(function* () {
      const plan = yield* Plan;
      const manuscript = yield* Manuscript;
      const volume = yield* plan.createVolume({ title: "卷一" });
      const a = yield* plan.createChapter({ volume });
      const b = yield* plan.createChapter({ volume });
      const next = yield* following(plan.watch());
      expect(yield* next).toMatchObject({ _tag: "Full", plan: { words: 0 } });

      yield* manuscript.applyChange({ doc: b, part: "text", base: "", text: "雨下得很急。", author: Writer });
      expect(yield* next).toEqual({ _tag: "Chapter", chapter: { id: b, number: 2, title: "", words: 5 }, words: 5 });
      yield* manuscript.applyChange({ doc: b, part: "outline", base: "", text: "入城。", author: Writer });
      yield* plan.moveChapter({ id: b, volume, index: 0 });
      const moved = yield* next;
      expect(moved._tag === "Full" && moved.plan.volumes[0]!.chapters.map((c) => c.id)).toEqual([b, a]);
    }).pipe(Effect.provide(BookTestLayer), Effect.scoped),
  );
});
