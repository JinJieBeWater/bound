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
      yield* fs.writeFileString(`${dir}/chapters/yeyu01.md`, "磁盘上的字。\n");

      const sha = yield* git.commit(dir, {
        files: [
          { path: "chapters/yeyu01.md", content: "提交的字。\n" },
          { path: "lore/人物.md", content: "陆沉\n" },
        ],
        author: claude,
        message: "合入草稿",
      });
      expect(Option.isSome(sha)).toBe(true);

      expect(yield* fs.readFileString(`${dir}/chapters/yeyu01.md`)).toBe("磁盘上的字。\n");
      expect(yield* git.show(dir, "HEAD", "chapters/yeyu01.md")).toEqual(Option.some("提交的字。\n"));
      const [version] = yield* git.log(dir, "chapters/yeyu01.md");
      expect(version).toMatchObject({ author: "claude", email: "claude@bunsho.local", subject: "合入草稿", path: "chapters/yeyu01.md" });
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

  it.effect("reads trailers back from commit messages, newest first", () =>
    Effect.gen(function* () {
      const { git, dir } = yield* repo;
      yield* git.commit(dir, { files: [{ path: "a.md", content: "一。\n" }, { path: "b.md", content: "二。\n" }], author: claude, message: "write" });
      yield* git.commit(dir, { files: [{ path: "a.md", content: null }], author: claude, message: "删除章：a", trailers: [["Deleted-Chapter", "a"]] });
      const removal = yield* git.revParse(dir, "HEAD");
      yield* git.commit(dir, { files: [{ path: "b.md", content: null }], author: claude, message: "删除章：b\n\n说明里提到 Deleted-Chapter: x 不算", trailers: [["Deleted-Chapter", "b"]] });

      const found = yield* git.trailers(dir, "Deleted-Chapter");
      expect(found.map((t) => t.value)).toEqual(["b", "a"]);
      expect(found[1]?.sha).toBe(removal);
      const [latest] = yield* git.log(dir, "b.md");
      expect(latest?.subject).toBe("删除章：b");
    }).pipe(Effect.scoped, Effect.provide(TestLayer)),
  );

  it.effect("packs loose objects and writes a commit-graph with path filters", () =>
    Effect.gen(function* () {
      const { fs, git, dir } = yield* repo;
      for (const n of [1, 2, 3]) yield* git.commit(dir, { files: [{ path: "a.md", content: `${n}\n` }], author: claude, message: `v${n}` });
      yield* git.maintain(dir);
      expect((yield* git.run(dir, ["count-objects", "-v"])).stdout).toMatch(/^count: 0$/m);
      expect(yield* fs.exists(`${dir}/.git/objects/info/commit-graphs/commit-graph-chain`)).toBe(true);
      expect((yield* git.log(dir, "a.md")).map((v) => v.subject)).toEqual(["v3", "v2", "v1"]);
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
      yield* git.commit(worktree, { files: [{ path: "a.md", content: "一！\n" }, { path: "lore/b.md", content: "b\n" }], author: claude, message: "draft" });
      yield* git.commit(dir, { files: [{ path: "c.md", content: "三。\n" }], author: claude, message: "main moved on" });

      const [branch] = yield* git.listBranches(dir, "draft/");
      expect(branch?.name).toBe("draft/claude-proofread");
      expect(yield* git.mergeBase(dir, "HEAD", "draft/claude-proofread")).toBe(base);
      expect(yield* git.diffNameStatus(dir, base, "draft/claude-proofread")).toEqual([
        { status: "M", path: "a.md" },
        { status: "A", path: "lore/b.md" },
      ]);
      expect((yield* git.worktreeList(dir)).find((w) => w.branch === "draft/claude-proofread")?.path).toContain("claude-proofread");

      yield* git.worktreeRemove(dir, worktree);
      yield* git.deleteBranch(dir, "draft/claude-proofread");
      expect(yield* git.listBranches(dir, "draft/")).toEqual([]);
    }).pipe(Effect.scoped, Effect.provide(TestLayer)),
  );
});
