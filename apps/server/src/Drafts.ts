import {
  ChangeNotFound,
  type ChangeState,
  type Draft,
  type DraftChange,
  type DraftFile,
  DraftNotFound,
  type DraftReview,
} from "@bunsho/contracts";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Path from "effect/Path";
import * as Schema from "effect/Schema";
import * as Semaphore from "effect/Semaphore";
import { CurrentBook } from "./Book.ts";
import * as BookLayout from "./BookLayout.ts";
import { Events } from "./Events.ts";
import { Git, type NameStatus } from "./Git.ts";
import { Manuscript } from "./Manuscript.ts";
import * as Prose from "./Prose.ts";

export const DRAFT_PREFIX = "draft/";

/** `draft/claude-proofread-ch12` → agent `claude`, task `proofread-ch12`. */
export const parseDraftBranch = (branch: string) => {
  const name = branch.slice(DRAFT_PREFIX.length);
  const dash = name.indexOf("-");
  return dash === -1 ? { agent: name, task: "" } : { agent: name.slice(0, dash), task: name.slice(dash + 1) };
};

/** The review's decisions, kept in `.novel/drafts/` (app state, not the book). */
const ReviewState = Schema.Struct({
  head: Schema.String,
  changes: Schema.Record(Schema.String, Schema.Literals(["accepted", "rejected", "stale"])),
});
type ReviewState = { head: string; changes: Record<string, Exclude<ChangeState, "open">> };
const decodeState = Schema.decodeUnknownEffect(Schema.fromJsonString(ReviewState));

const classify = (entry: NameStatus): { kind: DraftFile["kind"]; reason?: string } => {
  const md = entry.path.endsWith(".md");
  if (entry.status === "M" && md) return { kind: "modify" };
  if (entry.status === "A" && md && entry.path.startsWith(`${BookLayout.NOTES_DIR}/`)) return { kind: "add" };
  const reason =
    entry.path === BookLayout.BOOK_JSON
      ? "改了 book.json（卷和章的结构）"
      : entry.status === "R"
        ? `改名：${entry.from} → ${entry.path}`
        : entry.status === "D"
          ? "删除文件"
          : entry.status === "A"
            ? "新建文件（只支持在 notes/ 下新建）"
            : "不是 Markdown 文件";
  return { kind: "unsupported", reason };
};

const make = Effect.gen(function* () {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const git = yield* Git;
  const current = yield* CurrentBook;
  const manuscript = yield* Manuscript;
  const lock = yield* Semaphore.make(1);
  const events = yield* Events;

  const stateFile = (dir: string, branch: string) =>
    path.join(dir, BookLayout.APP_DIR, "drafts", `${branch.replaceAll("/", "__")}.json`);

  const loadState = (dir: string, branch: string, head: string) =>
    fs.readFileString(stateFile(dir, branch)).pipe(
      Effect.flatMap(decodeState),
      // A draft the agent added commits to since is reviewed afresh; accepted text already in the files merges as a no-op.
      Effect.map((s): ReviewState => (s.head === head ? { head, changes: { ...s.changes } } : { head, changes: {} })),
      Effect.orElseSucceed((): ReviewState => ({ head, changes: {} })),
    );

  const saveState = (dir: string, branch: string, state: ReviewState) =>
    Effect.gen(function* () {
      const file = stateFile(dir, branch);
      yield* fs.makeDirectory(path.dirname(file), { recursive: true });
      yield* fs.writeFileString(file, JSON.stringify(state));
    }).pipe(Effect.orDie);

  const list = Effect.gen(function* () {
    const { dir } = yield* current.get;
    const branches = yield* git.listBranches(dir, DRAFT_PREFIX).pipe(Effect.orDie);
    const drafts: Draft[] = [];
    for (const branch of branches) {
      const base = yield* git.mergeBase(dir, "HEAD", branch.name).pipe(Effect.orDie);
      drafts.push({ branch: branch.name, ...parseDraftBranch(branch.name), base, head: branch.sha });
    }
    return drafts;
  });

  const findDraft = (branch: string) =>
    Effect.flatMap(list, (drafts) => {
      const draft = drafts.find((d) => d.branch === branch);
      return draft ? Effect.succeed(draft) : Effect.fail(new DraftNotFound({ branch }));
    });

  const showOrEmpty = (dir: string, rev: string, file: string) =>
    Effect.map(git.show(dir, rev, file).pipe(Effect.orDie), (content) =>
      content._tag === "Some" ? BookLayout.normalize(content.value) : "",
    );

  /** The draft's files and changes, with the review's decisions. */
  const review = (draft: Draft, state: ReviewState) =>
    Effect.gen(function* () {
      const { dir } = yield* current.get;
      const entries = yield* git.diffNameStatus(dir, draft.base, draft.head).pipe(Effect.orDie);
      const files: DraftFile[] = [];
      for (const entry of entries) {
        const { kind, reason } = classify(entry);
        const changes: DraftChange[] = [];
        if (kind !== "unsupported") {
          const from = yield* showOrEmpty(dir, draft.base, entry.path);
          const to = yield* showOrEmpty(dir, draft.head, entry.path);
          const hunks =
            kind === "add"
              ? [{ fromStart: 0, fromEnd: 1, toStart: 0, toEnd: to.split("\n").length, fromText: "", toText: to }]
              : Prose.paragraphHunks(from, to);
          hunks.forEach((hunk, i) => {
            const id = `${entry.path}#${i}`;
            changes.push({ id, path: entry.path, hunk, diff: Prose.diffChars(hunk.fromText, hunk.toText), state: state.changes[id] ?? "open" });
          });
        }
        files.push({ path: entry.path, kind, ...(reason ? { reason } : {}), changes });
      }
      return files;
    });

  const finish = (dir: string, draft: Draft, files: ReadonlyArray<DraftFile>) =>
    Effect.gen(function* () {
      const touched = files.filter((f) => f.changes.some((c) => c.state === "accepted")).map((f) => f.path);
      if (touched.length > 0) yield* manuscript.commitPending(touched);
      const worktrees = yield* git.worktreeList(dir).pipe(Effect.orDie);
      for (const worktree of worktrees.filter((w) => w.branch === draft.branch)) {
        yield* git.worktreeRemove(dir, worktree.path).pipe(Effect.orDie);
      }
      yield* git.worktreePrune(dir).pipe(Effect.orDie);
      yield* git.deleteBranch(dir, draft.branch).pipe(Effect.orDie);
      yield* fs.remove(stateFile(dir, draft.branch), { force: true }).pipe(Effect.orDie);
    });

  /** Applies `decide` to the review, then finishes the draft once no change is open. */
  const update = (branch: string, decide: (files: ReadonlyArray<DraftFile>, state: ReviewState) => Effect.Effect<void, ChangeNotFound>) =>
    lock.withPermits(1)(
      Effect.gen(function* () {
        const { dir } = yield* current.get;
        const draft = yield* findDraft(branch);
        const state = yield* loadState(dir, branch, draft.head);
        yield* decide(yield* review(draft, state), state);
        yield* saveState(dir, branch, state);
        const files = yield* review(draft, state);
        const finished = files.every((f) => f.changes.every((c) => c.state !== "open"));
        if (finished) yield* finish(dir, draft, files);
        return { draft, files, finished } satisfies DraftReview;
      }),
    );

  const findChange = (files: ReadonlyArray<DraftFile>, id: string) => {
    const change = files.flatMap((f) => f.changes).find((c) => c.id === id);
    return change ? Effect.succeed(change) : Effect.fail(new ChangeNotFound({ id }));
  };

  const accept = (branch: string, id: string) =>
    Effect.gen(function* () {
      const draft = yield* findDraft(branch);
      const { dir } = yield* current.get;
      return yield* update(branch, (files, state) =>
        Effect.gen(function* () {
          const change = yield* findChange(files, id);
          if (change.state !== "open") return;
          const base = yield* showOrEmpty(dir, draft.base, change.path);
          // Merging base → base+this change into the file as it is now keeps the writer's words written meanwhile.
          const result = yield* manuscript
            .applyChange({
              path: change.path,
              part: "whole",
              base,
              text: Prose.applyHunk(base, change.hunk),
              source: { _tag: "Agent", agent: draft.agent, draft: draft.branch },
            })
            .pipe(Effect.orDie);
          state.changes[id] = result._tag === "Saved" ? "accepted" : "stale";
        }),
      );
    });

  const reject = (branch: string, id: string) =>
    update(branch, (files, state) =>
      Effect.map(findChange(files, id), (change) => {
        if (change.state === "open") state.changes[id] = "rejected";
      }),
    );

  /** Drops what is still open; accepted changes stay and are committed as the agent. */
  const discard = (branch: string) =>
    update(branch, (files, state) =>
      Effect.sync(() => {
        for (const change of files.flatMap((f) => f.changes)) {
          if (change.state === "open") state.changes[change.id] = "rejected";
        }
      }),
    );

  const open = (branch: string) =>
    Effect.gen(function* () {
      const { dir } = yield* current.get;
      const draft = yield* findDraft(branch);
      const files = yield* review(draft, yield* loadState(dir, branch, draft.head));
      return { draft, files, finished: false } satisfies DraftReview;
    });

  return {
    list,
    /** The drafts now, and whenever a `draft/*` branch appears, moves or goes. */
    watch: events.watch(list, (e) => e._tag === "DraftsChanged"),
    open,
    accept,
    reject,
    discard,
  };
});

/** Agents' drafts (`draft/*` branches in worktrees), merged into the book one change at a time. */
export class Drafts extends Context.Service<Drafts, Effect.Success<typeof make>>()("bunsho/Drafts") {
  static readonly layer = Layer.effect(Drafts, make);
}
