import { describe, expect, it } from "@effect/vitest";
import { Book } from "./Book.ts";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as BookLayout from "./BookLayout.ts";
import { Git } from "./Git.ts";
import { Manuscript, Writer } from "./Manuscript.ts";
import { History } from "./History.ts";
import { Plan } from "./Plan.ts";
import * as Fiber from "effect/Fiber";
import { Events } from "./Events.ts";
import { readFile, BookTestLayer, takeUntil, watching } from "./testing.ts";

const errorTag = <A, E extends { _tag: string }, R>(effect: Effect.Effect<A, E, R>) => Effect.map(Effect.flip(effect), (e) => e._tag);

/** Volume 第一卷 起风 with three chapters; the first two have titles. */
const setup = Effect.gen(function* () {
  const { dir } = yield* Book;
  const plan = yield* Plan;
  const manuscript = yield* Manuscript;
  const volume = yield* plan.createVolume({ title: "第一卷 起风" });
  const chapters: Array<string> = [];
  for (const title of ["夜雨入城", "城门告示", ""]) {
    const id = yield* plan.createChapter({ volume });
    if (title !== "") yield* manuscript.applyChange({ path: BookLayout.chapterPath(id), part: "title", base: "", text: title, source: Writer });
    chapters.push(id);
  }
  yield* manuscript.commitWriting();
  return { dir, plan, volume, chapters, git: yield* Git, manuscript, fs: yield* FileSystem.FileSystem };
});

const bookJson = (dir: string) => Effect.map(readFile(dir, "book.json"), (raw) => JSON.parse(raw).volumes);

describe("Plan", () => {
  it.effect("creates volumes and chapters under new ids in book.json order, each with its file, committed", () =>
    Effect.gen(function* () {
      const { dir, plan, volume, chapters, git } = yield* setup;
      expect(chapters.every((id) => /^[0-9a-z]{6}$/.test(id))).toBe(true);
      expect(new Set([volume, ...chapters]).size).toBe(4);
      expect(yield* bookJson(dir)).toEqual([{ id: volume, chapters }]);
      expect(yield* readFile(dir, `volumes/${volume}.md`)).toBe("# 第一卷 起风\n\n");
      expect(yield* readFile(dir, `chapters/${chapters[2]}.md`)).toBe("");
      expect((yield* git.run(dir, ["status", "--porcelain"])).stdout).toBe("");

      const view = yield* plan.get();
      expect(view.volumes[0]).toMatchObject({ id: volume, path: `volumes/${volume}.md`, number: 1, title: "第一卷 起风", extra: false });
      expect(view.volumes[0]?.chapters.map((c) => [c.number, c.title])).toEqual([
        [1, "夜雨入城"],
        [2, "城门告示"],
        [3, ""],
      ]);
      expect(view.synopsis).toEqual({ path: "synopsis.md", text: "" });
    }).pipe(Effect.provide(BookTestLayer), Effect.scoped),
  );

  it.effect("shows outlines and word counts, of chapters, volumes and the whole book", () =>
    Effect.gen(function* () {
      const { plan, manuscript, volume, chapters } = yield* setup;
      const [first, , third] = chapters.map(BookLayout.chapterPath);
      yield* manuscript.applyChange({ path: first!, part: "outline", base: "", text: "进城。", source: Writer });
      yield* manuscript.applyChange({ path: first!, part: "body", base: "", text: "雨下得很急。\n", source: Writer });
      yield* manuscript.applyChange({ path: third!, part: "body", base: "", text: "客栈很小。\n", source: Writer });
      yield* manuscript.applyChange({ path: BookLayout.volumePath(volume), part: "body", base: "", text: "卷纲。", source: Writer });
      const view = yield* plan.get();
      expect(view.volumes[0]).toMatchObject({ title: "第一卷 起风", outline: "卷纲。" });
      expect(view.volumes[0]?.chapters[0]).toMatchObject({ title: "夜雨入城", outline: "进城。", words: 5 });
      expect(view.words).toBe(9);
    }).pipe(Effect.provide(BookTestLayer), Effect.scoped),
  );

  it.effect("numbers only chapters and volumes outside extra volumes, wherever those sit", () =>
    Effect.gen(function* () {
      const { dir, plan, volume, chapters } = yield* setup;
      const extra = yield* plan.createVolume({ title: "番外", extra: true, index: 0 });
      const second = yield* plan.createVolume({ title: "第二卷" });
      yield* plan.moveChapter({ id: chapters[0]!, volume: extra, index: 0 });
      yield* plan.moveChapter({ id: chapters[1]!, volume: second, index: 0 });
      const numbers = (yield* plan.get()).volumes.map((v) => [v.id, v.number, v.chapters.map((c) => c.number)]);
      expect(numbers).toEqual([
        [extra, null, [null]],
        [volume, 1, [1]],
        [second, 2, [2]],
      ]);
      expect((yield* bookJson(dir))[0]).toEqual({ id: extra, extra: true, chapters: [chapters[0]] });

      yield* plan.setVolumeExtra({ id: extra, extra: false });
      expect((yield* plan.get()).volumes.map((v) => v.chapters.map((c) => c.number))).toEqual([[1], [2], [3]]);
      expect((yield* bookJson(dir))[0]).toEqual({ id: extra, chapters: [chapters[0]] });
    }).pipe(Effect.provide(BookTestLayer), Effect.scoped),
  );

  it.effect("renames a chapter by saving its title: same file, one line changed, no rename in history", () =>
    Effect.gen(function* () {
      const { dir, plan, chapters, manuscript, git } = yield* setup;
      const path = BookLayout.chapterPath(chapters[0]!);
      yield* manuscript.applyChange({ path, part: "body", base: "", text: "雨下得很急。\n", source: Writer });
      yield* manuscript.applyChange({ path, part: "title", base: "夜雨入城", text: "雨夜进城", source: Writer });
      yield* manuscript.commitWriting();
      expect(yield* readFile(dir, path)).toBe("# 雨夜进城\n\n雨下得很急。\n");
      expect((yield* plan.get()).volumes[0]?.chapters[0]?.title).toBe("雨夜进城");
      expect((yield* git.run(dir, ["status", "--porcelain"])).stdout).toBe("");
      expect((yield* git.log(dir, path)).length).toBe(3);
    }).pipe(Effect.provide(BookTestLayer), Effect.scoped),
  );

  it.effect("moves chapters within and across volumes, and moves volumes", () =>
    Effect.gen(function* () {
      const { dir, plan, volume, chapters } = yield* setup;
      const [a, b, c] = chapters;
      const second = yield* plan.createVolume({});
      yield* plan.moveChapter({ id: c!, volume, index: 0 });
      yield* plan.moveChapter({ id: b!, volume: second, index: 0 });
      yield* plan.moveVolume({ id: second, index: 0 });
      expect(yield* bookJson(dir)).toEqual([
        { id: second, chapters: [b] },
        { id: volume, chapters: [c, a] },
      ]);
      expect(yield* readFile(dir, `volumes/${second}.md`)).toBe("");
    }).pipe(Effect.provide(BookTestLayer), Effect.scoped),
  );

  it.effect("deletes chapters, and volumes only once they are empty; unknown ids are refused", () =>
    Effect.gen(function* () {
      const { dir, plan, volume, chapters, fs } = yield* setup;
      expect(yield* errorTag(plan.deleteVolume({ id: volume }))).toBe("VolumeNotEmpty");
      for (const id of chapters) yield* plan.deleteChapter({ id });
      yield* plan.deleteVolume({ id: volume });
      expect(yield* bookJson(dir)).toEqual([]);
      expect(yield* fs.readDirectory(`${dir}/chapters`)).toEqual([]);
      expect(yield* fs.exists(`${dir}/volumes/${volume}.md`)).toBe(false);
      expect(yield* errorTag(plan.createChapter({ volume: "nope00" }))).toBe("NotInPlan");
      expect(yield* errorTag(plan.deleteChapter({ id: "nope00" }))).toBe("NotInPlan");
    }).pipe(Effect.provide(BookTestLayer), Effect.scoped),
  );

  it.effect("lists chapter files that book.json does not, and never hands out their ids", () =>
    Effect.gen(function* () {
      const { dir, plan, volume, fs } = yield* setup;
      const events = yield* (yield* Events).subscribe;
      yield* fs.writeFileString(`${dir}/chapters/byhand.md`, "# 手写的章\n\n正文。\n");
      yield* takeUntil(events, "DocumentChanged", (e) => e.path === "chapters/byhand.md");
      expect((yield* plan.get()).unlisted).toEqual(["byhand"]);
      yield* plan.moveChapter({ id: "byhand", volume, index: 0 });
      expect((yield* plan.get()).volumes[0]?.chapters[0]).toMatchObject({ id: "byhand", number: 1, title: "手写的章" });
    }).pipe(Effect.provide(BookTestLayer), Effect.scoped),
  );

  it.effect("keeps every chapter when structure edits arrive at once", () =>
    Effect.gen(function* () {
      const { dir, plan, volume, chapters } = yield* setup;
      const added = yield* Effect.all(
        [1, 2, 3].map(() => plan.createChapter({ volume })),
        { concurrency: "unbounded" },
      );
      const listed = (yield* bookJson(dir))[0].chapters;
      expect([...listed].sort()).toEqual([...chapters, ...added].sort());
      expect((yield* plan.get()).unlisted).toEqual([]);
    }).pipe(Effect.provide(BookTestLayer), Effect.scoped),
  );

  it.effect("splits a chapter at the cursor: the rest becomes the next chapter, untitled, the outline stays", () =>
    Effect.gen(function* () {
      const { dir, plan, manuscript, volume, chapters, git } = yield* setup;
      const path = BookLayout.chapterPath(chapters[0]!);
      const body = "雨下得很急。\n\n他走进城门。\n\n守卫没有抬头。\n";
      yield* manuscript.applyChange({ path, part: "outline", base: "", text: "进城。", source: Writer });
      yield* manuscript.applyChange({ path, part: "body", base: "", text: body, source: Writer });
      const id = yield* plan.splitChapter({ id: chapters[0]!, at: body.indexOf("守卫") });

      expect(BookLayout.parseChapter(yield* readFile(dir, path))).toEqual({ outline: "进城。", title: "夜雨入城", body: "雨下得很急。\n\n他走进城门。\n\n" });
      expect(yield* readFile(dir, BookLayout.chapterPath(id))).toBe("守卫没有抬头。\n");
      expect((yield* bookJson(dir))[0]).toEqual({ id: volume, chapters: [chapters[0], id, chapters[1], chapters[2]] });
      expect((yield* git.run(dir, ["log", "-1", "--format=%B"])).stdout).toContain(`Split-From: ${chapters[0]}`);
      expect((yield* git.run(dir, ["status", "--porcelain"])).stdout).toBe("");
    }).pipe(Effect.provide(BookTestLayer), Effect.scoped),
  );

  it.effect("merges the next chapter in: bodies and outlines joined, its file gone, not listed as deleted", () =>
    Effect.gen(function* () {
      const { dir, plan, manuscript, volume, chapters, git, fs } = yield* setup;
      const [a, b, c] = chapters.map(BookLayout.chapterPath);
      yield* manuscript.applyChange({ path: a!, part: "outline", base: "", text: "进城。", source: Writer });
      yield* manuscript.applyChange({ path: a!, part: "body", base: "", text: "雨下得很急。\n", source: Writer });
      yield* manuscript.applyChange({ path: b!, part: "outline", base: "", text: "看告示。", source: Writer });
      yield* manuscript.applyChange({ path: b!, part: "body", base: "", text: "告示上有画像。\n", source: Writer });
      yield* plan.mergeChapter({ id: chapters[0]! });

      expect(BookLayout.parseChapter(yield* readFile(dir, a!))).toEqual({ outline: "进城。\n看告示。", title: "夜雨入城", body: "雨下得很急。\n\n告示上有画像。\n" });
      expect(yield* fs.exists(`${dir}/${b}`)).toBe(false);
      expect((yield* bookJson(dir))[0]).toEqual({ id: volume, chapters: [chapters[0], chapters[2]] });
      expect((yield* git.run(dir, ["log", "-1", "--format=%B"])).stdout).toContain(`Merged-From: ${chapters[1]}`);
      expect((yield* plan.get()).deleted).toEqual([]);

      yield* plan.mergeChapter({ id: chapters[0]! });
      expect(yield* fs.exists(`${dir}/${c}`)).toBe(false);
      expect(yield* errorTag(plan.mergeChapter({ id: chapters[0]! }))).toBe("NothingToMerge");
    }).pipe(Effect.provide(BookTestLayer), Effect.scoped),
  );

  it.effect("names structure commits by the chapters' and volumes' numbers and titles", () =>
    Effect.gen(function* () {
      const { dir, plan, manuscript, volume, chapters, git } = yield* setup;
      const subjects = Effect.map(git.run(dir, ["log", "--format=%s"]), (r) => r.stdout.trim().split("\n"));
      yield* manuscript.applyChange({ path: BookLayout.chapterPath(chapters[1]!), part: "body", base: "", text: "告示上有画像。\n", source: Writer });
      const extra = yield* plan.createVolume({ title: "番外", extra: true });
      yield* plan.moveChapter({ id: chapters[2]!, volume: extra, index: 0 });
      yield* plan.splitChapter({ id: chapters[0]!, at: 0 });
      yield* plan.mergeChapter({ id: chapters[0]! });
      yield* plan.deleteChapter({ id: chapters[1]! });
      yield* plan.moveVolume({ id: volume, index: 1 });
      expect((yield* subjects).slice(0, 8)).toEqual([
        "调整卷顺序：第 1 卷 第一卷 起风",
        "删除章：第 2 章 城门告示",
        "写作：第 2 章 城门告示",
        "合章：第 2 章 并入 第 1 章 夜雨入城",
        "拆章：第 1 章 夜雨入城",
        "调整章顺序：第 3 章",
        "新建卷：番外卷 番外",
        "写作：第 1 章 夜雨入城、第 2 章 城门告示",
      ]);
      expect((yield* git.run(dir, ["log", "-1", "--format=%B", "--grep=^删除章"])).stdout).toContain("Words: -6");
      expect((yield* git.run(dir, ["log", "-1", "--format=%B", "--grep=^合章"])).stdout).not.toContain("Words:");
    }).pipe(Effect.provide(BookTestLayer), Effect.scoped),
  );

  it.effect("streams the whole plan, then one chapter when its text changes, then the whole plan after a move", () =>
    Effect.gen(function* () {
      const { plan, manuscript, volume, chapters } = yield* setup;
      const updates = yield* watching(plan.watch(), 4);
      const path = BookLayout.chapterPath(chapters[1]!);
      yield* manuscript.applyChange({ path, part: "body", base: "", text: "告示上有画像。\n", source: Writer });
      yield* manuscript.applyChange({ path, part: "title", base: "城门告示", text: "告示", source: Writer });
      yield* plan.moveChapter({ id: chapters[1]!, volume, index: 0 });
      const [first, body, title, moved] = yield* Fiber.join(updates);
      expect(first).toMatchObject({ _tag: "Full", plan: { words: 0 } });
      expect(body).toEqual({
        _tag: "Chapter",
        chapter: { id: chapters[1], path, number: 2, title: "城门告示", outline: "", words: 6, missing: false },
        words: 6,
      });
      expect(title).toMatchObject({ _tag: "Chapter", chapter: { title: "告示" } });
      expect(moved?._tag === "Full" && moved.plan.volumes[0]?.chapters.map((c) => [c.id, c.number])).toEqual([
        [chapters[1], 1],
        [chapters[0], 2],
        [chapters[2], 3],
      ]);
    }).pipe(Effect.provide(BookTestLayer), Effect.scoped),
  );

  it.effect("picks up a chapter edited outside the app, re-reading only that file", () =>
    Effect.gen(function* () {
      const { dir, plan, chapters, fs } = yield* setup;
      const events = yield* (yield* Events).subscribe;
      const path = BookLayout.chapterPath(chapters[2]!);
      expect((yield* plan.get()).words).toBe(0);
      yield* fs.writeFileString(`${dir}/${path}`, "# 客栈\n\n客栈很小。\n");
      yield* takeUntil(events, "DocumentChanged", (e) => e.path === path);
      expect((yield* plan.get()).volumes[0]?.chapters[2]).toMatchObject({ title: "客栈", words: 4 });
    }).pipe(Effect.provide(BookTestLayer), Effect.scoped),
  );

  it.effect("splits at a scene break without losing the scene to an outline save", () =>
    Effect.gen(function* () {
      const { dir, plan, manuscript, chapters } = yield* setup;
      const path = BookLayout.chapterPath(chapters[0]!);
      const body = "第一幕。\n\n---\n\n第二幕，他进了城。\n\n---\n\n第三幕。\n";
      yield* manuscript.applyChange({ path, part: "body", base: "", text: body, source: Writer });
      const rest = BookLayout.chapterPath(yield* plan.splitChapter({ id: chapters[0]!, at: body.indexOf("---") }));
      expect(yield* manuscript.read({ path: rest, part: "body" })).toBe(body.slice(body.indexOf("---")));
      yield* manuscript.applyChange({ path: rest, part: "outline", base: "", text: "新章纲", source: Writer });
      expect(BookLayout.parseChapter(yield* readFile(dir, rest))).toEqual({ outline: "新章纲", title: "", body: body.slice(body.indexOf("---")) });
    }).pipe(Effect.provide(BookTestLayer), Effect.scoped),
  );

  it.effect("reads a chapter book.json lists twice once, so merging it cannot delete its own file", () =>
    Effect.gen(function* () {
      const { dir, plan, volume, chapters, fs } = yield* setup;
      const [a, b, c] = chapters;
      const events = yield* (yield* Events).subscribe;
      yield* fs.writeFileString(`${dir}/book.json`, JSON.stringify({ title: "夜行", volumes: [{ id: volume, chapters: [a, a, b, c] }] }));
      yield* takeUntil(events, "PlanChanged");
      expect((yield* plan.get()).volumes[0]?.chapters.map((ch) => ch.id)).toEqual([a, b, c]);
      yield* plan.mergeChapter({ id: a! });
      expect(yield* fs.exists(`${dir}/${BookLayout.chapterPath(a!)}`)).toBe(true);
      expect(yield* fs.exists(`${dir}/${BookLayout.chapterPath(b!)}`)).toBe(false);
      expect((yield* bookJson(dir))[0].chapters).toEqual([a, c]);
    }).pipe(Effect.provide(BookTestLayer), Effect.scoped),
  );

  it.effect("merges the last chapter of a volume with the first of the next one, and says why when nothing follows", () =>
    Effect.gen(function* () {
      const { dir, plan, volume, chapters } = yield* setup;
      const second = yield* plan.createVolume({ title: "第二卷" });
      yield* plan.moveChapter({ id: chapters[2]!, volume: second, index: 0 });
      yield* plan.mergeChapter({ id: chapters[1]! });
      expect(yield* bookJson(dir)).toEqual([
        { id: volume, chapters: [chapters[0], chapters[1]] },
        { id: second, chapters: [] },
      ]);
      expect(yield* errorTag(plan.mergeChapter({ id: chapters[1]! }))).toBe("NothingToMerge");
    }).pipe(Effect.provide(BookTestLayer), Effect.scoped),
  );

  it.effect("sends a chapter's update to every plan watcher, not just the first", () =>
    Effect.gen(function* () {
      const { plan, manuscript, chapters } = yield* setup;
      const one = yield* watching(plan.watch(), 2);
      const two = yield* watching(plan.watch(), 2);
      yield* manuscript.applyChange({ path: BookLayout.chapterPath(chapters[0]!), part: "body", base: "", text: "雨。\n", source: Writer });
      for (const fiber of [one, two]) expect((yield* Fiber.join(fiber))[1]).toMatchObject({ _tag: "Chapter", chapter: { words: 1 } });
    }).pipe(Effect.provide(BookTestLayer), Effect.scoped),
  );

  it.effect("brings a deleted chapter back: listed with its title, restored from history, put back in a volume", () =>
    Effect.gen(function* () {
      const { plan, manuscript, volume, chapters, git, dir } = yield* setup;
      const history = yield* History;
      const id = chapters[0]!;
      const path = BookLayout.chapterPath(id);
      yield* manuscript.applyChange({ path, part: "body", base: "", text: "客栈很小。\n", source: Writer });
      yield* plan.deleteChapter({ id });
      const [deletion] = yield* git.log(dir, path);
      expect((yield* git.run(dir, ["log", "-1", "--format=%B"])).stdout).toContain(`Deleted-Chapter: ${id}`);

      const [deleted] = (yield* plan.get()).deleted;
      expect(deleted).toMatchObject({ id, path, title: "夜雨入城" });
      expect(deleted?.sha).toBe((yield* git.revParse(dir, `${deletion!.sha}^`)));

      yield* history.restore({ path, part: "whole", sha: deleted!.sha });
      expect((yield* plan.get()).unlisted).toEqual([id]);
      yield* plan.moveChapter({ id, volume, index: 0 });

      const view = yield* plan.get();
      expect(view.volumes[0]?.chapters[0]).toMatchObject({ id, title: "夜雨入城", words: 4 });
      expect([view.unlisted, view.deleted]).toEqual([[], []]);
    }).pipe(Effect.provide(BookTestLayer), Effect.scoped),
  );
});
