import { describe, expect, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import { Drafts } from "./Drafts.ts";
import { History } from "./History.ts";
import { Lore } from "./Lore.ts";
import { Manuscript, Writer } from "./Manuscript.ts";
import { Plan } from "./Plan.ts";
import { addChapter, BookTestLayer } from "./testing.ts";

const text = (doc: string) => Effect.flatMap(Manuscript, (m) => m.read({ doc, part: "text" }));
const save = (doc: string, base: string, next: string) =>
  Effect.flatMap(Manuscript, (m) =>
    m.applyChange({ doc, part: "text", base, text: next, author: Writer }),
  );

/** A draft by claude with the edits given, submitted. */
const drafted = (
  build: (drafts: Effect.Success<typeof Drafts>, id: string) => Effect.Effect<void, unknown>,
) =>
  Effect.gen(function* () {
    const drafts = yield* Drafts;
    const id = yield* drafts.create({ agent: "claude", task: "校对" });
    yield* build(drafts, id);
    yield* drafts.submit({ draft: id });
    return id;
  });

describe("Drafts", () => {
  it.effect(
    "an accepted edit merges with what the writer wrote since; it is the agent's own version",
    () =>
      Effect.gen(function* () {
        const drafts = yield* Drafts;
        const doc = yield* addChapter("夜雨");
        yield* save(doc, "", "雨下得很急。\n\n城门已经关了。\n");
        const id = yield* drafted((d, draft) =>
          Effect.all([
            d.edit({ draft, doc, part: "text", old: "很急", new: "很大" }),
            d.edit({ draft, doc, part: "text", old: "已经", new: "早已" }),
          ]),
        );
        yield* save(
          doc,
          "雨下得很急。\n\n城门已经关了。\n",
          "雨下得很急。\n\n城门已经关了。\n\n他站在檐下。\n",
        );

        const review = yield* drafts.review(id);
        expect(review.changes.map((c) => (c._tag === "Edit" ? c.hunk.toText : c._tag))).toEqual([
          "雨下得很大。",
          "城门早已关了。",
        ]);
        const half = yield* drafts.accept({ draft: id, change: review.changes[0]!.id });
        expect(half.draft.closed).toBe(false);
        expect(yield* text(doc)).toBe("雨下得很大。\n\n城门已经关了。\n\n他站在檐下。\n");
        const after = yield* drafts.accept({ draft: id, change: review.changes[1]!.id });

        expect(yield* text(doc)).toBe("雨下得很大。\n\n城门早已关了。\n\n他站在檐下。\n");
        expect(after.draft.closed).toBe(true);
        expect(yield* drafts.list()).toEqual([]);
        expect((yield* (yield* History).versions({ doc })).map((v) => v.author)).toEqual([
          "claude",
          null,
        ]);
      }).pipe(Effect.provide(BookTestLayer), Effect.scoped),
  );

  it.effect(
    "a change to a sentence the writer rewrote since goes stale and leaves the writer's words",
    () =>
      Effect.gen(function* () {
        const drafts = yield* Drafts;
        const doc = yield* addChapter();
        yield* save(doc, "", "雨下得很急。\n");
        const id = yield* drafted((d, draft) =>
          d.edit({ draft, doc, part: "text", old: "很急", new: "很大" }),
        );
        yield* save(doc, "雨下得很急。\n", "雨下得很猛。\n");

        const review = yield* drafts.accept({ draft: id, change: "1#0" });
        expect(review.changes.map((c) => c.state)).toEqual(["stale"]);
        expect(yield* text(doc)).toBe("雨下得很猛。\n");
      }).pipe(Effect.provide(BookTestLayer), Effect.scoped),
  );

  it.effect(
    "a new chapter goes after its anchor, or to the end of the anchor's volume once the anchor is deleted",
    () =>
      Effect.gen(function* () {
        const drafts = yield* Drafts;
        const plan = yield* Plan;
        const a = yield* addChapter("甲");
        const b = yield* addChapter("乙");
        const id = yield* drafted((d, draft) =>
          Effect.all([
            d.proposeChapter({ draft, after: a, title: "甲之后", outline: "", text: "新的一章。" }),
            d.proposeChapter({ draft, after: b, title: "乙之后", outline: "大纲", text: "" }),
          ]),
        );
        const titles = Effect.map(plan.get(), (p) =>
          p.volumes.flatMap((v) => v.chapters.map((c) => c.title)),
        );
        expect(yield* titles).toEqual(["甲", "乙"]);

        yield* drafts.accept({ draft: id, change: "1" });
        expect(yield* titles).toEqual(["甲", "甲之后", "乙"]);
        yield* plan.deleteChapter({ id: b });
        yield* addChapter("丙");
        yield* drafts.accept({ draft: id, change: "2" });
        expect(yield* titles).toEqual(["甲", "甲之后", "丙", "乙之后"]);
        const added = (yield* plan.get()).volumes[0]!.chapters[1]!;
        expect(added.words).toBe(4);
        expect(
          (yield* Effect.flip(
            drafts.proposeChapter({ draft: id, after: a, title: "", outline: "", text: "" }),
          ))._tag,
        ).toBe("DraftSubmitted");
      }).pipe(Effect.provide(BookTestLayer), Effect.scoped),
  );

  it.effect(
    "new chapters proposed after the same chapter keep their order when accepted one by one",
    () =>
      Effect.gen(function* () {
        const drafts = yield* Drafts;
        const plan = yield* Plan;
        const a = yield* addChapter("甲");
        yield* addChapter("乙");
        const id = yield* drafted((d, draft) =>
          Effect.all(
            ["一", "二", "三"].map((title) =>
              d.proposeChapter({ draft, after: a, title, outline: "", text: "" }),
            ),
            { discard: true },
          ),
        );
        for (const change of ["1", "2", "3"]) yield* drafts.accept({ draft: id, change });
        expect((yield* plan.get()).volumes.flatMap((v) => v.chapters.map((c) => c.title))).toEqual([
          "甲",
          "一",
          "二",
          "三",
          "乙",
        ]);
      }).pipe(Effect.provide(BookTestLayer), Effect.scoped),
  );

  it.effect("a new lore entry appears only when accepted; a rejected one never does", () =>
    Effect.gen(function* () {
      const drafts = yield* Drafts;
      const lore = yield* Lore;
      const id = yield* drafted((d, draft) =>
        Effect.all([
          d.proposeLore({
            draft,
            name: "陆沉",
            category: "人物",
            aliases: ["阿沉"],
            text: "主角。",
          }),
          d.proposeLore({ draft, name: "雨城", category: "地点", aliases: [], text: "" }),
        ]),
      );
      expect(yield* lore.list()).toEqual([]);
      yield* drafts.accept({ draft: id, change: "1" });
      const review = yield* drafts.reject({ draft: id, change: "2" });
      expect(review.draft.closed).toBe(true);
      const [entry] = yield* lore.list();
      expect(entry).toMatchObject({ name: "陆沉", category: "人物", aliases: ["阿沉"] });
      expect(yield* text(entry!.id)).toBe("主角。");
    }).pipe(Effect.provide(BookTestLayer), Effect.scoped),
  );

  it.effect(
    "an agent edits its own version of a text until it submits; an edit must name its text exactly once",
    () =>
      Effect.gen(function* () {
        const drafts = yield* Drafts;
        const doc = yield* addChapter();
        yield* save(doc, "", "雨。雨。风。");
        const draft = yield* drafts.create({ agent: "claude", task: "改" });
        const edit = (old: string, next: string) =>
          drafts.edit({ draft, doc, part: "text", old, new: next });

        expect(yield* Effect.flip(edit("雨。", "x"))).toMatchObject({
          _tag: "EditNotApplicable",
          reason: "要替换的原文出现了 2 次：多带一些上下文",
        });
        expect(yield* Effect.flip(edit("雪", "x"))).toMatchObject({
          _tag: "EditNotApplicable",
          reason: "找不到要替换的原文",
        });
        expect((yield* Effect.flip(edit("", "x")))._tag).toBe("EditNotApplicable");
        yield* edit("风。", "风停了。");
        yield* edit("风停了。", "风停了，$&。");
        expect(yield* drafts.list()).toEqual([]);
        yield* drafts.submit({ draft });
        expect((yield* drafts.list()).map((d) => d.id)).toEqual([draft]);
        expect((yield* Effect.flip(edit("雨", "雪")))._tag).toBe("DraftSubmitted");
        const review = yield* drafts.discard({ id: draft });
        expect(review.changes.map((c) => [c._tag === "Edit" && c.hunk.toText, c.state])).toEqual([
          ["雨。雨。风停了，$&。", "rejected"],
        ]);
        expect(yield* text(doc)).toBe("雨。雨。风。");
        expect((yield* Effect.flip(drafts.accept({ draft, change: "1#0" })))._tag).toBe(
          "DraftNotFound",
        );
      }).pipe(Effect.provide(BookTestLayer), Effect.scoped),
  );
});
