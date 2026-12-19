import { type LoreEntry, NotInPlan } from "@bound/contracts";
import * as Context from "effect/Context";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Schema from "effect/Schema";
import * as SqlClient from "effect/sql/SqlClient";
import { Events } from "./Events.ts";
import { Manuscript } from "./Manuscript.ts";
import * as Rows from "./Rows.ts";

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
  const sql = yield* SqlClient.SqlClient;
  const manuscript = yield* Manuscript;
  const events = yield* Events;

  const encodeAliases = Schema.encodeEffect(Rows.StringList);
  const liveEntries = Rows.all(
    Schema.Struct({
      id: Schema.String,
      name: Rows.Text,
      category: Schema.String,
      aliases: Rows.StringList,
    }),
    () => sql`
      SELECT l.id, t.body AS name, l.category, l.aliases FROM lore l
      LEFT JOIN texts t ON t.doc = l.id AND t.part = 'title'
      WHERE l.deleted_at IS NULL ORDER BY l.category, name, l.id`,
  );
  const liveEntry = Rows.by(
    Schema.Struct({ id: Schema.String }),
    (id) => sql`SELECT id FROM lore WHERE id = ${id} AND deleted_at IS NULL`,
  );

  /** Every entry not in the recycle bin, by category, then name. */
  const list = Effect.fn("Lore.list")(function* () {
    const entries: ReadonlyArray<LoreEntry> = yield* liveEntries;
    return entries;
  });

  const find = Effect.fn("Lore.find")(function* (text: string) {
    return text.trim() === "" ? [] : findIn(yield* list(), text);
  });

  const edit = <A, E, R>(effect: Effect.Effect<A, E, R>) =>
    manuscript
      .locked(sql.withTransaction(effect))
      .pipe(Effect.tap(() => events.publish({ _tag: "LoreChanged" })));

  const findEntry = Effect.fnUntraced(function* (id: string) {
    if ((yield* liveEntry(id)).length === 0) return yield* new NotInPlan({ id });
  });

  const create = Effect.fn("Lore.create")(function* (input: {
    name: string;
    category: string;
    aliases?: ReadonlyArray<string>;
  }) {
    return yield* edit(
      Effect.gen(function* () {
        const id = crypto.randomUUID();
        const aliases = yield* encodeAliases(input.aliases ?? []);
        yield* sql`INSERT INTO lore ${sql.insert({ id, category: input.category, aliases })}`;
        yield* manuscript.writeText({ doc: id, part: "title" }, "lore", input.name);
        return id;
      }),
    );
  });

  const setInfo = Effect.fn("Lore.setInfo")(function* (input: {
    id: string;
    category: string;
    aliases: ReadonlyArray<string>;
  }) {
    yield* edit(
      Effect.gen(function* () {
        yield* findEntry(input.id);
        yield* sql`UPDATE lore SET category = ${input.category}, aliases = ${yield* encodeAliases(input.aliases)} WHERE id = ${input.id}`;
      }),
    );
  });

  const remove = Effect.fn("Lore.delete")(function* (input: { id: string }) {
    yield* edit(
      Effect.gen(function* () {
        yield* findEntry(input.id);
        yield* sql`UPDATE lore SET deleted_at = ${DateTime.formatIso(yield* DateTime.now)} WHERE id = ${input.id}`;
      }),
    );
  });

  return {
    list,
    find,
    create,
    setInfo,
    delete: remove,
    /** The entries now, and after each change to one. */
    watch: () =>
      events.watch(
        list(),
        (e) => e._tag === "LoreChanged" || (e._tag === "Written" && e.kind === "lore"),
      ),
  };
});

/** The book's lore (设定): entries sorted into the writer's own categories, looked up by name. Restoring goes through Plan's recycle bin. */
export class Lore extends Context.Service<Lore, Effect.Success<typeof make>>()("bound/Lore") {
  static readonly layer = Layer.effect(Lore, make);
}
