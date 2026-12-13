import { type ApplyResult, type DocumentPart, InvalidPath } from "@bunsho/contracts";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as FiberHandle from "effect/FiberHandle";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Path from "effect/Path";
import * as Semaphore from "effect/Semaphore";
import * as BookLayout from "./BookLayout.ts";
import { CurrentBook } from "./Book.ts";
import { Events } from "./Events.ts";
import { type Author, Git } from "./Git.ts";
import * as Prose from "./Prose.ts";

/** Who wrote a change: decides the commit's author. */
export type Source =
  | { readonly _tag: "Writer" }
  | { readonly _tag: "Agent"; readonly agent: string; readonly draft: string }
  | { readonly _tag: "External" };

export const Writer: Source = { _tag: "Writer" };
export const External: Source = { _tag: "External" };

export const EXTERNAL_AUTHOR: Author = { name: "外部改动", email: "external@bunsho.local" };
export const agentAuthor = (agent: string): Author => ({ name: agent, email: `${agent}@bunsho.local` });

const sameSource = (a: Source, b: Source) =>
  a._tag === b._tag && (a._tag !== "Agent" || (b._tag === "Agent" && a.draft === b.draft));

export const IDLE_COMMIT = "5 minutes";

interface Pending {
  readonly source: Source;
  /** The file as the server last wrote it: what gets committed, even if the disk changed since. */
  readonly content: string;
}

const make = Effect.gen(function* () {
  const fs = yield* FileSystem.FileSystem;
  const pathService = yield* Path.Path;
  const git = yield* Git;
  const current = yield* CurrentBook;
  const pending = new Map<string, Pending>();
  const lastWritten = new Map<string, string>();
  const lock = yield* Semaphore.make(1);
  const idle = yield* FiberHandle.make();
  const events = yield* Events;

  /** Checks that `path` names a Markdown file inside the book (no `..`, not in `.git` or `.novel`, no symlink out). */
  const resolve = (dir: string, path: string, part: DocumentPart) =>
    Effect.gen(function* () {
      const refuse = (reason: string) => Effect.fail(new InvalidPath({ path, reason }));
      const normalized = pathService.normalize(path);
      if (pathService.isAbsolute(path) || normalized.startsWith("..") || normalized !== path) return yield* refuse("不是书里的相对路径");
      if (!path.endsWith(".md")) return yield* refuse("只能改 Markdown 文件");
      // macOS folders ignore case: `.GIT/x.md` is `.git/x.md`.
      const top = (path.split("/")[0] ?? "").toLowerCase();
      if (top === ".git" || top === BookLayout.APP_DIR) return yield* refuse("这个目录不属于书稿");
      if (part !== "whole" && top !== BookLayout.CHAPTERS_DIR) return yield* refuse("只有章节分正文和章纲");
      const full = pathService.join(dir, path);
      let existing = full;
      while (!(yield* fs.exists(existing).pipe(Effect.orDie))) existing = pathService.dirname(existing);
      const real = yield* fs.realPath(existing).pipe(Effect.orDie);
      const root = yield* fs.realPath(dir).pipe(Effect.orDie);
      if (real !== root && !real.startsWith(`${root}/`)) return yield* refuse("指向书以外的位置");
      return full;
    });

  const readRaw = (full: string) => fs.readFileString(full).pipe(Effect.orElseSucceed(() => ""));

  const authorOf = (dir: string, source: Source) =>
    source._tag === "Writer"
      ? git.writer(dir)
      : Effect.succeed(source._tag === "Agent" ? agentAuthor(source.agent) : EXTERNAL_AUTHOR);

  const messageOf = (source: Source, paths: ReadonlyArray<string>) => {
    const names = paths.map((p) => pathService.basename(p, ".md")).join("、");
    return source._tag === "Writer" ? `写作：${names}` : source._tag === "Agent" ? `合入草稿 ${source.draft}` : `外部改动：${names}`;
  };

  const commitFiles = (dir: string, input: { files: ReadonlyArray<{ path: string; content: string | null }>; author: Author; message: string }) =>
    Effect.gen(function* () {
      const sha = yield* git.commit(dir, input);
      if (sha._tag === "Some") {
        yield* events.publish({ _tag: "Committed", sha: sha.value, author: input.author.name, paths: input.files.map((f) => f.path) });
      }
    });

  /** Commits pending files (all, or those in `paths`; only the writer's with `writerOnly`), one commit per source. */
  const commitPendingUnlocked = (paths?: ReadonlyArray<string>, writerOnly = false) =>
    Effect.gen(function* () {
      const book = yield* current.option;
      if (book._tag === "None" || pending.size === 0) return;
      const dir = book.value.dir;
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
        yield* commitFiles(dir, {
          files: group.files.map(([path, content]) => ({ path, content })),
          author: yield* authorOf(dir, group.source),
          message: messageOf(group.source, paths),
        });
        for (const path of paths) pending.delete(path);
      }
    }).pipe(Effect.orDie);

  /** Commits everything pending: closing the book, quitting, finishing a draft (with its paths). */
  const commitPending = (paths?: ReadonlyArray<string>) => lock.withPermits(1)(commitPendingUnlocked(paths));

  /**
   * Commits the writer's own pending words: after 5 idle minutes, on switching or closing a chapter.
   * A draft under review keeps its accepted text pending until it is finished, so the merge is one commit.
   */
  const commitWriting = () => lock.withPermits(1)(commitPendingUnlocked(undefined, true));

  const applyChange = (input: { path: string; part: DocumentPart; base: string; text: string; source: Source }) =>
    lock.withPermits(1)(
      Effect.gen(function* () {
        const { dir } = yield* current.get;
        const full = yield* resolve(dir, input.path, input.part);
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
          const merged = Prose.merge3(input.base, disk, input.text);
          if (merged._tag === "Conflict") return { _tag: "Conflict", chunks: merged.chunks, disk } satisfies ApplyResult;
          next = merged.text;
        }

        const content = BookLayout.replacePart(raw, input.part, next);
        if (content !== BookLayout.normalize(raw) || !(yield* fs.exists(full).pipe(Effect.orDie))) {
          yield* fs.makeDirectory(pathService.dirname(full), { recursive: true }).pipe(Effect.orDie);
          yield* fs.writeFileString(full, content).pipe(Effect.orDie);
          lastWritten.set(input.path, content);
          yield* events.publish({ _tag: "Written", path: input.path });
          pending.set(input.path, { source: keepOwner ? owner.source : input.source, content });
          if (input.source._tag === "Writer") {
            yield* FiberHandle.run(idle, Effect.sleep(IDLE_COMMIT).pipe(Effect.andThen(commitWriting())));
          }
        }
        return { _tag: "Saved", text: next } satisfies ApplyResult;
      }),
    );

  /**
   * Structure edits (book.json, new, renamed or deleted files), written and committed at once as the writer.
   * `build` reads the book and decides the files inside the lock, so concurrent edits and saves cannot interleave.
   */
  const writeStructure = <A, E>(
    build: (dir: string) => Effect.Effect<{ files: ReadonlyArray<{ path: string; content: string | null }>; message: string; result: A }, E>,
  ) =>
    Effect.flatMap(current.get, ({ dir }) =>
      Effect.gen(function* () {
        const { files, message, result } = yield* build(dir);
        const paths = files.map((f) => f.path);
        yield* commitPendingUnlocked(paths);
        yield* Effect.gen(function* () {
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
          yield* commitFiles(dir, { files, author: yield* git.writer(dir), message });
          for (const file of files) yield* events.publish({ _tag: "Written", path: file.path });
        }).pipe(Effect.orDie);
        return result;
      }).pipe(lock.withPermits(1)),
    );

  /**
   * Called when `path` may have changed on disk. A change the server did not write is external:
   * the writer's pending text is committed first, then the disk content as `外部改动`. Returns whether it was external.
   */
  const noticeChange = (path: string) =>
    Effect.flatMap(current.get, ({ dir }) =>
      Effect.gen(function* () {
        const full = pathService.join(dir, path);
        const disk = (yield* fs.exists(full)) ? BookLayout.normalize(yield* fs.readFileString(full)) : null;
        const known = lastWritten.has(path)
          ? (lastWritten.get(path) ?? null)
          : yield* Effect.map(git.show(dir, "HEAD", path), (c) => (c._tag === "Some" ? BookLayout.normalize(c.value) : null));
        if (disk === known) return false;
        yield* commitPendingUnlocked([path]);
        yield* commitFiles(dir, { files: [{ path, content: disk }], author: EXTERNAL_AUTHOR, message: messageOf(External, [path]) });
        if (disk === null) lastWritten.delete(path);
        else lastWritten.set(path, disk);
        return true;
      }).pipe(Effect.orDie, lock.withPermits(1)),
    );

  const read = (input: { path: string; part: DocumentPart }) =>
    Effect.gen(function* () {
      const { dir } = yield* current.get;
      const full = yield* resolve(dir, input.path, input.part);
      return BookLayout.readPart(yield* readRaw(full), input.part);
    });

  // The writer's last words survive quitting; a book folder that vanished meanwhile only gets a log line.
  yield* Effect.addFinalizer(() => commitPending().pipe(Effect.catchCause((cause) => Effect.logError("提交失败", cause))));

  return {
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
    resolve,
    /** Files written since their last commit, and by whom. */
    pendingSource: (path: string) => pending.get(path)?.source,
  };
});

/** The one way manuscript text reaches the disk: editor saves, draft merges, restores. */
export class Manuscript extends Context.Service<Manuscript, Effect.Success<typeof make>>()("bunsho/Manuscript") {
  static readonly layer = Layer.effect(Manuscript, make);
}
