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

export const defaultSettingsPath = () => `${process.env.HOME ?? "."}/Library/Application Support/bunsho/settings.json`;

const make = (file: string) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;

    const read = fs.readFileString(file).pipe(
      Effect.flatMap(decode),
      Effect.orElseSucceed((): SettingsJson => ({ recentBooks: [] })),
    );
    const write = (settings: SettingsJson) =>
      fs.makeDirectory(path.dirname(file), { recursive: true }).pipe(
        Effect.andThen(fs.writeFileString(file, `${JSON.stringify(settings, null, 2)}\n`)),
      );

    return {
      recentBooks: Effect.map(read, (s) => s.recentBooks),
      addRecentBook: (dir: string) =>
        Effect.flatMap(read, (s) =>
          write({ ...s, recentBooks: [dir, ...s.recentBooks.filter((d) => d !== dir)].slice(0, MAX_RECENT) }),
        ),
    };
  });

/** App settings that are not part of any book, in a JSON file under Application Support. */
export class Settings extends Context.Service<Settings, Effect.Success<ReturnType<typeof make>>>()("bunsho/Settings") {
  static readonly layer = (file: string) => Layer.effect(Settings, make(file));
}
