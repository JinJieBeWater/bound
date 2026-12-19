import {
  AgentToc,
  BoundRpcs,
  DocumentRef,
  DocumentTexts,
  DraftReview,
  SearchHit,
} from "@bound/contracts";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Schema from "effect/Schema";
import { McpProtocol, McpServer, Tool, Toolkit } from "effect/ai";
import { RpcClient, RpcSerialization } from "effect/rpc";
import * as Socket from "effect/socket/Socket";
import { BunStdio } from "@effect/platform-bun";

/** Where a running server says how to reach it, for `bound mcp`. */
export const serverFile = (dataDir: string) => `${dataDir}/server.json`;

const ServerFile = Schema.fromJsonString(
  Schema.Struct({ port: Schema.Number, token: Schema.String, pid: Schema.Number }),
);

/** No bound server is running for this data folder (no server file, or the process that wrote it is gone). */
class NotRunning extends Schema.TaggedError<NotRunning>()("NotRunning", {}) {}
/** The server file names a live process, but nothing answered on its port. */
class NoAnswer extends Schema.TaggedError<NoAnswer>()("NoAnswer", {}) {}

/** Writes the server file for this process; it goes when the scope closes, unless another server replaced it. */
export const announce = (dataDir: string, server: { port: number; token: string }) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;
    const content = yield* Schema.encodeEffect(ServerFile)({ ...server, pid: process.pid });
    yield* fs.writeFileString(serverFile(dataDir), content, { mode: 0o600 });
    yield* Effect.addFinalizer(() =>
      fs.readFileString(serverFile(dataDir)).pipe(
        Effect.flatMap((now) => (now === content ? fs.remove(serverFile(dataDir)) : Effect.void)),
        Effect.ignore,
      ),
    );
  });

const INSTRUCTIONS = `bound is the writer's novel editor. Through these tools you read the book open in it and propose changes in drafts; nothing you do changes the book until the writer accepts it, change by change.

Start with \`toc\`: the volumes and chapters (by id, with numbers and titles), the lore entries, and the writer's notes for agents. Follow those notes. Read texts with \`read\`; find words with \`search\`. Texts are plain text, one paragraph per line.

To propose changes: \`create_draft\`; then \`edit\` (replace a passage that appears exactly once in the text), \`create_chapter\` and \`create_lore\`; then \`submit_draft\` with a note for the writer. Ask in that note for what the tools cannot do, such as deleting, moving or renaming chapters. A submitted draft cannot change; \`draft_status\` shows what the writer did with it.`;

const DocPart = Schema.Literals(["title", "outline", "text"]);

const tool = <const Name extends string, P extends Schema.Top, S extends Schema.Top>(
  name: Name,
  description: string,
  parameters: P,
  success: S,
) =>
  Tool.make(name, {
    description,
    parameters,
    success,
    failure: Schema.String,
    failureMode: "return",
  });

export const Tools = Toolkit.make(
  tool(
    "toc",
    "The book's volumes and chapters, its lore entries, and the writer's notes for agents.",
    Tool.EmptyParams,
    AgentToc,
  ),
  tool(
    "read",
    "Every text (title, outline, text) of chapters, volumes or lore entries by id; `synopsis` is the book's synopsis.",
    Schema.Struct({ docs: Schema.Array(Schema.String) }),
    Schema.Array(DocumentTexts),
  ),
  tool(
    "search",
    "Where words appear in the book: document id, part, line and column.",
    Schema.Struct({ query: Schema.String }),
    Schema.Array(SearchHit),
  ),
  tool(
    "create_draft",
    "Starts a draft for your proposals and returns its id. `agent` is your name (claude, codex…); `task` a few words on what you do.",
    Schema.Struct({ agent: Schema.String, task: Schema.String }),
    Schema.String,
  ),
  tool(
    "edit",
    "In a draft, replaces `old`, which must appear exactly once in the text (as the draft has it so far), with `new`. Use an empty `old` only to fill an empty text.",
    Schema.Struct({
      draft: Schema.String,
      ...DocumentRef.fields,
      part: DocPart,
      old: Schema.String,
      new: Schema.String,
    }),
    Schema.String,
  ),
  tool(
    "create_chapter",
    "In a draft, proposes a new chapter right after chapter `after`, with its title, outline and text. Several new chapters after the same `after` go in the order you propose them.",
    Schema.Struct({
      draft: Schema.String,
      after: Schema.String,
      title: Schema.String,
      outline: Schema.String,
      text: Schema.String,
    }),
    Schema.String,
  ),
  tool(
    "create_lore",
    "In a draft, proposes a new lore entry. `category` is a path like 人物/主角; `aliases` are other names it goes by.",
    Schema.Struct({
      draft: Schema.String,
      name: Schema.String,
      category: Schema.String,
      aliases: Schema.Array(Schema.String),
      text: Schema.String,
    }),
    Schema.String,
  ),
  tool(
    "submit_draft",
    "Hands the draft to the writer, with a note on what it does and anything you ask the writer to do. The draft cannot change afterwards.",
    Schema.Struct({ draft: Schema.String, note: Schema.String }),
    Schema.String,
  ),
  tool(
    "draft_status",
    "A draft's changes and whether the writer accepted, rejected or has not decided each one.",
    Schema.Struct({ draft: Schema.String }),
    DraftReview,
  ),
);

/** A failure as the agent reads it. */
const describe = (error: unknown): string => {
  const tagged = error as { _tag?: string; message?: string };
  switch (tagged._tag) {
    case "NotRunning":
      return "bound is not running; ask the writer to start it.";
    case "NoAnswer":
      return "bound did not answer; ask the writer whether it is running.";
    case "NoBookOpen":
      return "bound has no book open; ask the writer to open one.";
    case "EditNotApplicable":
      return `The edit does not apply: ${(error as { reason: string }).reason}`;
    case "DraftSubmitted":
      return "This draft was submitted and can no longer change; start another with create_draft.";
    default: {
      const { _tag, message: _, ...fields } = tagged as Record<string, unknown>;
      return `${String(_tag ?? "Error")} ${JSON.stringify(fields)}`;
    }
  }
};

const makeClient = RpcClient.make(BoundRpcs);
type Client = Effect.Success<typeof makeClient>;

/** Runs `use` with a client of the bound server running for `dataDir`. */
const withServer = <A, E>(dataDir: string, use: (client: Client) => Effect.Effect<A, E>) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;
    const raw = yield* fs
      .readFileString(serverFile(dataDir))
      .pipe(Effect.mapError(() => new NotRunning()));
    const server = yield* Schema.decodeUnknownEffect(ServerFile)(raw).pipe(
      Effect.mapError(() => new NotRunning()),
    );
    // A server that crashed left its file behind; a dead pid means nobody listens on that port.
    const alive = yield* Effect.try(() => process.kill(server.pid, 0)).pipe(
      Effect.as(true),
      Effect.orElseSucceed(() => false),
    );
    if (!alive) return yield* new NotRunning();
    const protocol = RpcClient.layerProtocolSocket().pipe(
      Layer.provide(Socket.layerWebSocket(`ws://127.0.0.1:${server.port}/rpc/${server.token}`)),
      Layer.provide(Socket.layerWebSocketConstructorGlobal),
      Layer.provide(RpcSerialization.layerJson),
    );
    // The socket lives as long as `use` runs, not just while the client is made.
    return yield* Effect.flatMap(makeClient, use).pipe(Effect.provide(protocol));
  }).pipe(
    // A pid reused by another program passes the check above, and nothing answers on the port.
    Effect.timeoutOrElse({ duration: "30 seconds", orElse: () => Effect.fail(new NoAnswer()) }),
    Effect.scoped,
    Effect.mapError(describe),
  );

/** The tools' handlers: each is one request to the running server. */
export const ToolHandlers = (dataDir: string) =>
  Layer.unwrap(
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const on = <A, E>(use: (client: Client) => Effect.Effect<A, E>) =>
        withServer(dataDir, use).pipe(Effect.provideService(FileSystem.FileSystem, fs));
      return Tools.toLayer({
        toc: () => on((c) => c.AgentToc()),
        read: ({ docs }) => on((c) => c.ReadDocuments({ docs })),
        search: ({ query }) => on((c) => c.Search({ query })),
        create_draft: (input) => on((c) => c.CreateDraft(input)),
        edit: (input) => on((c) => Effect.as(c.EditDraft(input), "Done: the draft has the edit.")),
        create_chapter: (input) =>
          on((c) => Effect.as(c.ProposeChapter(input), "Done: the draft proposes the chapter.")),
        create_lore: (input) =>
          on((c) => Effect.as(c.ProposeLore(input), "Done: the draft proposes the lore entry.")),
        submit_draft: (input) =>
          on((c) => Effect.as(c.SubmitDraft(input), "Submitted: the writer reviews it now.")),
        draft_status: ({ draft }) => on((c) => c.OpenDraft({ id: draft })),
      });
    }),
  );

export const PROTOCOLS = [
  McpProtocol.v2025_11_25,
  McpProtocol.v2025_06_18,
  McpProtocol.v2025_03_26,
  McpProtocol.v2024_11_05,
] as const;

/** The registrations of `bound mcp`: the tools, over the server running for `dataDir`. */
export const Registrations = (dataDir: string) =>
  McpServer.toolkit(Tools).pipe(Layer.provide(ToolHandlers(dataDir)));

/** `bound mcp`: an MCP server on stdin and stdout for coding agents. */
export const McpMain = (dataDir: string, version: string) =>
  McpServer.layerStdio({
    name: "bound",
    version,
    instructions: INSTRUCTIONS,
    protocols: PROTOCOLS,
    registrations: Registrations(dataDir),
    onStdinEnd: "interrupt",
  }).pipe(Layer.provide(BunStdio.layer));
