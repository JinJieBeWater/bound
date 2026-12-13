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

export interface Version {
  readonly sha: string;
  readonly author: string;
  readonly email: string;
  /** ISO 8601. */
  readonly date: string;
  readonly subject: string;
  /** The file's path in this commit (it changes across renames). */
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

  const run = (dir: string, args: ReadonlyArray<string>, options: RunOptions = {}) =>
    Effect.gen(function* () {
      const fullArgs = ["-c", "core.quotepath=false", ...args];
      const child = yield* spawner.spawn(
        ChildProcess.make("git", fullArgs, {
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
    }).pipe(
      Effect.scoped,
      Effect.catchTag("PlatformError", (cause) => Effect.fail(new GitError({ args, code: -1, stderr: String(cause) }))),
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
  const writer = (dir: string) =>
    Effect.gen(function* () {
      const name = yield* configValue(dir, "user.name");
      const email = yield* configValue(dir, "user.email");
      return name && email ? { name, email } : FALLBACK_WRITER;
    });

  const commit = (dir: string, input: { files: ReadonlyArray<CommitFile>; author: Author; message: string }) =>
    Effect.gen(function* () {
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
        const sha = (yield* out(
          dir,
          ["commit-tree", tree, ...(Option.isSome(parent) ? ["-p", parent.value] : []), "-m", input.message],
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
        return Option.some(sha);
      }).pipe(Effect.ensuring(fs.remove(indexFile).pipe(Effect.ignore)));
    }).pipe(commitLock.withPermits(1));

  const show = (dir: string, rev: string, path: string) =>
    Effect.map(run(dir, ["cat-file", "-p", `${rev}:${path}`], { okCodes: [128] }), (r) =>
      r.code === 0 ? Option.some(r.stdout) : Option.none<string>(),
    );

  const logFollow = (dir: string, path: string) =>
    Effect.map(
      out(dir, ["log", "--follow", "--format=%x1e%H%x1f%an%x1f%ae%x1f%aI%x1f%s", "--name-only", "--", path]),
      (stdout): Version[] =>
        stdout
          .split("\x1e")
          .filter((record) => record.trim() !== "")
          .map((record) => {
            const [header = "", ...rest] = record.split("\n");
            const [sha = "", author = "", email = "", date = "", subject = ""] = header.split("\x1f");
            const file = rest.map((l) => l.trim()).find((l) => l !== "") ?? path;
            return { sha, author, email, date, subject, path: file };
          }),
    );

  const listBranches = (dir: string, prefix: string) =>
    Effect.map(out(dir, ["for-each-ref", "--format=%(refname:short)%00%(objectname)", `refs/heads/${prefix}`]), (stdout): Branch[] =>
      stdout
        .split("\n")
        .filter((l) => l !== "")
        .map((l) => {
          const [name = "", sha = ""] = l.split("\0");
          return { name, sha };
        }),
    );

  const diffNameStatus = (dir: string, from: string, to: string) =>
    Effect.map(out(dir, ["diff", "--name-status", "-M", "-z", from, to]), (stdout): NameStatus[] => {
      const parts = stdout.split("\0").filter((p) => p !== "");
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

  const worktreeList = (dir: string) =>
    Effect.map(out(dir, ["worktree", "list", "--porcelain"]), (stdout): Worktree[] =>
      stdout
        .split("\n\n")
        .filter((block) => block.trim() !== "")
        .map((block) => {
          const lines = block.split("\n");
          const path = lines.find((l) => l.startsWith("worktree "))?.slice("worktree ".length) ?? "";
          const branch = lines.find((l) => l.startsWith("branch "))?.slice("branch refs/heads/".length);
          return { path, branch };
        }),
    );

  return {
    run,
    revParse,
    head,
    writer,
    commit,
    show,
    logFollow,
    listBranches,
    diffNameStatus,
    worktreeList,
    init: (dir: string) => Effect.asVoid(run(dir, ["init", "-q", "-b", "main"])),
    isRepo: (dir: string) =>
      Effect.map(run(dir, ["rev-parse", "--show-toplevel"], { okCodes: [128] }), (r) => r.code === 0),
    mergeBase: (dir: string, a: string, b: string) => Effect.map(out(dir, ["merge-base", a, b]), (s) => s.trim()),
    deleteBranch: (dir: string, name: string) => Effect.asVoid(run(dir, ["branch", "-D", name])),
    worktreeRemove: (dir: string, path: string) => Effect.asVoid(run(dir, ["worktree", "remove", "--force", path])),
    worktreePrune: (dir: string) => Effect.asVoid(run(dir, ["worktree", "prune"])),
  };
});

/** The book's history, through the system git command line. */
export class Git extends Context.Service<Git, Effect.Success<typeof make>>()("bunsho/Git") {
  static readonly layer = Layer.effect(Git, make);
}
