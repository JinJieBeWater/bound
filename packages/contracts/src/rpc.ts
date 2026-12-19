import * as Schema from "effect/Schema";
import { Rpc, RpcGroup } from "effect/rpc";
import { AgentToc, DocumentTexts } from "./agents.ts";
import { OpenedBook, RecentBook } from "./book.ts";
import {
  BookExists,
  BookInUse,
  DatabaseFailed,
  FileFailed,
  NoBookOpen,
  NotABook,
  ServerFailure,
} from "./errors.ts";
import { ApplyChangeInput, ApplyResult, DocumentRef, NoSuchDocument } from "./manuscript.ts";
import {
  ChangeNotFound,
  Draft,
  DraftNotFound,
  DraftReview,
  DraftSubmitted,
  EditNotApplicable,
} from "./drafts.ts";
import { DiffSegment, Version, VersionNotFound, VersionRef } from "./history.ts";
import { LoreEntry } from "./lore.ts";
import { Preferences, PreferencesChange } from "./preferences.ts";
import { ChapterOutline, NotInPlan, PlanUpdate, Trash, VolumeNotEmpty } from "./plan.ts";
import { SearchHit } from "./search.ts";

/** `dataDir` is the app's data folder, where its log is. */
export const ServerInfo = Schema.Struct({ version: Schema.String, dataDir: Schema.String });
export type ServerInfo = typeof ServerInfo.Type;

/** Every failure a request can end with; each is a tagged error the client can match on. */
export const BoundError = Schema.Union([
  NotABook,
  BookInUse,
  BookExists,
  NoBookOpen,
  NoSuchDocument,
  NotInPlan,
  VolumeNotEmpty,
  VersionNotFound,
  DraftNotFound,
  ChangeNotFound,
  DraftSubmitted,
  EditNotApplicable,
  FileFailed,
  DatabaseFailed,
  ServerFailure,
]);
export type BoundError = typeof BoundError.Type;

const rpc = <const Tag extends string, P extends Schema.Struct.Fields, S extends Schema.Top>(
  tag: Tag,
  payload: P,
  success: S,
) => Rpc.make(tag, { payload, success, error: BoundError });

/** State that changes: the current value at once, then a new one after every change. */
const watch = <const Tag extends string, P extends Schema.Struct.Fields, S extends Schema.Top>(
  tag: Tag,
  payload: P,
  success: S,
) => Rpc.make(tag, { payload, success, error: BoundError, stream: true });

/** A request without input. */
const query = <const Tag extends string, S extends Schema.Top>(tag: Tag, success: S) =>
  Rpc.make(tag, { success, error: BoundError });

/** What belongs to the app, not to one book. */
export class AppRpcs extends RpcGroup.make(
  Rpc.make("ServerInfo", { success: ServerInfo }),
  /** Newest first. */
  query("RecentBooks", Schema.Array(RecentBook)),
  rpc("ForgetBook", { path: Schema.String }, Schema.Void),
  /** `path` is the new `.bound` file; it must not exist yet. */
  rpc("CreateBook", { path: Schema.String, title: Schema.String }, OpenedBook),
  rpc("OpenBook", { path: Schema.String }, OpenedBook),
  query("CloseBook", Schema.Void),
  /** Where a new book titled so goes: `<booksDir>/<title>.bound`, numbered when that file exists. */
  rpc("SuggestBookPath", { title: Schema.String }, Schema.String),
  /** Asks the writer for a `.bound` file with the system's open dialog; null when they cancel. */
  query("ChooseBook", Schema.NullOr(Schema.String)),
  query("Preferences", Preferences),
  rpc("SetPreferences", PreferencesChange.fields, Preferences),
  /** Asks the writer for the folder new books go to, with the system's dialog; nothing changes when they cancel. */
  query("ChooseBooksDir", Preferences),
) {}

/** Requests on the open book; each fails `NoBookOpen` when none is. */
export class BookRpcs extends RpcGroup.make(
  /** Renames the open book. */
  rpc("RenameBook", { title: Schema.String }, Schema.Void),
  /** The whole plan now; then one chapter after its title or text changes, or the whole plan after any other change. */
  Rpc.make("WatchPlan", { success: PlanUpdate, error: BoundError, stream: true }),
  /** The outlines of a volume's chapters, in order, now and after one changes. */
  watch("WatchOutlines", { volume: Schema.String }, Schema.Array(ChapterOutline)),
  /** Returns the new volume's id; `index` defaults to the end. Titles are renamed through ApplyChange on part `title`. */
  rpc(
    "CreateVolume",
    { title: Schema.optional(Schema.String), index: Schema.optional(Schema.Number) },
    Schema.String,
  ),
  /** Moves an empty volume to the recycle bin. */
  rpc("DeleteVolume", { id: Schema.String }, Schema.Void),
  rpc("MoveVolume", { id: Schema.String, index: Schema.Number }, Schema.Void),
  /**
   * Returns the new chapter's id; it has no title yet. `index` defaults to the end of the volume. In a volume of
   * only extras, the new chapter is an extra too.
   */
  rpc(
    "CreateChapter",
    { volume: Schema.String, index: Schema.optional(Schema.Number) },
    Schema.String,
  ),
  /** Makes a chapter an extra (番外), which takes no chapter number, or a numbered chapter again. */
  rpc("SetChapterExtra", { id: Schema.String, extra: Schema.Boolean }, Schema.Void),
  rpc(
    "MoveChapter",
    { id: Schema.String, volume: Schema.String, index: Schema.Number },
    Schema.Void,
  ),
  /** Moves a chapter to the recycle bin. */
  rpc("DeleteChapter", { id: Schema.String }, Schema.Void),
  query("ListTrash", Trash),
  /** Takes a volume, chapter or lore entry out of the recycle bin, back where it was; a chapter's deleted volume comes back with it. */
  rpc("RestoreDeleted", { id: Schema.String }, Schema.Void),

  /** A text now, and again after every write to it. */
  watch("WatchDocument", DocumentRef.fields, Schema.String),
  rpc("ApplyChange", ApplyChangeInput.fields, ApplyResult),

  /**
   * A document's versions, newest first, now and after each save. One person's saves within ten minutes are one
   * version; versions over a day old thin to the last of each day. The newest is the document as it is.
   */
  watch("WatchVersions", { doc: Schema.String }, Schema.Array(Version)),
  rpc("TextAt", { ...DocumentRef.fields, version: Schema.Number }, Schema.String),
  rpc(
    "Compare",
    { ...DocumentRef.fields, from: VersionRef, to: VersionRef },
    Schema.Array(DiffSegment),
  ),
  rpc("Search", { query: Schema.String }, Schema.Array(SearchHit)),

  /** The lore entries now, and after each change to one. */
  Rpc.make("WatchLore", { success: Schema.Array(LoreEntry), error: BoundError, stream: true }),
  /** The lore entries whose name or an alias appears in `text` (the writer's selection), longer names first. */
  rpc("FindLore", { text: Schema.String }, Schema.Array(LoreEntry)),
  /** Returns the new entry's id. Its name is renamed, and its text written, through ApplyChange. */
  rpc(
    "CreateLore",
    {
      name: Schema.String,
      category: Schema.String,
      aliases: Schema.optional(Schema.Array(Schema.String)),
    },
    Schema.String,
  ),
  rpc(
    "SetLoreInfo",
    { id: Schema.String, category: Schema.String, aliases: Schema.Array(Schema.String) },
    Schema.Void,
  ),
  /** Moves a lore entry to the recycle bin. */
  rpc("DeleteLore", { id: Schema.String }, Schema.Void),

  /** The submitted drafts not yet closed, now and after each change to one. */
  Rpc.make("WatchDrafts", { success: Schema.Array(Draft), error: BoundError, stream: true }),
  rpc("OpenDraft", { id: Schema.String }, DraftReview),
  /** Writes one change as the agent's save; a change whose sentences the writer rewrote since comes back `stale`. */
  rpc("AcceptChange", { draft: Schema.String, change: Schema.String }, DraftReview),
  rpc("RejectChange", { draft: Schema.String, change: Schema.String }, DraftReview),
  /** Rejects every change still open. */
  rpc("DiscardDraft", { id: Schema.String }, DraftReview),

  /** For agents, through `bound mcp`: nothing here writes the book; drafts wait for the writer. */
  query("AgentToc", AgentToc),
  rpc("ReadDocuments", { docs: Schema.Array(Schema.String) }, Schema.Array(DocumentTexts)),
  /** Returns the new draft's id. */
  rpc(
    "CreateDraft",
    { agent: Schema.String, task: Schema.String, note: Schema.optional(Schema.String) },
    Schema.String,
  ),
  rpc(
    "EditDraft",
    { draft: Schema.String, ...DocumentRef.fields, old: Schema.String, new: Schema.String },
    Schema.Void,
  ),
  rpc(
    "ProposeChapter",
    {
      draft: Schema.String,
      after: Schema.String,
      title: Schema.String,
      outline: Schema.String,
      text: Schema.String,
    },
    Schema.Void,
  ),
  rpc(
    "ProposeLore",
    {
      draft: Schema.String,
      name: Schema.String,
      category: Schema.String,
      aliases: Schema.Array(Schema.String),
      text: Schema.String,
    },
    Schema.Void,
  ),
  rpc("SubmitDraft", { draft: Schema.String, note: Schema.optional(Schema.String) }, Schema.Void),

  /** Puts the whole document back as the version had it, as a new version; the one it replaces stays. */
  rpc("RestoreVersion", { doc: Schema.String, version: Schema.Number }, Schema.Void),
) {}

export const BoundRpcs = AppRpcs.merge(BookRpcs);
