import { describe, expect, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as Exit from "effect/Exit";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as PubSub from "effect/PubSub";
import * as FileSystem from "effect/FileSystem";
import { BunServices } from "@effect/platform-bun";
import { Book } from "./Book.ts";
import { Library } from "./Library.ts";
import { TestClock } from "effect/testing";
import * as BookLayout from "./BookLayout.ts";
import { Events } from "./Events.ts";
import { Git } from "./Git.ts";
import { Manuscript, Writer } from "./Manuscript.ts";
import { AppTestLayer, BookTestLayer, readFile, writeFile, addChapter } from "./testing.ts";

const CHAPTER = "chapters/yeyu01.md";
const body0 = "雨下得很急。他走进城门。守卫没有抬头。\n";

const bookWithChapter = Effect.gen(function* () {
  yield* Book;
  const manuscript = yield* Manuscript;
  yield* addChapter("yeyu01", "夜雨入城");
  yield* manuscript.applyChange({ path: CHAPTER, part: "outline", base: "", text: "进城。", source: Writer });
  yield* manuscript.applyChange({ path: CHAPTER, part: "body", base: "", text: body0, source: Writer });
  yield* manuscript.commitPending();
  const { dir } = yield* Book;
  return { dir, git: yield* Git, manuscript };
});

const commitCount = (git: Git["Service"], dir: string) =>
  Effect.map(git.run(dir, ["rev-list", "--count", "HEAD"]), (r) => Number(r.stdout.trim()));

describe("applyChange", () => {
  it.effect("writes the body when the file still matches the base, and commits nothing yet", () =>
    Effect.gen(function* () {
      const { dir, git, manuscript } = yield* bookWithChapter;
      const before = yield* commitCount(git, dir);
      const result = yield* manuscript.applyChange({ path: CHAPTER, part: "body", base: body0, text: "雨停了。\n", source: Writer });
      expect(result).toEqual({ _tag: "Saved", text: "雨停了。\n" });
      expect(BookLayout.parseChapter(yield* readFile(dir, CHAPTER))).toMatchObject({ outline: "进城。", body: "雨停了。\n" });
      expect(yield* commitCount(git, dir)).toBe(before);
    }).pipe(Effect.provide(BookTestLayer), Effect.scoped),
  );

  it.effect("merges an edit to another sentence made on disk since the base", () =>
    Effect.gen(function* () {
      const { dir, manuscript } = yield* bookWithChapter;
      const onDisk = (yield* readFile(dir, CHAPTER)).replace("守卫没有抬头。", "守卫打着哈欠。");
      yield* writeFile(dir, CHAPTER, onDisk);
      const result = yield* manuscript.applyChange({
        path: CHAPTER,
        part: "body",
        base: body0,
        text: "雨下得很大。他走进城门。守卫没有抬头。\n",
        source: Writer,
      });
      expect(result).toEqual({ _tag: "Saved", text: "雨下得很大。他走进城门。守卫打着哈欠。\n" });
      expect(BookLayout.parseChapter(yield* readFile(dir, CHAPTER)).body).toBe("雨下得很大。他走进城门。守卫打着哈欠。\n");
    }).pipe(Effect.provide(BookTestLayer), Effect.scoped),
  );

  it.effect("keeps the writer's sentence when the same one changed on disk, after committing the disk's as an external change", () =>
    Effect.gen(function* () {
      const { dir, git, manuscript } = yield* bookWithChapter;
      const onDisk = (yield* readFile(dir, CHAPTER)).replace("雨下得很急。", "雨下得很大。").replace("守卫没有抬头。", "守卫打着哈欠。");
      yield* writeFile(dir, CHAPTER, onDisk);
      const result = yield* manuscript.applyChange({
        path: CHAPTER,
        part: "body",
        base: body0,
        text: "雨下个不停。他走进城门。守卫没有抬头。\n",
        source: Writer,
      });
      const mine = "雨下个不停。他走进城门。守卫打着哈欠。\n";
      expect(result).toEqual({ _tag: "Saved", text: mine });
      expect(BookLayout.parseChapter(yield* readFile(dir, CHAPTER)).body).toBe(mine);

      yield* manuscript.commitWriting();
      const [writer, external] = yield* git.log(dir, CHAPTER);
      expect([writer?.author, external?.author]).toEqual([(yield* git.writer(dir)).name, "外部改动"]);
      expect(yield* git.show(dir, external!.sha, CHAPTER)).toEqual(Option.some(onDisk));
    }).pipe(Effect.provide(BookTestLayer), Effect.scoped),
  );

  it.effect("names commits by chapter number and title, with the net change in body words as a trailer", () =>
    Effect.gen(function* () {
      const { dir, git, manuscript } = yield* bookWithChapter;
      const lastMessage = Effect.map(git.run(dir, ["log", "-1", "--format=%B"]), (r) => r.stdout.trim());
      expect(yield* lastMessage).toBe("写作：第 1 章 夜雨入城\n\nWords: +16");

      yield* manuscript.applyChange({ path: CHAPTER, part: "body", base: body0, text: "雨下得很急。\n", source: Writer });
      yield* manuscript.commitPending();
      expect(yield* lastMessage).toBe("写作：第 1 章 夜雨入城\n\nWords: -11");

      yield* manuscript.applyChange({ path: CHAPTER, part: "outline", base: "进城。", text: "夜里进城。", source: Writer });
      yield* manuscript.applyChange({ path: "synopsis.md", part: "whole", base: "", text: "主线。\n", source: Writer });
      yield* manuscript.commitPending();
      expect(yield* lastMessage).toBe("写作：第 1 章 夜雨入城、总纲");
    }).pipe(Effect.provide(BookTestLayer), Effect.scoped),
  );

  it.effect("edits the outline without touching the body", () =>
    Effect.gen(function* () {
      const { dir, manuscript } = yield* bookWithChapter;
      yield* manuscript.applyChange({ path: CHAPTER, part: "outline", base: "进城。", text: "夜里进城。", source: Writer });
      expect(BookLayout.parseChapter(yield* readFile(dir, CHAPTER))).toMatchObject({ outline: "夜里进城。", body: body0 });
      expect(yield* manuscript.read({ path: CHAPTER, part: "outline" })).toBe("夜里进城。");
    }).pipe(Effect.provide(BookTestLayer), Effect.scoped),
  );

  it.effect("edits a title alone, in a chapter and in a volume file whose body is its outline", () =>
    Effect.gen(function* () {
      const { dir, manuscript } = yield* bookWithChapter;
      yield* manuscript.applyChange({ path: CHAPTER, part: "title", base: "夜雨入城", text: "雨夜进城", source: Writer });
      expect(BookLayout.parseChapter(yield* readFile(dir, CHAPTER))).toEqual({ outline: "进城。", title: "雨夜进城", body: body0 });

      const volume = "volumes/juan01.md";
      yield* manuscript.applyChange({ path: volume, part: "body", base: "", text: "卷纲。\n", source: Writer });
      yield* manuscript.applyChange({ path: volume, part: "title", base: "", text: "第一卷 起风", source: Writer });
      expect(yield* readFile(dir, volume)).toBe("# 第一卷 起风\n\n卷纲。\n");
    }).pipe(Effect.provide(BookTestLayer), Effect.scoped),
  );

  it.effect.each([
    ["../outside.md", "whole"],
    ["/etc/hosts.md", "whole"],
    [".git/config.md", "whole"],
    [".novel/x.md", "whole"],
    [".NOVEL/x.md", "whole"],
    [".Git/x.md", "whole"],
    ["lore/人物.txt", "whole"],
    ["lore/人物.md", "body"],
    ["lore/人物.md", "title"],
    ["volumes/q7m2xa.md", "outline"],
    ["synopsis.md", "title"],
  ] as const)("refuses %s (%s)", ([path, part]) =>
    Effect.gen(function* () {
      const { manuscript } = yield* bookWithChapter;
      const exit = yield* Effect.exit(manuscript.applyChange({ path, part, base: "", text: "x", source: Writer }));
      expect(Exit.isFailure(exit) && exit.cause.toString()).toContain("InvalidPath");
    }).pipe(Effect.provide(BookTestLayer), Effect.scoped),
  );
});

describe("commit timing", () => {
  it.effect("commits the writer's text five minutes after the last save", () =>
    Effect.gen(function* () {
      const { dir, git, manuscript } = yield* bookWithChapter;
      const before = yield* commitCount(git, dir);
      yield* manuscript.applyChange({ path: CHAPTER, part: "body", base: body0, text: "一。\n", source: Writer });
      yield* TestClock.adjust("4 minutes");
      yield* manuscript.applyChange({ path: CHAPTER, part: "body", base: "一。\n", text: "一。二。\n", source: Writer });
      const commits = yield* (yield* Events).subscribe;
      yield* TestClock.adjust("4 minutes");
      expect(yield* commitCount(git, dir)).toBe(before);
      yield* TestClock.adjust("1 minute");
      expect(yield* PubSub.take(commits)).toMatchObject({ _tag: "Committed", paths: [CHAPTER] });
      expect(yield* commitCount(git, dir)).toBe(before + 1);
      const [latest] = yield* git.log(dir, CHAPTER);
      expect(latest?.author).toBe((yield* git.writer(dir)).name);
      expect(BookLayout.parseChapter(Option.getOrThrow(yield* git.show(dir, "HEAD", CHAPTER))).body).toBe("一。二。\n");
    }).pipe(Effect.provide(BookTestLayer), Effect.scoped),
  );

  it.effect("commits at once on commitPending, and only once", () =>
    Effect.gen(function* () {
      const { dir, git, manuscript } = yield* bookWithChapter;
      const before = yield* commitCount(git, dir);
      yield* manuscript.applyChange({ path: "lore/人物.md", part: "whole", base: "", text: "陆沉\n", source: Writer });
      yield* manuscript.commitPending();
      yield* manuscript.commitPending();
      yield* TestClock.adjust("10 minutes");
      expect(yield* commitCount(git, dir)).toBe(before + 1);
      expect(yield* git.show(dir, "HEAD", "lore/人物.md")).toEqual(Option.some("陆沉\n"));
    }).pipe(Effect.provide(BookTestLayer), Effect.scoped),
  );

  it.effect("commits an agent's writes under the agent's name, after the writer's pending text", () =>
    Effect.gen(function* () {
      const { dir, git, manuscript } = yield* bookWithChapter;
      yield* manuscript.applyChange({ path: CHAPTER, part: "body", base: body0, text: "作者改的。\n", source: Writer });
      yield* manuscript.applyChange({
        path: CHAPTER,
        part: "body",
        base: "作者改的。\n",
        text: "agent 改的。\n",
        source: { _tag: "Agent", agent: "claude", draft: "draft/claude-proofread" },
      });
      yield* manuscript.commitPending();
      const [agent, writer] = yield* git.log(dir, CHAPTER);
      expect([agent?.author, agent?.subject]).toEqual(["claude", "合入草稿 draft/claude-proofread"]);
      expect(writer?.author).toBe((yield* git.writer(dir)).name);
    }).pipe(Effect.provide(BookTestLayer), Effect.scoped),
  );

  it.effect("commits pending text when the server shuts down, then packs what the session wrote", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const dir = `${yield* fs.makeTempDirectoryScoped({ prefix: "bunsho-book-" })}/书`;
      const before = yield* Effect.gen(function* () {
        const library = yield* Library;
        yield* library.create({ dir, title: "书" });
        const manuscript = yield* library.use(Manuscript);
        yield* manuscript.applyChange({ path: "lore/人物.md", part: "whole", base: "", text: "陆沉\n", source: Writer });
        return yield* commitCount(yield* Git, dir);
      }).pipe(Effect.provide(AppTestLayer));
      const git = yield* Git;
      expect(yield* commitCount(git, dir)).toBe(before + 1);
      expect(yield* git.show(dir, "HEAD", "lore/人物.md")).toEqual(Option.some("陆沉\n"));
      expect((yield* git.run(dir, ["count-objects", "-v"])).stdout).toMatch(/^count: 0$/m);
    }).pipe(Effect.scoped, Effect.provide(Git.layer.pipe(Layer.provideMerge(BunServices.layer)))),
  );

  it.effect("keeps a draft's accepted text out of the writer's commits until the draft is finished", () =>
    Effect.gen(function* () {
      const { dir, git, manuscript } = yield* bookWithChapter;
      const agent = { _tag: "Agent", agent: "claude", draft: "draft/claude-proofread" } as const;
      yield* manuscript.applyChange({ path: CHAPTER, part: "body", base: body0, text: "agent 改的。\n", source: agent });
      // The writer undoes part of it in the editor, saves, switches chapters, and pauses.
      yield* manuscript.applyChange({ path: CHAPTER, part: "body", base: "agent 改的。\n", text: "agent 改的，作者又改。\n", source: Writer });
      yield* manuscript.commitWriting();
      yield* TestClock.adjust("10 minutes");
      expect((yield* git.log(dir, CHAPTER)).map((v) => v.author)).not.toContain("claude");

      yield* manuscript.commitPending([CHAPTER]);
      const [merge] = yield* git.log(dir, CHAPTER);
      expect([merge?.author, merge?.subject]).toEqual(["claude", "合入草稿 draft/claude-proofread"]);
      expect(BookLayout.parseChapter(Option.getOrThrow(yield* git.show(dir, "HEAD", CHAPTER))).body).toBe("agent 改的，作者又改。\n");
    }).pipe(Effect.provide(BookTestLayer), Effect.scoped),
  );
});
