import { type DocumentPart, type Hunk, StaleChange, VersionNotFound } from "@bunsho/contracts";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import { Book } from "./Book.ts";
import * as BookLayout from "./BookLayout.ts";
import { Events } from "./Events.ts";
import { Git } from "./Git.ts";
import { Manuscript, Writer } from "./Manuscript.ts";
import * as Prose from "./Prose.ts";

export const CURRENT = "current";

const make = Effect.gen(function* () {
  const git = yield* Git;
  const { dir } = yield* Book;
  const manuscript = yield* Manuscript;
  const events = yield* Events;

  const versions = Effect.fn("History.versions")(function* (path: string) {
    yield* manuscript.resolve(path, "whole");
    return yield* git.log(dir, path);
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
