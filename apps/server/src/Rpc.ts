import { BunshoRpcs, ServerFailure } from "@bunsho/contracts";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Stream from "effect/Stream";
import { HttpRouter } from "effect/http";
import { RpcSerialization, RpcServer } from "effect/rpc";
import { BunServices } from "@effect/platform-bun";
import { CurrentBook, Library } from "./Book.ts";
import { Drafts } from "./Drafts.ts";
import { Events } from "./Events.ts";
import { Git } from "./Git.ts";
import { History } from "./History.ts";
import { Manuscript, Writer } from "./Manuscript.ts";
import { Plan } from "./Plan.ts";
import { Search } from "./Search.ts";
import { Settings } from "./Settings.ts";
import { Watcher } from "./Watcher.ts";

export const VERSION = "0.1.0";

/** A failure the writer cannot fix from the app (git, the disk) reaches the client as a message, not a crash. */
const toFailure = (defect: unknown): Stream.Stream<never, ServerFailure> =>
  Stream.fail(new ServerFailure({ message: String(defect) }));
const serve = <A, E, R>(effect: Effect.Effect<A, E, R>) =>
  effect.pipe(Effect.catchDefect((defect) => Effect.fail(new ServerFailure({ message: String(defect) }))));

export const RpcHandlers = BunshoRpcs.toLayer(
  Effect.gen(function* () {
    const library = yield* Library;
    const plan = yield* Plan;
    const manuscript = yield* Manuscript;
    const history = yield* History;
    const drafts = yield* Drafts;
    const search = yield* Search;

    return {
      ServerInfo: () => Effect.succeed({ version: VERSION }),

      RecentBooks: () => serve(library.recent),
      CreateBook: (input) => serve(library.create(input)),
      OpenBook: ({ dir }) => serve(library.open(dir)),
      CloseBook: () => serve(library.close),

      WatchPlan: () => plan.watch.pipe(Stream.catchDefect(toFailure)),
      CreateVolume: (input) => serve(plan.createVolume(input)),
      RenameVolume: (input) => serve(plan.renameVolume(input)),
      DeleteVolume: (input) => serve(plan.deleteVolume(input)),
      MoveVolume: (input) => serve(plan.moveVolume(input)),
      CreateChapter: (input) => serve(plan.createChapter(input)),
      RenameChapter: (input) => serve(plan.renameChapter(input)),
      MoveChapter: (input) => serve(plan.moveChapter(input)),
      DeleteChapter: (input) => serve(plan.deleteChapter(input)),

      WatchDocument: (input) => manuscript.watch(input).pipe(Stream.catchDefect(toFailure)),
      ApplyChange: (input) => serve(manuscript.applyChange({ ...input, source: Writer })),
      CommitPending: () => serve(manuscript.commitWriting()),

      WatchVersions: ({ path }) => history.watchVersions(path).pipe(Stream.catchDefect(toFailure)),
      TextAt: (input) => serve(history.textAt(input)),
      Compare: (input) => serve(history.compare(input)),
      RestoreHunks: (input) => serve(history.restoreHunks(input)),
      Restore: (input) => serve(history.restore(input)),

      WatchDrafts: () => drafts.watch.pipe(Stream.catchDefect(toFailure)),
      OpenDraft: ({ branch }) => serve(drafts.open(branch)),
      AcceptChange: ({ branch, id }) => serve(drafts.accept(branch, id)),
      RejectChange: ({ branch, id }) => serve(drafts.reject(branch, id)),
      DiscardDraft: ({ branch }) => serve(drafts.discard(branch)),

      Search: ({ query }) => serve(search.search(query)),

    };
  }),
);

/** Every service of one server process, over the settings file at `settingsPath`. */
export const ServicesLayer = (settingsPath: string) =>
  Layer.mergeAll(Library.layer, Plan.layer, History.layer, Drafts.layer, Search.layer).pipe(
    Layer.provideMerge(Watcher.layer),
    Layer.provideMerge(Manuscript.layer),
    Layer.provideMerge(Events.layer),
    Layer.provideMerge(CurrentBook.layer),
    Layer.provideMerge(Settings.layer(settingsPath)),
    Layer.provideMerge(Git.layer),
    Layer.provideMerge(BunServices.layer),
  );

/** The rpc websocket route at `/rpc/<token>` with every handler; needs an `HttpServer`. */
export const RpcRoute = (options: { settingsPath: string; token: string }) =>
  HttpRouter.serve(
    RpcServer.layerHttp({ group: BunshoRpcs, path: `/rpc/${options.token}`, protocol: "websocket" }).pipe(
      Layer.provide(RpcHandlers),
      Layer.provide(RpcSerialization.layerJson),
    ),
    { disableListenLog: true, disableLogger: true },
  ).pipe(Layer.provide(ServicesLayer(options.settingsPath)));

