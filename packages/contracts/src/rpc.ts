import * as Schema from "effect/Schema";
import { Rpc, RpcGroup } from "effect/rpc";
import { DocumentPart } from "./book.ts";
import { ChangeNotFound, Draft, DraftNotFound, DraftReview } from "./drafts.ts";
import { DiskFailed, FolderNotEmpty, GitFailed, InvalidBookJson, NoBookOpen, NotABook, ServerFailure } from "./errors.ts";
import { DiffSegment, Hunk, StaleChange, Version, VersionNotFound } from "./history.ts";
import { ApplyChangeInput, ApplyResult, DocumentRef, InvalidPath } from "./manuscript.ts";
import { NothingToMerge, NotInPlan, PlanUpdate, VolumeNotEmpty } from "./plan.ts";
import { SearchHit } from "./search.ts";
import { LoreEntry } from "./lore.ts";

export const ServerInfo = Schema.Struct({ version: Schema.String });
export type ServerInfo = typeof ServerInfo.Type;

/** Every failure a request can end with; each is a tagged error the client can match on. */
export const BunshoError = Schema.Union([
  NotABook,
  NoBookOpen,
  FolderNotEmpty,
  InvalidPath,
  NotInPlan,
  NothingToMerge,
  VolumeNotEmpty,
  StaleChange,
  VersionNotFound,
  DraftNotFound,
  ChangeNotFound,
  InvalidBookJson,
  GitFailed,
  DiskFailed,
  ServerFailure,
]);
export type BunshoError = typeof BunshoError.Type;

const OpenedBook = Schema.Struct({ dir: Schema.String });
const VersionInput = Schema.Struct({ path: Schema.String, part: DocumentPart, sha: Schema.String });

const rpc = <const Tag extends string, P extends Schema.Struct.Fields, S extends Schema.Top>(
  tag: Tag,
  payload: P,
  success: S,
) => Rpc.make(tag, { payload, success, error: BunshoError });

/** State that changes: the current value at once, then a new one after every change. */
const watch = <const Tag extends string, P extends Schema.Struct.Fields, S extends Schema.Top>(
  tag: Tag,
  payload: P,
  success: S,
) => Rpc.make(tag, { payload, success, error: BunshoError, stream: true });

/** A request without input. */
const query = <const Tag extends string, S extends Schema.Top>(tag: Tag, success: S) =>
  Rpc.make(tag, { success, error: BunshoError });

export class BunshoRpcs extends RpcGroup.make(
  Rpc.make("ServerInfo", { success: ServerInfo }),

  query("RecentBooks", Schema.Array(Schema.String)),
  rpc("CreateBook", { dir: Schema.String, title: Schema.String }, OpenedBook),
  rpc("OpenBook", { dir: Schema.String }, OpenedBook),
  query("CloseBook", Schema.Void),

  /** The whole plan now; then one chapter after its text changes, or the whole plan after a structure change. */
  Rpc.make("WatchPlan", { success: PlanUpdate, error: BunshoError, stream: true }),
  /** Returns the new volume's id. Titles are renamed through ApplyChange on part `title`. */
  rpc(
    "CreateVolume",
    { title: Schema.optional(Schema.String), extra: Schema.optional(Schema.Boolean), index: Schema.optional(Schema.Number) },
    Schema.String,
  ),
  rpc("SetVolumeExtra", { id: Schema.String, extra: Schema.Boolean }, Schema.Void),
  /** Only an empty volume. */
  rpc("DeleteVolume", { id: Schema.String }, Schema.Void),
  rpc("MoveVolume", { id: Schema.String, index: Schema.Number }, Schema.Void),
  /** Returns the new chapter's id; it has no title yet. */
  rpc("CreateChapter", { volume: Schema.String, index: Schema.optional(Schema.Number) }, Schema.String),
  rpc("MoveChapter", { id: Schema.String, volume: Schema.String, index: Schema.Number }, Schema.Void),
  rpc("DeleteChapter", { id: Schema.String }, Schema.Void),
  /** Splits the chapter's body at `at` (a character offset); the rest becomes a new chapter right after it. Returns its id. */
  rpc("SplitChapter", { id: Schema.String, at: Schema.Number }, Schema.String),
  /** Appends the next chapter (the next volume's first, at a volume's end) to this one and deletes the next one's file. */
  rpc("MergeChapter", { id: Schema.String }, Schema.Void),

  /** A document part's text now, and again after every write to its file (the server's or an outside edit). */
  watch("WatchDocument", DocumentRef.fields, Schema.String),
  rpc("ApplyChange", ApplyChangeInput.fields, ApplyResult),
  /** Commits the writer's saved words now: on switching or closing a chapter. */
  query("CommitPending", Schema.Void),

  /** A file's versions, newest first, now and after every commit touching it. */
  watch("WatchVersions", { path: Schema.String }, Schema.Array(Version)),
  rpc("TextAt", VersionInput.fields, Schema.String),
  rpc("Compare", { path: Schema.String, part: DocumentPart, from: Schema.String, to: Schema.String }, Schema.Array(DiffSegment)),
  rpc("RestoreHunks", VersionInput.fields, Schema.Array(Hunk)),
  rpc("Restore", { ...VersionInput.fields, hunk: Schema.optional(Hunk) }, ApplyResult),

  /** The drafts now, and whenever a draft branch appears, moves or goes. */
  Rpc.make("WatchDrafts", { success: Schema.Array(Draft), error: BunshoError, stream: true }),
  rpc("OpenDraft", { branch: Schema.String }, DraftReview),
  rpc("AcceptChange", { branch: Schema.String, id: Schema.String }, DraftReview),
  rpc("RejectChange", { branch: Schema.String, id: Schema.String }, DraftReview),
  rpc("DiscardDraft", { branch: Schema.String }, DraftReview),

  rpc("Search", { query: Schema.String }, Schema.Array(SearchHit)),

  /** The lore files now, and again after a write under `lore/`. */
  Rpc.make("WatchLore", { success: Schema.Array(LoreEntry), error: BunshoError, stream: true }),
  /** The lore entries whose name or an alias appears in `text` (the writer's selection), longer names first. */
  rpc("FindLore", { text: Schema.String }, Schema.Array(LoreEntry)),

) {}
