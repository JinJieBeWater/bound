import { describe, expect, it } from "@effect/vitest";
import { Book } from "./Book.ts";
import * as Effect from "effect/Effect";
import * as Fiber from "effect/Fiber";
import * as PubSub from "effect/PubSub";
import { Drafts } from "./Drafts.ts";
import { History } from "./History.ts";
import * as BookLayout from "./BookLayout.ts";
import { type BookEvent, Events } from "./Events.ts";
import { Git } from "./Git.ts";
import { Manuscript, Writer } from "./Manuscript.ts";
import { Plan } from "./Plan.ts";
import { classifyPath } from "./Watcher.ts";
import { BookTestLayer, watching, writeFile } from "./testing.ts";

const CHAPTER = "chapters/夜雨入城.md";

const takeUntil = <T extends BookEvent["_tag"]>(sub: PubSub.Subscription<BookEvent>, tag: T, match: (e: Extract<BookEvent, { _tag: T }>) => boolean = () => true) =>
  Effect.gen(function* () {
    while (true) {
      const event = yield* PubSub.take(sub);
      if (event._tag === tag && match(event as Extract<BookEvent, { _tag: T }>)) return event as Extract<BookEvent, { _tag: T }>;
    }
  });

const setup = Effect.gen(function* () {
  const { dir } = yield* Book;
  const plan = yield* Plan;
  yield* plan.createVolume({ title: "卷一" });
  yield* plan.createChapter({ volume: "卷一", title: "夜雨入城" });
  return { dir, git: yield* Git, manuscript: yield* Manuscript, events: yield* (yield* Events).subscribe };
});

describe("classifyPath", () => {
  it.each([
    [".git/refs/heads/draft/claude-x", "draftRefs"],
    [".git/packed-refs", "draftRefs"],
    [".git/objects/ab/cdef", "ignore"],
    [".novel/worktrees/claude-x/chapters/a.md", "ignore"],
    ["book.json", "plan"],
    ["chapters/a.md", "manuscript"],
    ["notes/人物.md", "manuscript"],
    ["chapters/.a.md.swp", "ignore"],
  ])("%s is %s", (path, kind) => {
    expect(classifyPath(path)).toBe(kind);
  });
});

describe("Watcher", () => {
  it.effect("commits an outside edit as 外部改动, after the writer's pending words, and tells clients", () =>
    Effect.gen(function* () {
      const { dir, git, manuscript, events } = yield* setup;
      yield* manuscript.applyChange({ path: CHAPTER, part: "body", base: "", text: "作者的字。\n", source: Writer });
      const outside = BookLayout.formatChapter({ outline: "", title: "夜雨入城", body: "作者的字。\n外部编辑器加的一句。\n" });
      yield* writeFile(dir, CHAPTER, outside);

      yield* takeUntil(events, "DocumentChanged", (e) => e.path === CHAPTER);
      const [external, writer] = yield* git.logFollow(dir, CHAPTER);
      expect(external?.author).toBe("外部改动");
      expect(writer?.author).toBe((yield* git.writer(dir)).name);
      expect(yield* manuscript.read({ path: CHAPTER, part: "body" })).toBe("作者的字。\n外部编辑器加的一句。\n");
    }).pipe(Effect.provide(BookTestLayer), Effect.scoped),
  );

  it.effect("does not take the server's own writes for outside ones", () =>
    Effect.gen(function* () {
      const { dir, git, manuscript, events } = yield* setup;
      yield* manuscript.applyChange({ path: CHAPTER, part: "body", base: "", text: "作者的字。\n", source: Writer });
      // Events are handled in order: once this later outside edit is seen, the earlier write was handled too.
      yield* writeFile(dir, "notes/外部.md", "外部。\n");
      yield* takeUntil(events, "DocumentChanged", (e) => e.path === "notes/外部.md");
      expect((yield* git.logFollow(dir, CHAPTER)).map((v) => v.author)).not.toContain("外部改动");
    }).pipe(Effect.provide(BookTestLayer), Effect.scoped),
  );

  it.effect("hears a new draft branch", () =>
    Effect.gen(function* () {
      const { dir, git, events } = yield* setup;
      yield* git.run(dir, ["branch", "draft/claude-proofread"]);
      yield* takeUntil(events, "DraftsChanged");
    }).pipe(Effect.provide(BookTestLayer), Effect.scoped),
  );
});

describe("watch streams", () => {
  it.effect("a document's text follows an outside edit, the drafts list a new branch, versions a commit", () =>
    Effect.gen(function* () {
      const { dir, git, manuscript } = yield* setup;
      const texts = yield* watching(manuscript.watch({ path: CHAPTER, part: "body" }), 2);
      const drafts = yield* watching((yield* Drafts).watch(), 2);
      const versions = yield* watching((yield* History).watchVersions(CHAPTER), 2);

      yield* writeFile(dir, CHAPTER, BookLayout.formatChapter({ outline: "", title: "夜雨入城", body: "外面写的。\n" }));
      expect(yield* Fiber.join(texts)).toEqual(["", "外面写的。\n"]);
      expect(((yield* Fiber.join(versions))[1] ?? [])[0]?.author).toBe("外部改动");

      yield* git.run(dir, ["branch", "draft/claude-proofread"]);
      expect((yield* Fiber.join(drafts)).map((list) => list.map((d) => d.branch))).toEqual([[], ["draft/claude-proofread"]]);
    }).pipe(Effect.provide(BookTestLayer), Effect.scoped),
  );
});
