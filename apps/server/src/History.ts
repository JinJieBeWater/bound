import { type DocumentPart, type Hunk, StaleChange, VersionNotFound } from "@bunsho/contracts";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import { CurrentBook } from "./Book.ts";
import * as BookLayout from "./BookLayout.ts";
import { Events } from "./Events.ts";
import { Git } from "./Git.ts";
import { Manuscript, Writer } from "./Manuscript.ts";
import * as Prose from "./Prose.ts";

export const CURRENT = "current";

const make = Effect.gen(function* () {
  const git = yield* Git;
  const current = yield* CurrentBook;
  const manuscript = yield* Manuscript;
  const events = yield* Events;

  const versions = (path: string) =>
    Effect.gen(function* () {
      const { dir } = yield* current.get;
      yield* manuscript.resolve(dir, path, "whole");
      return yield* git.logFollow(dir, path).pipe(Effect.orDie);
    });

  /** The part's text in version `sha` (under the path the file had then), or on disk for `current`. */
  const textAt = (input: { path: string; part: DocumentPart; sha: string }) =>
    Effect.gen(function* () {
      if (input.sha === CURRENT) return yield* manuscript.read(input);
      const { dir } = yield* current.get;
      const version = (yield* versions(input.path)).find((v) => v.sha === input.sha);
      if (!version) return yield* new VersionNotFound({ path: input.path, sha: input.sha });
      const content = yield* git.show(dir, version.sha, version.path).pipe(Effect.orDie);
      return content._tag === "Some" ? BookLayout.readPart(content.value, input.part) : "";
    });

  const compare = (input: { path: string; part: DocumentPart; from: string; to: string }) =>
    Effect.gen(function* () {
      const from = yield* textAt({ ...input, sha: input.from });
      const to = yield* textAt({ ...input, sha: input.to });
      return Prose.diffChars(from, to);
    });

  /** The paragraphs that differ between now and version `sha`, each one restorable on its own. */
  const restoreHunks = (input: { path: string; part: DocumentPart; sha: string }) =>
    Effect.gen(function* () {
      const now = yield* manuscript.read(input);
      return Prose.paragraphHunks(now, yield* textAt(input));
    });

  const restore = (input: { path: string; part: DocumentPart; sha: string; hunk?: Hunk }) =>
    Effect.gen(function* () {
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
