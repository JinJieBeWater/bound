import {
  FileFailed,
  Preferences as PreferencesSchema,
  type PreferencesChange,
} from "@bound/contracts";
import * as Config from "effect/Config";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";
import * as SqlClient from "effect/sql/SqlClient";
import * as Stream from "effect/Stream";
import { ChildProcess, ChildProcessSpawner } from "effect/process";
import * as Rows from "./Rows.ts";

/** Where new books go until the writer picks a folder: BOUND_BOOKS_DIR (the tests' folder), else ~/Documents/bound. */
const DefaultBooksDir = Config.String("BOUND_BOOKS_DIR").pipe(
  Config.orElse(() => Config.map(Config.String("HOME"), (home) => `${home}/Documents/bound`)),
);

const defaults: Omit<PreferencesSchema, "booksDir"> = {
  autoUpdate: true,
  installOnQuit: true,
  launch: "lastBook",
  appearance: "system",
  translucentSidebar: true,
  proseFont: "songti",
  proseSize: 18,
  leading: "standard",
  column: "standard",
};

const make = Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;
  const spawner = yield* ChildProcessSpawner.ChildProcessSpawner;
  const stored = Rows.all(
    Schema.Struct({ key: Schema.String, value: Schema.String }),
    () => sql`SELECT key, value FROM preferences`,
  );

  const get = Effect.fn("Preferences.get")(function* () {
    const fallback: PreferencesSchema = {
      ...defaults,
      booksDir: yield* Effect.orDie(DefaultBooksDir),
    };
    const rows = new Map((yield* stored).map((row) => [row.key, row.value]));
    // Each value on its own: one this version does not know, or a hand-edited one, reads as its default.
    const read = <K extends keyof PreferencesSchema>(key: K) =>
      Option.fromNullishOr(rows.get(key)).pipe(
        Option.flatMap(
          Schema.decodeUnknownOption(Schema.fromJsonString(PreferencesSchema.fields[key])),
        ),
        Option.getOrElse(() => fallback[key]),
      ) as PreferencesSchema[K];
    return Object.fromEntries(
      Object.keys(fallback).map((key) => [key, read(key as keyof PreferencesSchema)]),
    ) as PreferencesSchema;
  });

  const write = (values: Partial<PreferencesSchema>) =>
    Effect.forEach(
      Object.entries(values).filter(([, value]) => value !== undefined),
      ([key, value]) =>
        sql`INSERT INTO preferences ${sql.insert({ key, value: JSON.stringify(value) })}
          ON CONFLICT (key) DO UPDATE SET value = excluded.value`,
      { discard: true },
    );

  /** The system's folder dialog (through AppleScript, as 打开书… does); cancelled, nothing changes. */
  const chooseBooksDir = Effect.fn("Preferences.chooseBooksDir")(function* () {
    const script = 'POSIX path of (choose folder with prompt "选择默认存储位置")';
    const fail = (e: { message: string }) => new FileFailed({ path: "", detail: e.message });
    const handle = yield* spawner
      .spawn(ChildProcess.make("osascript", ["-e", script]))
      .pipe(Effect.mapError(fail));
    const out = yield* handle.stdout.pipe(
      Stream.decodeText(),
      Stream.mkString,
      Effect.mapError(fail),
    );
    if ((yield* handle.exitCode.pipe(Effect.mapError(fail))) === 0)
      yield* write({ booksDir: out.trim().replace(/(.)\/$/, "$1") });
    return yield* get();
  });

  return {
    get,
    /** Sets what `change` holds and returns them all; the books folder only comes from `chooseBooksDir` (and tests). */
    set: Effect.fn("Preferences.set")(function* (
      change: PreferencesChange | Pick<PreferencesSchema, "booksDir">,
    ) {
      yield* write(change);
      return yield* get();
    }),
    chooseBooksDir: () => Effect.scoped(chooseBooksDir()),
  };
});

/** The writer's preferences in the root database: its `preferences` table, which `Shelf` migrates and provides it over. */
export class Preferences extends Context.Service<Preferences, Effect.Success<typeof make>>()(
  "bound/Preferences",
) {
  static readonly layer = Layer.effect(Preferences, make);
}
