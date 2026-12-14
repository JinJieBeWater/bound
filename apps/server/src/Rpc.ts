import { BunshoRpcs, DiskFailed, GitFailed, ServerFailure } from "@bunsho/contracts";
import * as Cause from "effect/Cause";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import { isPlatformError, type PlatformError } from "effect/PlatformError";
import * as Stream from "effect/Stream";
import { HttpRouter } from "effect/http";
import { RpcSerialization, RpcServer } from "effect/rpc";
import { BunServices } from "@effect/platform-bun";
import { Drafts } from "./Drafts.ts";
import { Git, GitError } from "./Git.ts";
import { History } from "./History.ts";
import { Library } from "./Library.ts";
import { Lore } from "./Lore.ts";
import { Manuscript, Writer } from "./Manuscript.ts";
import { Plan } from "./Plan.ts";
import { Search } from "./Search.ts";
import { Settings } from "./Settings.ts";

export const VERSION = "0.1.0";

type Translated<E> = Exclude<E, GitError | PlatformError> | GitFailed | DiskFailed;

/** Git and file system failures become the contract's errors; the rest already are. */
const translate = <E>(error: E): Translated<E> => {
  if (error instanceof GitError) return new GitFailed({ command: `git ${error.args.join(" ")}`, detail: error.stderr.trim() });
  if (isPlatformError(error)) {
    const at = error.reason._tag === "BadArgument" ? undefined : error.reason.pathOrDescriptor;
    return new DiskFailed({ path: at === undefined ? "" : String(at), detail: error.message });
  }
  return error as Exclude<E, GitError | PlatformError>;
};

/** A defect is a bug: logged here, and the client gets a `ServerFailure` instead of a dropped request. */
const defectToFailure = (defect: unknown) =>
  Effect.logError("请求出错", Cause.die(defect)).pipe(Effect.andThen(Effect.fail(new ServerFailure({ message: String(defect) }))));

const serve = <A, E, R>(effect: Effect.Effect<A, E, R>) =>
  effect.pipe(Effect.mapError(translate), Effect.catchDefect(defectToFailure));

const serveStream = <A, E, R>(stream: Stream.Stream<A, E, R>) =>
  stream.pipe(
    Stream.mapError(translate),
    Stream.catchDefect((defect) => Stream.fromEffect(defectToFailure(defect))),
  );

export const RpcHandlers = BunshoRpcs.toLayer(
  Effect.gen(function* () {
    const library = yield* Library;
    const book = <A, E, R>(effect: Effect.Effect<A, E, R>) => serve(library.use(effect));
    const watch = <A, E, R1, E2, R2>(stream: Effect.Effect<Stream.Stream<A, E, R1>, E2, R2>) =>
      serveStream(library.stream(Stream.unwrap(stream)));

    return {
      ServerInfo: () => Effect.succeed({ version: VERSION }),

      RecentBooks: () => serve(library.recent()),
      CreateBook: (input) => serve(library.create(input)),
      OpenBook: ({ dir }) => serve(library.open(dir)),
      CloseBook: () => serve(library.close()),

      WatchPlan: () => watch(Plan.useSync((plan) => plan.watch())),
      CreateVolume: (input) => book(Plan.use((plan) => plan.createVolume(input))),
      SetVolumeExtra: (input) => book(Plan.use((plan) => plan.setVolumeExtra(input))),
      DeleteVolume: (input) => book(Plan.use((plan) => plan.deleteVolume(input))),
      MoveVolume: (input) => book(Plan.use((plan) => plan.moveVolume(input))),
      CreateChapter: (input) => book(Plan.use((plan) => plan.createChapter(input))),
      MoveChapter: (input) => book(Plan.use((plan) => plan.moveChapter(input))),
      DeleteChapter: (input) => book(Plan.use((plan) => plan.deleteChapter(input))),
      SplitChapter: (input) => book(Plan.use((plan) => plan.splitChapter(input))),
      MergeChapter: (input) => book(Plan.use((plan) => plan.mergeChapter(input))),

      WatchDocument: (input) => watch(Manuscript.useSync((manuscript) => manuscript.watch(input))),
      ApplyChange: (input) => book(Manuscript.use((manuscript) => manuscript.applyChange({ ...input, source: Writer }))),
      CommitPending: () => book(Manuscript.use((manuscript) => manuscript.commitWriting())),

      WatchVersions: ({ path }) => watch(History.useSync((history) => history.watchVersions(path))),
      TextAt: (input) => book(History.use((history) => history.textAt(input))),
      Compare: (input) => book(History.use((history) => history.compare(input))),
      RestoreHunks: (input) => book(History.use((history) => history.restoreHunks(input))),
      Restore: (input) => book(History.use((history) => history.restore(input))),

      WatchDrafts: () => watch(Drafts.useSync((drafts) => drafts.watch())),
      OpenDraft: ({ branch }) => book(Drafts.use((drafts) => drafts.open(branch))),
      AcceptChange: ({ branch, id }) => book(Drafts.use((drafts) => drafts.accept(branch, id))),
      RejectChange: ({ branch, id }) => book(Drafts.use((drafts) => drafts.reject(branch, id))),
      DiscardDraft: ({ branch }) => book(Drafts.use((drafts) => drafts.discard(branch))),

      Search: ({ query }) => book(Search.use((search) => search.search(query))),

      WatchLore: () => watch(Lore.useSync((lore) => lore.watch())),
      FindLore: ({ text }) => book(Lore.use((lore) => lore.find(text))),
    };
  }),
);

/** The services of one server process, with its settings in `dataDir`. Each book's own services are built when it opens. */
export const ServicesLayer = (dataDir: string) =>
  Library.layer.pipe(
    Layer.provideMerge(Settings.layer(dataDir)),
    Layer.provideMerge(Git.layer),
    Layer.provideMerge(BunServices.layer),
  );

/** The rpc websocket route at `/rpc/<token>` with every handler; needs an `HttpServer`. */
export const RpcRoute = (options: { dataDir: string; token: string }) =>
  HttpRouter.serve(
    RpcServer.layerHttp({ group: BunshoRpcs, path: `/rpc/${options.token}`, protocol: "websocket" }).pipe(
      Layer.provide(RpcHandlers),
      Layer.provide(RpcSerialization.layerJson),
    ),
    { disableListenLog: true, disableLogger: true },
  ).pipe(Layer.provide(ServicesLayer(options.dataDir)));
