import { BoundRpcs, DatabaseFailed, ServerFailure } from "@bound/contracts";
import * as Cause from "effect/Cause";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Schema from "effect/Schema";
import { MigrationError } from "effect/sql/Migrator";
import { SqlError } from "effect/sql/SqlError";
import * as Stream from "effect/Stream";
import { HttpRouter } from "effect/http";
import { RpcSerialization, RpcServer } from "effect/rpc";
import { BunServices } from "@effect/platform-bun";
import { Agents } from "./Agents.ts";
import { Drafts } from "./Drafts.ts";
import { History } from "./History.ts";
import { Library } from "./Library.ts";
import { Manuscript, Writer } from "./Manuscript.ts";
import { Lore } from "./Lore.ts";
import { Plan } from "./Plan.ts";
import { Preferences } from "./Preferences.ts";
import { Search } from "./Search.ts";
import { Shelf } from "./Shelf.ts";
import app from "../../desktop/nsh.json" with { type: "json" };

// The app's version is the server's: nsh.json has the one that `scripts/release.sh` raises.
export const VERSION = app.version;

type Translated<E> = Exclude<E, SqlError | MigrationError | Schema.SchemaError> | DatabaseFailed;

/** Database failures, and rows the book's tables should never hold, become the contract's error; the rest already are contract errors. */
const translate = <E>(error: E): Translated<E> => {
  if (error instanceof SqlError || error instanceof MigrationError)
    return new DatabaseFailed({ detail: error.message });
  if (Schema.isSchemaError(error))
    return new DatabaseFailed({ detail: `书里的数据不对：${error.message}` });
  return error as Exclude<E, SqlError | MigrationError | Schema.SchemaError>;
};

/** A defect is a bug: logged here, and the client gets a `ServerFailure` instead of a dropped request. */
const defectToFailure = (defect: unknown) =>
  Effect.logError("请求出错", Cause.die(defect)).pipe(
    Effect.andThen(Effect.fail(new ServerFailure({ message: String(defect) }))),
  );

const serve = <A, E, R>(effect: Effect.Effect<A, E, R>) =>
  effect.pipe(Effect.mapError(translate), Effect.catchDefect(defectToFailure));

const serveStream = <A, E, R>(stream: Stream.Stream<A, E, R>) =>
  stream.pipe(
    Stream.mapError(translate),
    Stream.catchDefect((defect) => Stream.fromEffect(defectToFailure(defect))),
  );

/** Every rpc's handler; `dataDir` is the server's data folder, which `ServerInfo` tells the app. */
export const RpcHandlers = (dataDir: string) =>
  BoundRpcs.toLayer(
    Effect.gen(function* () {
      const library = yield* Library;
      const preferences = yield* Preferences;
      const book = <A, E, R>(effect: Effect.Effect<A, E, R>) => serve(library.use(effect));
      const watch = <A, E, R1, E2, R2>(stream: Effect.Effect<Stream.Stream<A, E, R1>, E2, R2>) =>
        serveStream(library.stream(Stream.unwrap(stream)));

      return {
        ServerInfo: () => Effect.succeed({ version: VERSION, dataDir }),
        Preferences: () => serve(preferences.get()),
        SetPreferences: (change) => serve(preferences.set(change)),
        ChooseBooksDir: () => serve(preferences.chooseBooksDir()),

        RecentBooks: () => serve(library.recent()),
        ForgetBook: ({ path }) => serve(library.forget(path)),
        CreateBook: (input) => serve(library.create(input)),
        OpenBook: ({ path }) => serve(library.open(path)),
        CloseBook: () => serve(library.close()),
        SuggestBookPath: (input) => serve(library.suggestPath(input)),
        ChooseBook: () => serve(library.choose()),
        RenameBook: (input) => serve(library.rename(input)),

        WatchPlan: () => watch(Plan.useSync((plan) => plan.watch())),
        CreateVolume: (input) => book(Plan.use((plan) => plan.createVolume(input))),
        WatchOutlines: (input) => watch(Plan.useSync((plan) => plan.watchOutlines(input))),
        DeleteVolume: (input) => book(Plan.use((plan) => plan.deleteVolume(input))),
        MoveVolume: (input) => book(Plan.use((plan) => plan.moveVolume(input))),
        CreateChapter: (input) => book(Plan.use((plan) => plan.createChapter(input))),
        SetChapterExtra: (input) => book(Plan.use((plan) => plan.setChapterExtra(input))),
        MoveChapter: (input) => book(Plan.use((plan) => plan.moveChapter(input))),
        DeleteChapter: (input) => book(Plan.use((plan) => plan.deleteChapter(input))),
        ListTrash: () => book(Plan.use((plan) => plan.trash())),
        RestoreDeleted: (input) => book(Plan.use((plan) => plan.restore(input))),

        WatchDocument: (ref) => watch(Manuscript.useSync((manuscript) => manuscript.watch(ref))),
        ApplyChange: (input) =>
          book(
            Manuscript.use((manuscript) => manuscript.applyChange({ ...input, author: Writer })),
          ),

        Search: ({ query }) => book(Search.use((search) => search.search(query))),

        WatchLore: () => watch(Lore.useSync((lore) => lore.watch())),
        FindLore: ({ text }) => book(Lore.use((lore) => lore.find(text))),
        CreateLore: (input) => book(Lore.use((lore) => lore.create(input))),
        SetLoreInfo: (input) => book(Lore.use((lore) => lore.setInfo(input))),
        DeleteLore: (input) => book(Lore.use((lore) => lore.delete(input))),

        WatchDrafts: () => watch(Drafts.useSync((drafts) => drafts.watch())),
        OpenDraft: ({ id }) => book(Drafts.use((drafts) => drafts.review(id))),
        AcceptChange: (input) => book(Drafts.use((drafts) => drafts.accept(input))),
        RejectChange: (input) => book(Drafts.use((drafts) => drafts.reject(input))),
        DiscardDraft: (input) => book(Drafts.use((drafts) => drafts.discard(input))),

        AgentToc: () => book(Agents.use((agents) => agents.toc())),
        ReadDocuments: ({ docs }) => book(Agents.use((agents) => agents.read(docs))),
        CreateDraft: (input) => book(Drafts.use((drafts) => drafts.create(input))),
        EditDraft: (input) => book(Drafts.use((drafts) => drafts.edit(input))),
        ProposeChapter: (input) => book(Drafts.use((drafts) => drafts.proposeChapter(input))),
        ProposeLore: (input) => book(Drafts.use((drafts) => drafts.proposeLore(input))),
        SubmitDraft: (input) => book(Drafts.use((drafts) => drafts.submit(input))),

        WatchVersions: (ref) => watch(History.useSync((history) => history.watchVersions(ref))),
        TextAt: (input) => book(History.use((history) => history.textAt(input))),
        Compare: (input) => book(History.use((history) => history.compare(input))),
        RestoreVersion: (input) => book(History.use((history) => history.restore(input))),
      };
    }),
  );

/** The services of one server process, with its root database in `dataDir`. Each book's own services are built when it opens. */
export const ServicesLayer = (dataDir: string) =>
  Library.layer.pipe(
    Layer.provideMerge(Shelf.layer(dataDir)),
    // Versions thin out by the writer's own calendar days: the zone of this Mac.
    Layer.provideMerge(DateTime.layerCurrentZoneLocal),
    Layer.provideMerge(BunServices.layer),
  );

/** The rpc websocket route at `/rpc/<token>` with every handler; needs an `HttpServer`. */
export const RpcRoute = (options: { dataDir: string; token: string }) =>
  HttpRouter.serve(
    RpcServer.layerHttp({
      group: BoundRpcs,
      path: `/rpc/${options.token}`,
      protocol: "websocket",
    }).pipe(Layer.provide(RpcHandlers(options.dataDir)), Layer.provide(RpcSerialization.layerJson)),
    { disableListenLog: true, disableLogger: true },
  ).pipe(Layer.provide(ServicesLayer(options.dataDir)));
