import * as Context from "effect/Context";
import * as Data from "effect/Data";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Semaphore from "effect/Semaphore";
import * as Stream from "effect/Stream";
import { ChildProcess, ChildProcessSpawner } from "effect/process";

export class GitError extends Data.TaggedError("GitError")<{
  readonly args: ReadonlyArray<string>;
  readonly code: number;
  readonly stderr: string;
}> {
  override get message() {
    return `git ${this.args.join(" ")} exited with ${this.code}: ${this.stderr.trim()}`;
  }
}

export interface Author {
  readonly name: string;
  readonly email: string;
}

/** A file to commit: its content, or null to delete it. Content need not be on disk. */
export interface CommitFile {
  readonly path: string;
  readonly content: string | null;
}

/** A commit's text: `message` for people, `trailers` (`Key: value` lines at the end) for the app to read back. */
export interface CommitInput {
  readonly files: ReadonlyArray<CommitFile>;
  readonly author: Author;
  readonly message: string;
  readonly trailers?: ReadonlyArray<readonly [key: string, value: string]>;
}

export interface Trailer {
  readonly sha: string;
  /** The commit before it: where a file it deleted can still be read. */
  readonly parent: string;
  readonly value: string;
}

export interface Version {
  readonly sha: string;
  readonly author: string;
  readonly email: string;
  /** ISO 8601. */
  readonly date: string;
  readonly subject: string;
  readonly path: string;
}

export interface Branch {
  readonly name: string;
  readonly sha: string;
}

export interface NameStatus {
  /** `A`, `M`, `D`, or `R` (renamed, `from` set). */
  readonly status: string;
  readonly path: string;
  readonly from?: string;
}

export interface Worktree {
  readonly path: string;
  readonly branch: string | undefined;
}

interface RunOptions {
  readonly stdin?: string;
  readonly env?: Record<string, string>;
  /** Exit codes that are answers rather than failures (`cat-file -e` → 1). */
  readonly okCodes?: ReadonlyArray<number>;
}

interface RunResult {
  readonly stdout: string;
  readonly code: number;
}

const FALLBACK_WRITER: Author = { name: "bunsho", email: "writer@bunsho.local" };
const EMPTY_TREE = "4b825dc642cb6eb9a060e54bf8d69288fbee4904";

const make = Effect.gen(function* () {
  const spawner = yield* ChildProcessSpawner.ChildProcessSpawner;
  const fs = yield* FileSystem.FileSystem;
  // HEAD is read, then moved: two commits at once would race on it.
  const commitLock = yield* Semaphore.make(1);
  let indexCounter = 0;

  const run = Effect.fn("Git.run")(
    function* (dir: string, args: ReadonlyArray<string>, options: RunOptions = {}) {
      const child = yield* spawner.spawn(
        ChildProcess.make("git", ["-c", "core.quotepath=false", ...args], {
          cwd: dir,
          env: { GIT_TERMINAL_PROMPT: "0", ...options.env },
          extendEnv: true,
          stdin: options.stdin === undefined ? "ignore" : "pipe",
          stdout: "pipe",
          stderr: "pipe",
        }),
      );
      const feed =
        options.stdin === undefined ? Effect.void : Stream.run(Stream.encodeText(Stream.make(options.stdin)), child.stdin);
      const [stdout, stderr, code] = yield* Effect.all(
        [
          Stream.mkString(Stream.decodeText(child.stdout)),
          Stream.mkString(Stream.decodeText(child.stderr)),
          child.exitCode,
          feed,
        ],
        { concurrency: "unbounded" },
      );
      if (code !== 0 && !(options.okCodes ?? []).includes(code)) {
        return yield* new GitError({ args, code, stderr });
      }
      return { stdout, code } satisfies RunResult;
    },
    Effect.scoped,
    (effect, _dir: string, args: ReadonlyArray<string>, _options?: RunOptions) =>
      Effect.catchTag(effect, "PlatformError", (cause) => Effect.fail(new GitError({ args, code: -1, stderr: cause.message }))),
  );

  const out = (dir: string, args: ReadonlyArray<string>, options?: RunOptions) =>
    Effect.map(run(dir, args, options), (r) => r.stdout);

  const revParse = (dir: string, rev: string) => Effect.map(out(dir, ["rev-parse", "--verify", rev]), (s) => s.trim());

  const head = (dir: string) =>
    Effect.map(run(dir, ["rev-parse", "--verify", "-q", "HEAD"], { okCodes: [1] }), (r) =>
      r.code === 0 ? Option.some(r.stdout.trim()) : Option.none<string>(),
    );

  const configValue = (dir: string, key: string) =>
    Effect.map(run(dir, ["config", "--get", key], { okCodes: [1] }), (r) => r.stdout.trim());

  /** The writer is whoever git is configured as in this book; bunsho's own name when git has no identity. */
  const writer = Effect.fn("Git.writer")(function* (dir: string) {
    const name = yield* configValue(dir, "user.name");
    const email = yield* configValue(dir, "user.email");
    return name && email ? { name, email } : FALLBACK_WRITER;
  });

  /** Commits `files` on top of HEAD without touching the working tree; none when nothing changed. */
  const commit = Effect.fn("Git.commit")(
    function* (dir: string, input: CommitInput) {
      const committer = yield* writer(dir);
      const parent = yield* head(dir);
      const indexFile = (yield* out(dir, ["rev-parse", "--path-format=absolute", "--git-path", `bunsho-index-${process.pid}-${++indexCounter}`])).trim();
      // A private index lets us commit text that is not on disk (the writer's words before an external edit).
      const env = { GIT_INDEX_FILE: indexFile };
      return yield* Effect.gen(function* () {
        yield* run(dir, Option.isSome(parent) ? ["read-tree", parent.value] : ["read-tree", "--empty"], { env });
        const lines: string[] = [];
        for (const file of input.files) {
          if (file.content === null) {
            lines.push(`0 ${"0".repeat(40)}\t${file.path}`);
          } else {
            const blob = (yield* out(dir, ["hash-object", "-w", "--stdin"], { stdin: file.content })).trim();
            lines.push(`100644 ${blob}\t${file.path}`);
          }
        }
        yield* run(dir, ["update-index", "--index-info"], { env, stdin: `${lines.join("\n")}\n` });
        const tree = (yield* out(dir, ["write-tree"], { env })).trim();
        const parentTree = Option.isSome(parent) ? yield* revParse(dir, `${parent.value}^{tree}`) : EMPTY_TREE;
        if (tree === parentTree) return Option.none<string>();
        const trailers = (input.trailers ?? []).map(([key, value]) => `${key}: ${value}`).join("\n");
        const message = trailers === "" ? input.message : `${input.message}\n\n${trailers}`;
        const sha = (yield* out(
          dir,
          ["commit-tree", tree, ...(Option.isSome(parent) ? ["-p", parent.value] : []), "-m", message],
          {
            env: {
              GIT_AUTHOR_NAME: input.author.name,
              GIT_AUTHOR_EMAIL: input.author.email,
              GIT_COMMITTER_NAME: committer.name,
              GIT_COMMITTER_EMAIL: committer.email,
            },
          },
        )).trim();
        yield* run(dir, ["update-ref", "-m", input.message, "HEAD", sha, ...(Option.isSome(parent) ? [parent.value] : [])]);
        // Keep the book's own index in step with HEAD for the paths we committed.
        yield* run(dir, ["reset", "-q", "--", ...input.files.map((f) => f.path)], { okCodes: [1] });
        yield* Effect.logInfo(`提交 ${sha.slice(0, 7)}：${input.message}`).pipe(Effect.annotateLogs({ author: input.author.name }));
        return Option.some(sha);
      }).pipe(Effect.ensuring(fs.remove(indexFile).pipe(Effect.ignore)));
    },
    commitLock.withPermits(1),
  );

  /** A file's content in `rev`; none when it is not there. */
  const show = Effect.fn("Git.show")(function* (dir: string, rev: string, path: string) {
    const r = yield* run(dir, ["cat-file", "-p", `${rev}:${path}`], { okCodes: [128] });
    return r.code === 0 ? Option.some(r.stdout) : Option.none<string>();
  });

  /** Several files at once (`<rev>:<path>` each), in one git process; none for each that is not there. */
  const showMany = Effect.fn("Git.showMany")(function* (dir: string, specs: ReadonlyArray<string>) {
    if (specs.length === 0) return [];
    // Sizes in the batch output count bytes, so the text is cut as bytes.
    const bytes = Buffer.from(yield* out(dir, ["cat-file", "--batch"], { stdin: `${specs.join("\n")}\n` }));
    const result: Array<Option.Option<string>> = [];
    let at = 0;
    for (let i = 0; i < specs.length; i++) {
      const lineEnd = bytes.indexOf(10, at);
      const header = bytes.subarray(at, lineEnd).toString();
      at = lineEnd + 1;
      const match = / blob (\d+)$/.exec(header);
      if (!match) {
        result.push(Option.none());
        continue;
      }
      const size = Number(match[1]);
      result.push(Option.some(bytes.subarray(at, at + size).toString()));
      at += size + 1;
    }
    return result;
  });

  /** The versions of `path` in `rev` (HEAD by default), newest first. Paths never change, so no `--follow`. */
  const log = Effect.fn("Git.log")(function* (dir: string, path: string, rev = "HEAD") {
    const stdout = yield* out(dir, ["log", "--format=%x1e%H%x1f%an%x1f%ae%x1f%aI%x1f%s", rev, "--", path]);
    return stdout
      .split("\x1e")
      .filter((record) => record.trim() !== "")
      .map((record): Version => {
        const [sha = "", author = "", email = "", date = "", subject = ""] = record.trim().split("\x1f");
        return { sha, author, email, date, subject, path };
      });
  });

  /** The commits in `rev` touching any of `paths`, newest first, each with the ones of `paths` it touched. */
  const logPaths = Effect.fn("Git.logPaths")(function* (dir: string, paths: ReadonlyArray<string>, rev = "HEAD") {
    const stdout = yield* out(dir, ["log", "--format=%x1e%H%x1f%an%x1f%ae%x1f%aI%x1f%s", "--name-only", rev, "--", ...paths]);
    return stdout
      .split("\x1e")
      .filter((record) => record.trim() !== "")
      .map((record) => {
        const [header = "", ...files] = record.split("\n");
        const [sha = "", author = "", email = "", date = "", subject = ""] = header.split("\x1f");
        return { sha, author, email, date, subject, files: files.map((f) => f.trim()).filter((f) => paths.includes(f)) };
      });
  });

  /** Every value of trailer `key` in the history, newest first. Reads commit messages only, so it stays fast on long histories. */
  const trailers = Effect.fn("Git.trailers")(function* (dir: string, key: string) {
    const stdout = yield* out(dir, [
      "log",
      `--grep=^${key}: `,
      `--format=%x1e%H%x1f%P%x1f%(trailers:key=${key},valueonly,separator=%x1f)`,
    ]);
    return stdout
      .split("\x1e")
      .filter((record) => record.trim() !== "")
      .flatMap((record): Trailer[] => {
        const [sha = "", parent = "", ...values] = record.trim().split("\x1f");
        return values.filter((v) => v !== "").map((value) => ({ sha, parent, value: value.trim() }));
      });
  });

  /**
   * Packs loose objects and updates the commit-graph with path filters: each commit writes a new `chapters/` tree,
   * and per-file history is slow without the filters. Holds the commit lock so it never races a commit on HEAD.
   */
  const maintain = Effect.fn("Git.maintain")(
    function* (dir: string) {
      yield* run(dir, ["repack", "-d", "-q"]);
      yield* run(dir, ["commit-graph", "write", "--reachable", "--changed-paths", "--split"]);
      yield* run(dir, ["-c", "gc.autoDetach=false", "gc", "--auto", "--quiet"]);
    },
    commitLock.withPermits(1),
  );

  const listBranches = Effect.fn("Git.listBranches")(function* (dir: string, prefix: string) {
    const stdout = yield* out(dir, ["for-each-ref", "--format=%(refname:short)%00%(objectname)", `refs/heads/${prefix}`]);
    return stdout
      .split("\n")
      .filter((l) => l !== "")
      .map((l): Branch => {
        const [name = "", sha = ""] = l.split("\0");
        return { name, sha };
      });
  });

  const diffNameStatus = Effect.fn("Git.diffNameStatus")(function* (dir: string, from: string, to: string) {
    const parts = (yield* out(dir, ["diff", "--name-status", "-M", "-z", from, to])).split("\0").filter((p) => p !== "");
    const result: NameStatus[] = [];
    for (let i = 0; i < parts.length; ) {
      const status = parts[i++]!;
      if (status.startsWith("R") || status.startsWith("C")) {
        const from = parts[i++]!;
        result.push({ status: status[0]!, from, path: parts[i++]! });
      } else {
        result.push({ status, path: parts[i++]! });
      }
    }
    return result;
  });

  const worktreeList = Effect.fn("Git.worktreeList")(function* (dir: string) {
    const stdout = yield* out(dir, ["worktree", "list", "--porcelain"]);
    return stdout
      .split("\n\n")
      .filter((block) => block.trim() !== "")
      .map((block): Worktree => {
        const lines = block.split("\n");
        const path = lines.find((l) => l.startsWith("worktree "))?.slice("worktree ".length) ?? "";
        const branch = lines.find((l) => l.startsWith("branch "))?.slice("branch refs/heads/".length);
        return { path, branch };
      });
  });

  return {
    run,
    revParse,
    writer,
    commit,
    show,
    showMany,
    log,
    logPaths,
    trailers,
    maintain,
    listBranches,
    diffNameStatus,
    worktreeList,
    init: Effect.fn("Git.init")(function* (dir: string) {
      yield* run(dir, ["init", "-q", "-b", "main"]);
    }),
    mergeBase: Effect.fn("Git.mergeBase")(function* (dir: string, a: string, b: string) {
      return (yield* out(dir, ["merge-base", a, b])).trim();
    }),
    deleteBranch: Effect.fn("Git.deleteBranch")(function* (dir: string, name: string) {
      yield* run(dir, ["branch", "-D", name]);
    }),
    worktreeRemove: Effect.fn("Git.worktreeRemove")(function* (dir: string, path: string) {
      yield* run(dir, ["worktree", "remove", "--force", path]);
    }),
    worktreePrune: Effect.fn("Git.worktreePrune")(function* (dir: string) {
      yield* run(dir, ["worktree", "prune"]);
    }),
  };
});

/** The book's history, through the system git command line. Every failure is a `GitError`. */
export class Git extends Context.Service<Git, Effect.Success<typeof make>>()("bunsho/Git") {
  static readonly layer = Layer.effect(Git, make);
}
