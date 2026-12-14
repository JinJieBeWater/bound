import { type DocumentPart, type Hunk, StaleChange, VersionNotFound } from "@bunsho/contracts";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import { Book } from "./Book.ts";
import * as BookLayout from "./BookLayout.ts";
import { Events } from "./Events.ts";
import { Git, type Version } from "./Git.ts";
import { Manuscript, Writer } from "./Manuscript.ts";
import * as Prose from "./Prose.ts";

export const CURRENT = "current";

const make = Effect.gen(function* () {
  const git = yield* Git;
  const { dir } = yield* Book;
  const manuscript = yield* Manuscript;
  const events = yield* Events;

  /**
   * A file's versions, newest first. A chapter's also reach back through splits and merges: the chapter it was
   * split from, before the split, and each chapter merged into it, before the merge (each version keeps its path).
   */
  const versions = Effect.fn("History.versions")(function* (path: string) {
    yield* manuscript.resolve(path, "whole");
    if (!path.startsWith(`${BookLayout.CHAPTERS_DIR}/`)) return yield* git.log(dir, path);
    const splitFrom = new Map((yield* git.trailers(dir, BookLayout.SPLIT_FROM)).map((t) => [t.sha, t.value]));
    const mergedFrom = new Map<string, Array<string>>();
    for (const t of yield* git.trailers(dir, BookLayout.MERGED_FROM)) mergedFrom.set(t.sha, [...(mergedFrom.get(t.sha) ?? []), t.value]);

    // Each source chapter counts only before the commit that brought its text here; the chapter itself counts throughout.
    const before = new Map<string, string | undefined>([[path, undefined]]);
    const queue = [path];
    for (let source = queue.shift(); source !== undefined; source = queue.shift()) {
      const cut = before.get(source);
      const own = yield* git.log(dir, source, cut === undefined ? "HEAD" : `${cut}^`);
      const reach = (id: string, sha: string) => {
        const other = BookLayout.chapterPath(id);
        if (before.has(other)) return;
        before.set(other, sha);
        queue.push(other);
      };
      const created = own[own.length - 1];
      const parent = created && splitFrom.get(created.sha);
      if (created && parent) reach(parent, created.sha);
      for (const version of own) for (const id of mergedFrom.get(version.sha) ?? []) reach(id, version.sha);
    }
    if (before.size === 1) return yield* git.log(dir, path);

    const opensAt = new Map<string, Array<string>>();
    for (const [source, sha] of before) if (sha !== undefined) opensAt.set(sha, [...(opensAt.get(sha) ?? []), source]);
    const open = new Set([path]);
    const result: Array<Version> = [];
    for (const { files, ...commit } of yield* git.logPaths(dir, [...before.keys()])) {
      const at = files.includes(path) ? path : files.find((f) => open.has(f));
      if (at !== undefined) result.push({ ...commit, path: at });
      for (const source of opensAt.get(commit.sha) ?? []) open.add(source);
    }
    return result;
  });

  /** The part's text in commit `sha` (empty where the file did not exist), or on disk for `current`. */
  const textAt = Effect.fn("History.textAt")(function* (input: { path: string; part: DocumentPart; sha: string }) {
    if (input.sha === CURRENT) return yield* manuscript.read(input);
    yield* manuscript.resolve(input.path, input.part);
    const content = yield* git.show(dir, input.sha, input.path);
    if (content._tag === "Some") return BookLayout.readPart(content.value, input.part);
    const known = yield* git.run(dir, ["cat-file", "-e", `${input.sha}^{commit}`], { okCodes: [1, 128] });
    if (known.code !== 0) return yield* new VersionNotFound({ path: input.path, sha: input.sha });
    return "";
  });

  const compare = Effect.fn("History.compare")(function* (input: { path: string; part: DocumentPart; from: string; to: string }) {
    const from = yield* textAt({ ...input, sha: input.from });
    const to = yield* textAt({ ...input, sha: input.to });
    return Prose.diffChars(from, to);
  });

  /** The paragraphs that differ between now and version `sha`, each one restorable on its own. */
  const restoreHunks = Effect.fn("History.restoreHunks")(function* (input: { path: string; part: DocumentPart; sha: string }) {
    const now = yield* manuscript.read(input);
    return Prose.paragraphHunks(now, yield* textAt(input));
  });

  const restore = Effect.fn("History.restore")(function* (input: { path: string; part: DocumentPart; sha: string; hunk?: Hunk }) {
    const now = yield* manuscript.read(input);
    let text: string;
    if (input.hunk) {
      const lines = now.split("\n");
      const at = lines.slice(input.hunk.fromStart, input.hunk.fromEnd).join("\n");
      if (at !== input.hunk.fromText) return yield* new StaleChange({ path: input.path });
      text = Prose.applyHunk(now, input.hunk);
    } else {
      text = yield* textAt(input);
    }
    return yield* manuscript.applyChange({ path: input.path, part: input.part, base: now, text, source: Writer });
  });

  return {
    versions,
    /** A file's versions now, and after every commit that touches it. */
    watchVersions: (path: string) => events.watch(versions(path), (e) => e._tag === "Committed" && e.paths.includes(path)),
    textAt,
    compare,
    restoreHunks,
    restore,
  };
});

/** Each file's versions, comparing them, and restoring a whole file or one paragraph. */
export class History extends Context.Service<History, Effect.Success<typeof make>>()("bunsho/History") {
  static readonly layer = Layer.effect(History, make);
}
