import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Path from "effect/Path";
import * as Schema from "effect/Schema";

const SettingsJson = Schema.Struct({ recentBooks: Schema.Array(Schema.String) });
type SettingsJson = typeof SettingsJson.Type;
const decode = Schema.decodeUnknownEffect(Schema.fromJsonString(SettingsJson));

const MAX_RECENT = 10;

/** Where the app keeps what is not part of any book: settings and the server log. */
export const defaultDataDir = () => `${process.env.HOME ?? "."}/Library/Application Support/bunsho`;

const make = (dataDir: string) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const file = path.join(dataDir, "settings.json");

    // A missing or unreadable settings file starts the app with none.
    const read = fs.readFileString(file).pipe(
      Effect.flatMap(decode),
      Effect.orElseSucceed((): SettingsJson => ({ recentBooks: [] })),
    );
    const write = Effect.fn("Settings.write")(function* (settings: SettingsJson) {
      yield* fs.makeDirectory(dataDir, { recursive: true });
      yield* fs.writeFileString(file, `${JSON.stringify(settings, null, 2)}\n`);
    });

    return {
      recentBooks: Effect.fn("Settings.recentBooks")(function* () {
        return (yield* read).recentBooks;
      }),
      addRecentBook: Effect.fn("Settings.addRecentBook")(function* (dir: string) {
        const settings = yield* read;
        yield* write({ ...settings, recentBooks: [dir, ...settings.recentBooks.filter((d) => d !== dir)].slice(0, MAX_RECENT) });
      }),
    };
  });

/** App settings that are not part of any book, in `settings.json` in the app's data folder. */
export class Settings extends Context.Service<Settings, Effect.Success<ReturnType<typeof make>>>()("bunsho/Settings") {
  static readonly layer = (dataDir: string) => Layer.effect(Settings, make(dataDir));
}
