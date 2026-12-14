import { type ApplyResult, type DocumentPart, InvalidPath, NoBookOpen } from "@bunsho/contracts";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as FiberHandle from "effect/FiberHandle";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Path from "effect/Path";
import * as Semaphore from "effect/Semaphore";
import * as BookLayout from "./BookLayout.ts";
import { Book } from "./Book.ts";
import { Events } from "./Events.ts";
import { type Author, type CommitFile, type CommitInput, Git } from "./Git.ts";
import { decodeBookJson } from "./Book.ts";
import * as Prose from "./Prose.ts";

/** Who wrote a change: decides the commit's author. */
export type Source =
  | { readonly _tag: "Writer" }
  | { readonly _tag: "Agent"; readonly agent: string; readonly draft: string }
  | { readonly _tag: "External" };

export const Writer = { _tag: "Writer" } as const satisfies Source;
export const External: Source = { _tag: "External" };

export const EXTERNAL_AUTHOR: Author = { name: "外部改动", email: "external@bunsho.local" };
export const agentAuthor = (agent: string): Author => ({ name: agent, email: `${agent}@bunsho.local` });

const sameSource = (a: Source, b: Source) =>
  a._tag === b._tag && (a._tag !== "Agent" || (b._tag === "Agent" && a.draft === b.draft));

export const IDLE_COMMIT = "5 minutes";
/** Commits between packing the book's loose objects (see `Git.maintain`). */
export const COMMITS_PER_UPKEEP = 50;

export interface Change {
  readonly path: string;
  readonly part: DocumentPart;
  /** The text the edit started from. */
  readonly base: string;
  readonly text: string;
  readonly source: Source;
}

/** An agent's change whose sentences were rewritten since its base: nothing was written. */
export interface Stale {
  readonly _tag: "Stale";
}

interface Pending {
  readonly source: Source;
  /** The file as the server last wrote it: what gets committed, even if the disk changed since. */
  readonly content: string;
}

const make = Effect.gen(function* () {
  const fs = yield* FileSystem.FileSystem;
  const pathService = yield* Path.Path;
  const git = yield* Git;
  const { dir } = yield* Book;
  const events = yield* Events;
  const pending = new Map<string, Pending>();
  const lastWritten = new Map<string, string>();
  const lock = yield* Semaphore.make(1);
  const idle = yield* FiberHandle.make();
  const bookScope = yield* Effect.scope;
  let commitsSinceUpkeep = 0;
  // Set once the book closes: a write that arrives later must not land without a commit.
  let closed = false;

  /** Runs `effect` with no other write in progress; refuses once the book is closed. */
  const locked = <A, E, R>(effect: Effect.Effect<A, E, R>) =>
    lock.withPermits(1)(Effect.suspend((): Effect.Effect<A, E | NoBookOpen, R> => (closed ? Effect.fail(new NoBookOpen()) : effect)));

  /** Checks that `path` names a Markdown file inside the book (no `..`, not in `.git` or `.novel`, no symlink out). */
  const resolve = Effect.fn("Manuscript.resolve")(function* (path: string, part: DocumentPart) {
    const refuse = (reason: string) => Effect.fail(new InvalidPath({ path, reason }));
    const normalized = pathService.normalize(path);
    if (pathService.isAbsolute(path) || normalized.startsWith("..") || normalized !== path) return yield* refuse("不是书里的相对路径");
    if (!path.endsWith(".md")) return yield* refuse("只能改 Markdown 文件");
    // macOS folders ignore case: `.GIT/x.md` is `.git/x.md`.
    const top = (path.split("/")[0] ?? "").toLowerCase();
    if (top === ".git" || top === BookLayout.APP_DIR) return yield* refuse("这个目录不属于书稿");
    if (part !== "whole" && top !== BookLayout.CHAPTERS_DIR && !(top === BookLayout.VOLUMES_DIR && part !== "outline")) {
      return yield* refuse("只有章分章名、章纲和正文，卷分卷名和卷纲");
    }
    const full = pathService.join(dir, path);
    let existing = full;
    while (!(yield* fs.exists(existing))) existing = pathService.dirname(existing);
    const real = yield* fs.realPath(existing);
    const root = yield* fs.realPath(dir);
    if (real !== root && !real.startsWith(`${root}/`)) return yield* refuse("指向书以外的位置");
    return full;
  });

  /** A file's text, or nothing when it does not exist yet. */
  const readRaw = (full: string) =>
    fs.readFileString(full).pipe(
      Effect.catchIf(
        (e) => e.reason._tag === "NotFound",
        () => Effect.succeed(""),
      ),
    );

  const authorOf = (source: Source) =>
    source._tag === "Writer"
      ? git.writer(dir)
      : Effect.succeed(source._tag === "Agent" ? agentAuthor(source.agent) : EXTERNAL_AUTHOR);

  /** book.json as it is on disk; none when it does not parse (an outside tool broke it). */
  const readOrder = fs.readFileString(pathService.join(dir, BookLayout.BOOK_JSON)).pipe(
    Effect.flatMap(decodeBookJson),
    Effect.option,
    Effect.map(Option.getOrUndefined),
  );

  const messageOf = Effect.fnUntraced(function* (source: Source, files: ReadonlyArray<CommitFile>) {
    if (source._tag === "Agent") return `合入草稿 ${source.draft}`;
    const order = yield* readOrder;
    const names = files.map((f) => BookLayout.label(order, f.path, f.content));
    const shown = names.length > 3 ? `${names.slice(0, 3).join("、")} 等 ${names.length} 处` : names.join("、");
    return `${source._tag === "Writer" ? "写作" : "外部改动"}：${shown}`;
  });

  /** The net change in chapter body words the commit makes, as a `Words: +N` trailer; none when it is zero. */
  const wordsTrailer = Effect.fnUntraced(function* (files: ReadonlyArray<CommitFile>) {
    const chapters = files.filter((f) => f.path.startsWith(`${BookLayout.CHAPTERS_DIR}/`));
    if (chapters.length === 0) return [];
    const before = yield* git.showMany(dir, chapters.map((f) => `HEAD:${f.path}`));
    const words = (raw: string | null) => (raw === null ? 0 : Prose.countWords(BookLayout.readPart(raw, "body")));
    const delta = chapters.reduce((sum, f, i) => sum + words(f.content) - words(Option.getOrNull(before[i] ?? Option.none())), 0);
    return delta === 0 ? [] : [[BookLayout.WORDS, `${delta > 0 ? "+" : ""}${delta}`] as const];
  });

  const commitFiles = Effect.fn("Manuscript.commitFiles")(function* (input: CommitInput) {
    const trailers = [...(input.trailers ?? []), ...(yield* wordsTrailer(input.files))];
    const sha = yield* git.commit(dir, { ...input, trailers });
    if (sha._tag === "Some" && ++commitsSinceUpkeep >= COMMITS_PER_UPKEEP) {
      commitsSinceUpkeep = 0;
      yield* git.maintain(dir).pipe(
        Effect.catchCause((cause) => Effect.logWarning("整理 git 仓库失败", cause)),
        Effect.forkIn(bookScope),
      );
    }
    if (sha._tag === "Some") {
      yield* events.publish({ _tag: "Committed", sha: sha.value, author: input.author.name, paths: input.files.map((f) => f.path) });
    }
  });

  /** Commits pending files (all, or those in `paths`; only the writer's with `writerOnly`), one commit per source. */
  const commitPendingUnlocked = Effect.fn("Manuscript.commitPendingUnlocked")(function* (
    paths?: ReadonlyArray<string>,
    writerOnly = false,
  ) {
    const entries = [...pending].filter(
      ([path, entry]) => (paths === undefined || paths.includes(path)) && (!writerOnly || entry.source._tag === "Writer"),
    );
    const groups: Array<{ source: Source; files: Array<[string, string]> }> = [];
    for (const [path, entry] of entries) {
      const group = groups.find((g) => sameSource(g.source, entry.source));
      if (group) group.files.push([path, entry.content]);
      else groups.push({ source: entry.source, files: [[path, entry.content]] });
    }
    for (const group of groups) {
      const paths = group.files.map(([path]) => path);
      yield* commitFiles({
        files: group.files.map(([path, content]) => ({ path, content })),
        author: yield* authorOf(group.source),
        message: yield* messageOf(group.source, group.files.map(([path, content]) => ({ path, content }))),
      });
      for (const path of paths) pending.delete(path);
    }
  });

  /** Commits everything pending: finishing a draft (with its paths). Closing the book does it too. */
  const commitPending = Effect.fn("Manuscript.commitPending")(function* (paths?: ReadonlyArray<string>) {
    yield* lock.withPermits(1)(commitPendingUnlocked(paths));
  });

  /**
   * Commits the writer's own pending words: after 5 idle minutes, on switching or closing a chapter.
   * A draft under review keeps its accepted text pending until it is finished, so the merge is one commit.
   */
  const commitWriting = Effect.fn("Manuscript.commitWriting")(function* () {
    yield* lock.withPermits(1)(commitPendingUnlocked(undefined, true));
  });

  const idleCommit = Effect.sleep(IDLE_COMMIT).pipe(
    Effect.andThen(commitWriting()),
    Effect.catchCause((cause) => Effect.logWarning("自动提交失败", cause)),
  );

  const apply = Effect.fn("Manuscript.applyChange")(
    function* (input: Change) {
      const full = yield* resolve(input.path, input.part);
      const owner = pending.get(input.path);
      // The writer's edits to a draft's accepted text (an undo) belong to that draft's merge commit.
      const keepOwner = owner?.source._tag === "Agent" && input.source._tag === "Writer";
      if (owner && !keepOwner && !sameSource(owner.source, input.source)) yield* commitPendingUnlocked([input.path]);

      const raw = yield* readRaw(full);
      const disk = BookLayout.readPart(raw, input.part);
      let next: string;
      if (disk === input.base || disk === input.text) {
        next = input.text;
      } else {
        const merged = Prose.merge3(input.base, input.text, disk);
        if (merged._tag === "Clean") {
          next = merged.text;
        } else if (input.source._tag === "Writer") {
          // The writer's sentences win; what they replace stays in history as an external change.
          yield* noticeChangeUnlocked(input.path);
          next = merged.chunks.map((c) => (c._tag === "Ok" ? c.text : c.ours)).join("");
        } else {
          return { _tag: "Stale" } satisfies Stale;
        }
      }

      const content = BookLayout.replacePart(raw, input.part, next);
      if (content !== BookLayout.normalize(raw) || !(yield* fs.exists(full))) {
        yield* fs.makeDirectory(pathService.dirname(full), { recursive: true });
        yield* fs.writeFileString(full, content);
        lastWritten.set(input.path, content);
        yield* events.publish({ _tag: "Written", path: input.path });
        const source = keepOwner && pending.get(input.path) === owner ? owner.source : input.source;
        pending.set(input.path, { source, content });
        if (input.source._tag === "Writer") yield* FiberHandle.run(idle, idleCommit);
      }
      return { _tag: "Saved", text: next } satisfies ApplyResult;
    },
    locked,
  );

  type Applied = Effect.Success<ReturnType<typeof apply>>;
  type ApplyError = Effect.Error<ReturnType<typeof apply>>;
  /** Writes an edit merged by sentence with the file as it is now. Only an agent's change can come back `Stale`. */
  function applyChange(input: Change & { readonly source: { readonly _tag: "Writer" } }): Effect.Effect<ApplyResult, ApplyError>;
  function applyChange(input: Change): Effect.Effect<Applied, ApplyError>;
  function applyChange(input: Change) {
    return apply(input);
  }

  /**
   * Structure edits (book.json, new, renamed or deleted files), written and committed at once as the writer.
   * `build` reads the book and decides the files inside the lock, so concurrent edits and saves cannot interleave.
   */
  const writeStructure = <A, E>(build: Effect.Effect<Omit<CommitInput, "author"> & { result: A }, E>) =>
    locked(
      Effect.gen(function* () {
        const { files, message, trailers, result } = yield* build;
        yield* commitPendingUnlocked(files.map((f) => f.path));
        for (const file of files) {
          const full = pathService.join(dir, file.path);
          if (file.content === null) {
            yield* fs.remove(full, { force: true });
            lastWritten.delete(file.path);
          } else {
            yield* fs.makeDirectory(pathService.dirname(full), { recursive: true });
            yield* fs.writeFileString(full, file.content);
            lastWritten.set(file.path, file.content);
          }
        }
        yield* commitFiles({ files, author: yield* git.writer(dir), message, ...(trailers ? { trailers } : {}) });
        for (const file of files) yield* events.publish({ _tag: "Written", path: file.path });
        return result;
      }),
    ).pipe(Effect.withSpan("Manuscript.writeStructure"));

  /**
   * Called when `path` may have changed on disk. A change the server did not write is external:
   * the writer's pending text is committed first, then the disk content as `外部改动`. Returns whether it was external.
   */
  const noticeChangeUnlocked = Effect.fn("Manuscript.noticeChange")(function* (path: string) {
    const full = pathService.join(dir, path);
    const disk = (yield* fs.exists(full)) ? BookLayout.normalize(yield* fs.readFileString(full)) : null;
    const known = lastWritten.has(path)
      ? (lastWritten.get(path) ?? null)
      : yield* Effect.map(git.show(dir, "HEAD", path), (c) => (c._tag === "Some" ? BookLayout.normalize(c.value) : null));
    if (disk === known) return false;
    yield* commitPendingUnlocked([path]);
    const files = [{ path, content: disk }];
    yield* commitFiles({ files, author: EXTERNAL_AUTHOR, message: yield* messageOf(External, files) });
    if (disk === null) lastWritten.delete(path);
    else lastWritten.set(path, disk);
    yield* Effect.logInfo(`外部改动：${path}`);
    return true;
  });

  const noticeChange = (path: string) => locked(noticeChangeUnlocked(path));

  const read = Effect.fn("Manuscript.read")(function* (input: { path: string; part: DocumentPart }) {
    const full = yield* resolve(input.path, input.part);
    return BookLayout.readPart(yield* readRaw(full), input.part);
  });

  // The writer's last words survive closing the book and quitting; a folder that vanished meanwhile only gets a log line.
  // Then what the session wrote is packed: the count of commits since the last upkeep starts over on every open.
  yield* Effect.addFinalizer(() =>
    lock.withPermits(1)(
      commitPendingUnlocked().pipe(
        Effect.catchCause((cause) => Effect.logError("关闭书时提交失败", cause)),
        Effect.ensuring(Effect.sync(() => (closed = true))),
      ),
    ).pipe(
      Effect.andThen(Effect.suspend(() => (commitsSinceUpkeep > 0 ? git.maintain(dir) : Effect.void))),
      Effect.catchCause((cause) => Effect.logWarning("整理 git 仓库失败", cause)),
    ),
  );

  return {
    resolve,
    read,
    applyChange,
    commitPending,
    commitWriting,
    writeStructure,
    noticeChange,
    /** Runs `effect` while no write is half done: a read of several files sees one state of the book. */
    snapshot: <A, E, R>(effect: Effect.Effect<A, E, R>) => lock.withPermits(1)(effect),
    /** A document part's text now, and after every write to its file, by the server or from outside. */
    watch: (input: { path: string; part: DocumentPart }) =>
      events.watch(read(input), (e) => (e._tag === "Written" || e._tag === "DocumentChanged") && e.path === input.path),
    /** Who wrote a file since its last commit. */
    pendingSource: (path: string) => pending.get(path)?.source,
  };
});

/** The one way manuscript text reaches the disk: editor saves, draft merges, restores. */
export class Manuscript extends Context.Service<Manuscript, Effect.Success<typeof make>>()("bunsho/Manuscript") {
  static readonly layer = Layer.effect(Manuscript, make);
}
