import { describe, expect, it } from "@effect/vitest";
import { Book } from "./Book.ts";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as BookLayout from "./BookLayout.ts";
import { Git } from "./Git.ts";
import { Manuscript, Writer } from "./Manuscript.ts";
import { History } from "./History.ts";
import { Plan } from "./Plan.ts";
import { readFile, BookTestLayer } from "./testing.ts";

const errorTag = <A, E extends { _tag: string }, R>(effect: Effect.Effect<A, E, R>) => Effect.map(Effect.flip(effect), (e) => e._tag);

const setup = Effect.gen(function* () {
  const { dir } = yield* Book;
  const plan = yield* Plan;
  yield* plan.createVolume({ title: "第一卷 起风" });
  for (const title of ["夜雨入城", "城门告示", "客栈"]) yield* plan.createChapter({ volume: "第一卷 起风", title });
  return { dir, plan, git: yield* Git, manuscript: yield* Manuscript, fs: yield* FileSystem.FileSystem };
});

describe("Plan", () => {
  it.effect("creates volumes and chapters in book.json order, each with its file, committed", () =>
    Effect.gen(function* () {
      const { dir, plan, git } = yield* setup;
      expect(JSON.parse(yield* readFile(dir, "book.json")).volumes).toEqual([
        { name: "第一卷 起风", chapters: ["夜雨入城", "城门告示", "客栈"] },
      ]);
      expect(BookLayout.parseChapter(yield* readFile(dir, "chapters/客栈.md"))).toEqual({ outline: "", title: "客栈", body: "" });
      expect((yield* git.run(dir, ["status", "--porcelain"])).stdout).toBe("");

      const view = yield* plan.get();
      expect(view.volumes[0]?.chapters.map((c) => c.name)).toEqual(["夜雨入城", "城门告示", "客栈"]);
      expect(view.volumes[0]?.path).toBe("volumes/第一卷 起风.md");
    }).pipe(Effect.provide(BookTestLayer), Effect.scoped),
  );

  it.effect("shows outlines and word counts, of chapters and the whole book", () =>
    Effect.gen(function* () {
      const { plan, manuscript } = yield* setup;
      yield* manuscript.applyChange({ path: "chapters/夜雨入城.md", part: "outline", base: "", text: "进城。", source: Writer });
      yield* manuscript.applyChange({ path: "chapters/夜雨入城.md", part: "body", base: "", text: "雨下得很急。\n", source: Writer });
      yield* manuscript.applyChange({ path: "chapters/客栈.md", part: "body", base: "", text: "客栈很小。\n", source: Writer });
      yield* manuscript.applyChange({ path: "volumes/第一卷 起风.md", part: "whole", base: "", text: "卷纲。", source: Writer });
      const view = yield* plan.get();
      expect(view.volumes[0]?.outline).toBe("卷纲。");
      expect(view.volumes[0]?.chapters[0]).toMatchObject({ outline: "进城。", words: 5 });
      expect(view.words).toBe(9);
    }).pipe(Effect.provide(BookTestLayer), Effect.scoped),
  );

  it.effect("renames a chapter: moves the file, rewrites the heading, one commit that history follows", () =>
    Effect.gen(function* () {
      const { dir, plan, git, manuscript, fs } = yield* setup;
      yield* manuscript.applyChange({ path: "chapters/夜雨入城.md", part: "body", base: "", text: "雨下得很急，青石板路上积起一层薄薄的水。陆沉把斗笠压低。\n", source: Writer });
      yield* plan.renameChapter({ name: "夜雨入城", title: "雨夜进城" });

      expect(yield* fs.exists(`${dir}/chapters/夜雨入城.md`)).toBe(false);
      const renamed = BookLayout.parseChapter(yield* readFile(dir, "chapters/雨夜进城.md"));
      expect(renamed).toMatchObject({ title: "雨夜进城", body: "雨下得很急，青石板路上积起一层薄薄的水。陆沉把斗笠压低。\n" });
      expect(JSON.parse(yield* readFile(dir, "book.json")).volumes[0].chapters[0]).toBe("雨夜进城");
      expect((yield* git.run(dir, ["status", "--porcelain"])).stdout).toBe("");
      const history = yield* git.logFollow(dir, "chapters/雨夜进城.md");
      expect(history.some((v) => v.path === "chapters/夜雨入城.md")).toBe(true);
    }).pipe(Effect.provide(BookTestLayer), Effect.scoped),
  );

  it.effect("moves chapters within and across volumes, and moves volumes", () =>
    Effect.gen(function* () {
      const { dir, plan } = yield* setup;
      yield* plan.createVolume({ title: "第二卷" });
      yield* plan.moveChapter({ name: "客栈", volume: "第一卷 起风", index: 0 });
      yield* plan.moveChapter({ name: "城门告示", volume: "第二卷", index: 0 });
      yield* plan.moveVolume({ name: "第二卷", index: 0 });
      expect(JSON.parse(yield* readFile(dir, "book.json")).volumes).toEqual([
        { name: "第二卷", chapters: ["城门告示"] },
        { name: "第一卷 起风", chapters: ["客栈", "夜雨入城"] },
      ]);
    }).pipe(Effect.provide(BookTestLayer), Effect.scoped),
  );

  it.effect("deletes chapters, and volumes only once they are empty", () =>
    Effect.gen(function* () {
      const { dir, plan, fs } = yield* setup;
      expect(yield* errorTag(plan.deleteVolume({ name: "第一卷 起风" }))).toBe("VolumeNotEmpty");
      for (const name of ["夜雨入城", "城门告示", "客栈"]) yield* plan.deleteChapter({ name });
      yield* plan.deleteVolume({ name: "第一卷 起风" });
      expect(JSON.parse(yield* readFile(dir, "book.json")).volumes).toEqual([]);
      expect(yield* fs.readDirectory(`${dir}/chapters`)).toEqual([]);
      expect(yield* fs.exists(`${dir}/volumes/第一卷 起风.md`)).toBe(false);
    }).pipe(Effect.provide(BookTestLayer), Effect.scoped),
  );

  it.effect("refuses a duplicate or blank chapter title", () =>
    Effect.gen(function* () {
      const { plan } = yield* setup;
      expect(yield* errorTag(plan.createChapter({ volume: "第一卷 起风", title: "客栈" }))).toBe("NameTaken");
      expect(yield* errorTag(plan.renameChapter({ name: "客栈", title: "夜雨入城" }))).toBe("NameTaken");
      expect(yield* errorTag(plan.createChapter({ volume: "第一卷 起风", title: "  " }))).toBe("InvalidName");
      expect(yield* errorTag(plan.createChapter({ volume: "没有这卷", title: "新章" }))).toBe("NotInPlan");
    }).pipe(Effect.provide(BookTestLayer), Effect.scoped),
  );

  it.effect("lists chapter files that book.json does not", () =>
    Effect.gen(function* () {
      const { dir, plan, fs } = yield* setup;
      yield* fs.writeFileString(`${dir}/chapters/番外.md`, "# 番外\n\n正文。\n");
      expect((yield* plan.get()).unlisted).toEqual(["番外"]);
    }).pipe(Effect.provide(BookTestLayer), Effect.scoped),
  );

  it.effect("keeps every chapter when structure edits arrive at once", () =>
    Effect.gen(function* () {
      const { dir, plan } = yield* setup;
      yield* Effect.all(
        ["一", "二", "三"].map((title) => plan.createChapter({ volume: "第一卷 起风", title })),
        { concurrency: "unbounded" },
      );
      const listed = JSON.parse(yield* readFile(dir, "book.json")).volumes[0].chapters;
      expect([...listed].sort()).toEqual(["一", "三", "二", "城门告示", "夜雨入城", "客栈"].sort());
      expect((yield* plan.get()).unlisted).toEqual([]);
    }).pipe(Effect.provide(BookTestLayer), Effect.scoped),
  );

  it.effect("brings a deleted chapter back: listed as deleted, restored from history, put back in a volume", () =>
    Effect.gen(function* () {
      const { plan, manuscript } = yield* setup;
      const history = yield* History;
      const path = "chapters/客栈.md";
      yield* manuscript.applyChange({ path, part: "body", base: "", text: "客栈很小。\n", source: Writer });
      yield* plan.deleteChapter({ name: "客栈" });
      expect((yield* plan.get()).deleted).toEqual(["客栈"]);

      const [, beforeDelete] = yield* history.versions(path);
      yield* history.restore({ path, part: "whole", sha: beforeDelete!.sha });
      expect((yield* plan.get()).unlisted).toEqual(["客栈"]);
      yield* plan.moveChapter({ name: "客栈", volume: "第一卷 起风", index: 0 });

      const view = yield* plan.get();
      expect(view.volumes[0]?.chapters[0]).toMatchObject({ name: "客栈", words: 4 });
      expect([view.unlisted, view.deleted]).toEqual([[], []]);
    }).pipe(Effect.provide(BookTestLayer), Effect.scoped),
  );
});
