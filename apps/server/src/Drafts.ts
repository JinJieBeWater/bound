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
import { Book } from "./Book.ts";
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
  if (entry.status === "A" && md && entry.path.startsWith(`${BookLayout.LORE_DIR}/`)) return { kind: "add" };
  const reason =
    entry.path === BookLayout.BOOK_JSON
      ? "改了 book.json（卷和章的结构）"
      : entry.status === "R"
        ? `改名：${entry.from} → ${entry.path}`
        : entry.status === "D"
          ? "删除文件"
          : entry.status === "A"
            ? `新建文件（只支持在 ${BookLayout.LORE_DIR}/ 下新建）`
            : "不是 Markdown 文件";
  return { kind: "unsupported", reason };
};

const make = Effect.gen(function* () {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const git = yield* Git;
  const { dir } = yield* Book;
  const manuscript = yield* Manuscript;
  const lock = yield* Semaphore.make(1);
  const events = yield* Events;

  const stateFile = (branch: string) =>
    path.join(dir, BookLayout.APP_DIR, "drafts", `${branch.replaceAll("/", "__")}.json`);

  const loadState = (branch: string, head: string) =>
    fs.readFileString(stateFile(branch)).pipe(
      Effect.flatMap(decodeState),
      // A draft the agent added commits to since is reviewed afresh; accepted text already in the files merges as a no-op.
      Effect.map((s): ReviewState => (s.head === head ? { head, changes: { ...s.changes } } : { head, changes: {} })),
      Effect.orElseSucceed((): ReviewState => ({ head, changes: {} })),
    );

  const saveState = Effect.fn("Drafts.saveState")(function* (branch: string, state: ReviewState) {
    const file = stateFile(branch);
    yield* fs.makeDirectory(path.dirname(file), { recursive: true });
    yield* fs.writeFileString(file, JSON.stringify(state));
  });

  const list = Effect.fn("Drafts.list")(function* () {
    const branches = yield* git.listBranches(dir, DRAFT_PREFIX);
    const drafts: Draft[] = [];
    for (const branch of branches) {
      const base = yield* git.mergeBase(dir, "HEAD", branch.name);
      drafts.push({ branch: branch.name, ...parseDraftBranch(branch.name), base, head: branch.sha });
    }
    return drafts;
  });

  const findDraft = (branch: string) =>
    Effect.flatMap(list(), (drafts) => {
      const draft = drafts.find((d) => d.branch === branch);
      return draft ? Effect.succeed(draft) : Effect.fail(new DraftNotFound({ branch }));
    });

  const showOrEmpty = (rev: string, file: string) =>
    Effect.map(git.show(dir, rev, file), (content) =>
      content._tag === "Some" ? BookLayout.normalize(content.value) : "",
    );

  /** The draft's files and changes, with the review's decisions. */
  const review = Effect.fn("Drafts.review")(function* (draft: Draft, state: ReviewState) {
    const entries = yield* git.diffNameStatus(dir, draft.base, draft.head);
    const files: DraftFile[] = [];
    for (const entry of entries) {
      const { kind, reason } = classify(entry);
      const changes: DraftChange[] = [];
      if (kind !== "unsupported") {
        const from = yield* showOrEmpty(draft.base, entry.path);
        const to = yield* showOrEmpty(draft.head, entry.path);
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

  const finish = Effect.fn("Drafts.finish")(function* (draft: Draft, files: ReadonlyArray<DraftFile>) {
    const touched = files.filter((f) => f.changes.some((c) => c.state === "accepted")).map((f) => f.path);
    if (touched.length > 0) yield* manuscript.commitPending(touched);
    const worktrees = yield* git.worktreeList(dir);
    for (const worktree of worktrees.filter((w) => w.branch === draft.branch)) {
      yield* git.worktreeRemove(dir, worktree.path);
    }
    yield* git.worktreePrune(dir);
    yield* git.deleteBranch(dir, draft.branch);
    yield* fs.remove(stateFile(draft.branch), { force: true });
    yield* Effect.logInfo(`草稿处理完：${draft.branch}`);
  });

  /** Applies `decide` to the review, then finishes the draft once no change is open. */
  const update = <E>(
    branch: string,
    decide: (draft: Draft, files: ReadonlyArray<DraftFile>, state: ReviewState) => Effect.Effect<void, E>,
  ) =>
    lock.withPermits(1)(
      Effect.gen(function* () {
        const draft = yield* findDraft(branch);
        const state = yield* loadState(branch, draft.head);
        yield* decide(draft, yield* review(draft, state), state);
        yield* saveState(branch, state);
        const files = yield* review(draft, state);
        const finished = files.every((f) => f.changes.every((c) => c.state !== "open"));
        if (finished) yield* finish(draft, files);
        return { draft, files, finished } satisfies DraftReview;
      }),
    );

  const findChange = (files: ReadonlyArray<DraftFile>, id: string) => {
    const change = files.flatMap((f) => f.changes).find((c) => c.id === id);
    return change ? Effect.succeed(change) : Effect.fail(new ChangeNotFound({ id }));
  };

  const accept = Effect.fn("Drafts.accept")(function* (branch: string, id: string) {
    return yield* update(branch, (draft, files, state) =>
      Effect.gen(function* () {
        const change = yield* findChange(files, id);
        if (change.state !== "open") return;
        const base = yield* showOrEmpty(draft.base, change.path);
        // Merging base → base+this change into the file as it is now keeps the writer's words written meanwhile.
        const result = yield* manuscript.applyChange({
          path: change.path,
          part: "whole",
          base,
          text: Prose.applyHunk(base, change.hunk),
          source: { _tag: "Agent", agent: draft.agent, draft: draft.branch },
        });
        state.changes[id] = result._tag === "Saved" ? "accepted" : "stale";
      }),
    );
  });

  const reject = Effect.fn("Drafts.reject")(function* (branch: string, id: string) {
    return yield* update(branch, (_draft, files, state) =>
      Effect.map(findChange(files, id), (change) => {
        if (change.state === "open") state.changes[id] = "rejected";
      }),
    );
  });

  /** Drops what is still open; accepted changes stay and are committed as the agent. */
  const discard = Effect.fn("Drafts.discard")(function* (branch: string) {
    return yield* update(branch, (_draft, files, state) =>
      Effect.sync(() => {
        for (const change of files.flatMap((f) => f.changes)) {
          if (change.state === "open") state.changes[change.id] = "rejected";
        }
      }),
    );
  });

  const open = Effect.fn("Drafts.open")(function* (branch: string) {
    const draft = yield* findDraft(branch);
    const files = yield* review(draft, yield* loadState(branch, draft.head));
    return { draft, files, finished: false } satisfies DraftReview;
  });

  return {
    list,
    /** The drafts now, and whenever a `draft/*` branch appears, moves or goes. */
    watch: () => events.watch(list(), (e) => e._tag === "DraftsChanged"),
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
