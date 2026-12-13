import { describe, expect, it } from "@effect/vitest";
import { Book } from "./Book.ts";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Option from "effect/Option";
import { Drafts } from "./Drafts.ts";
import { Git } from "./Git.ts";
import { Manuscript, Writer } from "./Manuscript.ts";
import { Plan } from "./Plan.ts";
import { readFile, BookTestLayer, writeFile } from "./testing.ts";

const CHAPTER = "chapters/夜雨入城.md";
const BRANCH = "draft/claude-proofread";
const body = "雨下的很急。他走进城门。\n\n守卫没有抬头。\n\n陆沉松了口气。\n\n城门口贴着告示。\n";

/** A book with one committed chapter, and an agent's draft made the way the book's AGENTS.md says. */
const bookWithDraft = Effect.gen(function* () {
  const { dir } = yield* Book;
  const plan = yield* Plan;
  const manuscript = yield* Manuscript;
  const git = yield* Git;
  yield* plan.createVolume({ title: "卷一" });
  yield* plan.createChapter({ volume: "卷一", title: "夜雨入城" });
  yield* manuscript.applyChange({ path: CHAPTER, part: "body", base: "", text: body, source: Writer });
  yield* manuscript.commitPending();

  const worktree = `${dir}/.novel/worktrees/claude-proofread`;
  yield* git.run(dir, ["worktree", "add", ".novel/worktrees/claude-proofread", "-b", BRANCH]);
  const original = yield* readFile(worktree, CHAPTER);
  const edited = original.replace("雨下的很急。", "雨下得很急。").replace("城门口贴着告示。", "城门口贴着一张告示。");
  yield* writeFile(worktree, CHAPTER, edited);
  yield* writeFile(worktree, "notes/人物.md", "# 陆沉\n\n主角。\n");
  yield* writeFile(worktree, "chapters/番外.md", "# 番外\n\n正文。\n");
  // Agents commit with the machine's git identity; the draft's author comes from the branch name.
  yield* git.run(worktree, ["add", "-A"]);
  yield* git.run(worktree, ["commit", "-q", "-m", "校对"]);
  return { dir, worktree, git, manuscript, drafts: yield* Drafts, fs: yield* FileSystem.FileSystem };
});

describe("Drafts", () => {
  it.effect("lists drafts by branch, with the agent from the branch name", () =>
    Effect.gen(function* () {
      const { drafts } = yield* bookWithDraft;
      const [draft] = yield* drafts.list();
      expect(draft).toMatchObject({ branch: BRANCH, agent: "claude", task: "proofread" });
    }).pipe(Effect.provide(BookTestLayer), Effect.scoped),
  );

  it.effect("opens a draft as paragraph changes, a new note, and unsupported structure changes", () =>
    Effect.gen(function* () {
      const { drafts } = yield* bookWithDraft;
      const review = yield* drafts.open(BRANCH);
      const byPath = Object.fromEntries(review.files.map((f) => [f.path, f]));
      expect(byPath[CHAPTER]?.kind).toBe("modify");
      expect(byPath[CHAPTER]?.changes.map((c) => [c.hunk.fromText, c.hunk.toText])).toEqual([
        ["雨下的很急。他走进城门。", "雨下得很急。他走进城门。"],
        ["城门口贴着告示。", "城门口贴着一张告示。"],
      ]);
      expect(byPath[CHAPTER]?.changes[0]?.diff).toContainEqual({ kind: "added", text: "得" });
      expect(byPath["notes/人物.md"]).toMatchObject({ kind: "add", changes: [{ state: "open" }] });
      expect(byPath["chapters/番外.md"]?.kind).toBe("unsupported");
      expect(review.finished).toBe(false);
    }).pipe(Effect.provide(BookTestLayer), Effect.scoped),
  );

  it.effect("merges accepted changes around the writer's unsaved words, commits as the agent, and cleans up", () =>
    Effect.gen(function* () {
      const { dir, worktree, git, manuscript, drafts, fs } = yield* bookWithDraft;
      // Meanwhile the writer keeps writing in another paragraph; not committed yet.
      const writerBody = body.replace("陆沉松了口气。", "陆沉松了口气，摸了摸怀里的信。");
      yield* manuscript.applyChange({ path: CHAPTER, part: "body", base: body, text: writerBody, source: Writer });

      const review = yield* drafts.open(BRANCH);
      const [first, second] = review.files.find((f) => f.path === CHAPTER)!.changes;
      const note = review.files.find((f) => f.path === "notes/人物.md")!.changes[0]!;
      yield* drafts.accept(BRANCH, first!.id);
      yield* drafts.reject(BRANCH, second!.id);
      const done = yield* drafts.accept(BRANCH, note.id);

      expect(done.finished).toBe(true);
      expect(yield* manuscript.read({ path: CHAPTER, part: "body" })).toBe(
        "雨下得很急。他走进城门。\n\n守卫没有抬头。\n\n陆沉松了口气，摸了摸怀里的信。\n\n城门口贴着告示。\n",
      );
      expect(yield* readFile(dir, "notes/人物.md")).toBe("# 陆沉\n\n主角。\n");

      const [merge, writerCommit] = yield* git.logFollow(dir, CHAPTER);
      expect([merge?.author, merge?.subject]).toEqual(["claude", `合入草稿 ${BRANCH}`]);
      expect(writerCommit?.author).toBe((yield* git.writer(dir)).name);
      expect(Option.getOrThrow(yield* git.show(dir, `${writerCommit!.sha}`, CHAPTER))).toContain("摸了摸怀里的信");
      expect((yield* git.run(dir, ["status", "--porcelain"])).stdout).toBe("");

      expect(yield* drafts.list()).toEqual([]);
      expect(yield* fs.exists(worktree)).toBe(false);
    }).pipe(Effect.provide(BookTestLayer), Effect.scoped),
  );

  it.effect("marks a change stale when the writer rewrote the same sentence", () =>
    Effect.gen(function* () {
      const { manuscript, drafts } = yield* bookWithDraft;
      yield* manuscript.applyChange({ path: CHAPTER, part: "body", base: body, text: body.replace("雨下的很急。", "雨下个不停。"), source: Writer });
      const review = yield* drafts.open(BRANCH);
      const first = review.files.find((f) => f.path === CHAPTER)!.changes[0]!;
      const after = yield* drafts.accept(BRANCH, first.id);
      expect(after.files.find((f) => f.path === CHAPTER)!.changes[0]!.state).toBe("stale");
      expect(yield* manuscript.read({ path: CHAPTER, part: "body" })).toContain("雨下个不停。");
    }).pipe(Effect.provide(BookTestLayer), Effect.scoped),
  );

  it.effect("discards a draft: open changes are dropped, the branch and worktree go", () =>
    Effect.gen(function* () {
      const { dir, git, manuscript, drafts, fs, worktree } = yield* bookWithDraft;
      const before = (yield* git.logFollow(dir, CHAPTER)).length;
      yield* drafts.discard(BRANCH);
      expect(yield* manuscript.read({ path: CHAPTER, part: "body" })).toBe(body);
      expect((yield* git.logFollow(dir, CHAPTER)).length).toBe(before);
      expect(yield* drafts.list()).toEqual([]);
      expect(yield* fs.exists(worktree)).toBe(false);
    }).pipe(Effect.provide(BookTestLayer), Effect.scoped),
  );
});
