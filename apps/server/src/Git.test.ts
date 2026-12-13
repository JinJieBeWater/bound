import { describe, expect, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import { BunServices } from "@effect/platform-bun";
import { Git } from "./Git.ts";

const TestLayer = Git.layer.pipe(Layer.provideMerge(BunServices.layer));

const claude = { name: "claude", email: "claude@bunsho.local" };

const repo = Effect.gen(function* () {
  const fs = yield* FileSystem.FileSystem;
  const git = yield* Git;
  const dir = yield* fs.makeTempDirectoryScoped({ prefix: "bunsho-git-" });
  yield* git.init(dir);
  return { fs, git, dir };
});

describe("Git", () => {
  it.effect("commits content with an author, without touching the working files", () =>
    Effect.gen(function* () {
      const { fs, git, dir } = yield* repo;
      yield* fs.makeDirectory(`${dir}/chapters`);
      yield* fs.writeFileString(`${dir}/chapters/夜雨入城.md`, "磁盘上的字。\n");

      const sha = yield* git.commit(dir, {
        files: [
          { path: "chapters/夜雨入城.md", content: "提交的字。\n" },
          { path: "notes/人物.md", content: "陆沉\n" },
        ],
        author: claude,
        message: "合入草稿",
      });
      expect(Option.isSome(sha)).toBe(true);

      expect(yield* fs.readFileString(`${dir}/chapters/夜雨入城.md`)).toBe("磁盘上的字。\n");
      expect(yield* git.show(dir, "HEAD", "chapters/夜雨入城.md")).toEqual(Option.some("提交的字。\n"));
      const [version] = yield* git.logFollow(dir, "chapters/夜雨入城.md");
      expect(version).toMatchObject({ author: "claude", email: "claude@bunsho.local", subject: "合入草稿", path: "chapters/夜雨入城.md" });
    }).pipe(Effect.scoped, Effect.provide(TestLayer)),
  );

  it.effect("makes no commit when nothing changed, and deletes files", () =>
    Effect.gen(function* () {
      const { git, dir } = yield* repo;
      const files = [{ path: "a.md", content: "一。\n" }];
      yield* git.commit(dir, { files, author: claude, message: "one" });
      expect(yield* git.commit(dir, { files, author: claude, message: "again" })).toEqual(Option.none());

      yield* git.commit(dir, { files: [{ path: "a.md", content: null }], author: claude, message: "remove" });
      expect(yield* git.show(dir, "HEAD", "a.md")).toEqual(Option.none());
    }).pipe(Effect.scoped, Effect.provide(TestLayer)),
  );

  it.effect("follows a chapter across a rename", () =>
    Effect.gen(function* () {
      const { git, dir } = yield* repo;
      const text = "雨下得很急。青石板路上积起一层薄薄的水。陆沉把斗笠压低，混在挑担的人群里往城门走去。\n";
      yield* git.commit(dir, { files: [{ path: "chapters/旧名.md", content: text }], author: claude, message: "write" });
      yield* git.commit(dir, {
        files: [
          { path: "chapters/旧名.md", content: null },
          { path: "chapters/新名.md", content: text },
        ],
        author: claude,
        message: "rename",
      });
      const versions = yield* git.logFollow(dir, "chapters/新名.md");
      expect(versions.map((v) => [v.subject, v.path])).toEqual([
        ["rename", "chapters/新名.md"],
        ["write", "chapters/旧名.md"],
      ]);
    }).pipe(Effect.scoped, Effect.provide(TestLayer)),
  );

  it.effect("lists draft branches with their changes since the merge base", () =>
    Effect.gen(function* () {
      const { git, dir } = yield* repo;
      yield* git.commit(dir, { files: [{ path: "a.md", content: "一。\n" }], author: claude, message: "base" });
      const base = yield* git.revParse(dir, "HEAD");
      yield* git.run(dir, ["branch", "draft/claude-proofread"]);
      yield* git.run(dir, ["worktree", "add", ".novel/worktrees/claude-proofread", "draft/claude-proofread"]);
      const worktree = `${dir}/.novel/worktrees/claude-proofread`;
      yield* git.commit(worktree, { files: [{ path: "a.md", content: "一！\n" }, { path: "notes/b.md", content: "b\n" }], author: claude, message: "draft" });
      yield* git.commit(dir, { files: [{ path: "c.md", content: "三。\n" }], author: claude, message: "main moved on" });

      const [branch] = yield* git.listBranches(dir, "draft/");
      expect(branch?.name).toBe("draft/claude-proofread");
      expect(yield* git.mergeBase(dir, "HEAD", "draft/claude-proofread")).toBe(base);
      expect(yield* git.diffNameStatus(dir, base, "draft/claude-proofread")).toEqual([
        { status: "M", path: "a.md" },
        { status: "A", path: "notes/b.md" },
      ]);
      expect((yield* git.worktreeList(dir)).find((w) => w.branch === "draft/claude-proofread")?.path).toContain("claude-proofread");

      yield* git.worktreeRemove(dir, worktree);
      yield* git.deleteBranch(dir, "draft/claude-proofread");
      expect(yield* git.listBranches(dir, "draft/")).toEqual([]);
    }).pipe(Effect.scoped, Effect.provide(TestLayer)),
  );
});
