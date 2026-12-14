import type { LoreEntry } from "@bunsho/contracts";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Path from "effect/Path";
import { Book } from "./Book.ts";
import * as BookLayout from "./BookLayout.ts";
import { Events } from "./Events.ts";

/** Which entries `text` names: by name or alias, longest first; a name seen only inside a longer one's match is left out (林 in 林夜). */
export function findIn(entries: ReadonlyArray<LoreEntry>, text: string): Array<LoreEntry> {
  const names = entries
    .flatMap((entry) => [entry.name, ...entry.aliases].map((name) => ({ entry, name })))
    .filter(({ name }) => name !== "")
    .sort((a, b) => b.name.length - a.name.length);
  const covered = new Array<boolean>(text.length).fill(false);
  const found: Array<LoreEntry> = [];
  for (const { entry, name } of names) {
    let hit = false;
    for (let at = text.indexOf(name); at !== -1; at = text.indexOf(name, at + 1)) {
      if (covered.slice(at, at + name.length).every(Boolean)) continue;
      hit = true;
      covered.fill(true, at, at + name.length);
    }
    if (hit && !found.includes(entry)) found.push(entry);
  }
  return found;
}

const make = Effect.gen(function* () {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const { dir } = yield* Book;
  const events = yield* Events;
  const root = path.join(dir, BookLayout.LORE_DIR);

  /** Every lore file, sorted by path; read whole each time, since lore stays small next to the manuscript. */
  const list = Effect.fn("Lore.list")(function* () {
    const files = yield* fs.readDirectory(root, { recursive: true }).pipe(
      Effect.catchIf(
        (e) => e.reason._tag === "NotFound",
        () => Effect.succeed([]),
      ),
    );
    const markdown = files.filter((f) => f.endsWith(".md") && !f.split("/").some((part) => part.startsWith("."))).sort();
    return yield* Effect.forEach(
      markdown,
      (file) =>
        Effect.map(fs.readFileString(path.join(root, file)), (raw): LoreEntry => {
          const slash = file.lastIndexOf("/");
          return {
            path: `${BookLayout.LORE_DIR}/${file}`,
            name: file.slice(slash + 1, -".md".length),
            category: slash === -1 ? "" : file.slice(0, slash),
            aliases: BookLayout.aliasesOf(raw),
          };
        }),
      { concurrency: 16 },
    );
  });

  const find = Effect.fn("Lore.find")(function* (text: string) {
    return text.trim() === "" ? [] : findIn(yield* list(), text);
  });

  return {
    list,
    find,
    /** The lore files now, and after every write under `lore/`. */
    watch: () =>
      events.watch(
        list(),
        (e) => (e._tag === "Written" || e._tag === "DocumentChanged") && e.path.startsWith(`${BookLayout.LORE_DIR}/`),
      ),
  };
});

/** The book's lore (设定): files under `lore/`, sorted into the writer's own folders, looked up by name. */
export class Lore extends Context.Service<Lore, Effect.Success<typeof make>>()("bunsho/Lore") {
  static readonly layer = Layer.effect(Lore, make);
}
