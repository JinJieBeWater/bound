# bound

A macOS desktop editor for writing web serial novels, built for one writer. A book is one SQLite file; coding agents read it through `bound mcp` and propose edits in drafts that the writer accepts piece by piece. Design: [docs/artideck/specs/2026-12-13-bunsho-design.md](docs/artideck/specs/2026-12-13-bunsho-design.md), storage and drafts in [docs/artideck/specs/2026-12-15-book-sqlite-design.md](docs/artideck/specs/2026-12-15-book-sqlite-design.md).

## What we never compromise on

### A book is one file the writer owns

A book is one `.bound` SQLite file, complete whenever no write is running (no `-wal` beside it), so copying it is a backup. What belongs to the app and not to one book lives in the root database `bound.sqlite` in the app's data folder, never in a book. The tables stay portable to Cloudflare Durable Objects: every query goes through Effect's `SqlClient`, transactions only through `sql.withTransaction`, and driver-specific settings stay in `BookDb.ts`.

### The writer accepts every word

Agent edits reach the manuscript only through drafts that the writer accepts change by change; no agent tool writes the book. Every write of a text goes through the server's one apply-change path, which merges against the text the edit started from and records who wrote it.

## How we work

We like ambitious ideas, simple systems, and software that feels obvious. Do not preserve complexity just because it already exists. Do not introduce machinery because it looks architecturally impressive. Understand the real constraint, then fight for the smallest model that makes the correct behavior unsurprising.

Channel both "measure twice, cut once" and "yagni". Fight scope creep. Try to honor the dev's intent in both a minimal and realistic fashion.

The rest of this document is meant to help you navigate the codebase and make changes effectively. Think of these instructions less as "hard rules", more as "good defaults". The developer's preferences should be able to override anything here.

### How a change goes

Most work is polish: a screen, its words, a bug. Polish goes straight to code: change it, run the tests that reach it, look at it once in the real app, commit. Your reply carries the proof: the test command with its result, and the screenshot paths. This is the whole process for polish, and it overrides the brainstorming, spec and verify-report steps workflow skills ask for.

- **A new screen or a new way through the app.** Show it before building, as one artboard or the working screen, and build once we agree. Draw what a native macOS app or T3 Code would do; the conventional pattern wins over a distinctive one.
- **A change to what a book holds, a contract, or what agents may do.** Write the decision and its reasons down first, beside the storage design in `docs/artideck/specs/`, and get it approved. Workflow skills (brainstorming, specs, verify reports) belong here, or wherever we ask for them.
- **Motion inventories.** The `nsh` skills ask for one per screen; write one for a new screen or a change to what moves; a tweak to an existing screen goes without.

## A small glossary

We need to be on the same page with terminology. When communicating, use this language:

- **you** means the agent reading this file and changing this project.
- **we, us, and maintainers** mean the people building this project. These are who you are talking to now.
- **user** means the person using what this project ships.

- **book** is one novel's `.bound` file: volumes and chapters (ordered by integer position), lore entries (设定, filed under the writer's own category paths), and their texts.
- **text** is one part of one document, addressed as `{ doc, part }`: a chapter's `title`, `outline` and `text`, a volume's `title` and `outline`, a lore entry's `title` (its name) and `text`, and the book's `synopsis` (总纲) and `agent-notes` (what the writer tells agents).
- **chapter number** is a chapter's place among the chapters that are not extras (番外, a flag on the chapter); it is computed, never stored. A volume holding only extras takes no volume number.
- **outline** without a qualifier means a chapter outline (章纲).
- **version** is a saved state of one document (a chapter's title, outline and text together), recorded with every save: one person's saves within ten minutes are one version, and versions over a day old thin to the last of each day. **backup** is a copy of the whole book file in `<name>.backups/` beside it, made when the book closes.
- **recycle bin** holds deleted volumes, chapters and lore entries; nothing the writer deletes is gone.
- **draft** is an agent's proposal, stored in the book: edits to texts, new chapters and new lore entries, reviewed once the agent submits it. Not a chapter the writer has not finished.
- **apply change** is the single server method that writes a text: editor saves, accepted draft changes and restores all use it.

## Ways to hurt yourself

1. **Killing by pattern.** Never `pkill -f`, `pgrep | kill`, or `kill` a PID you found by matching a name, path, or worktree string. Your own agent process has this worktree's path in its argv, and this machine runs several other dev servers at once. Kill only a PID you captured at spawn, or the owner of your port after confirming its cwd is your worktree.

2. **Writing to a real book.** Tests and spikes work on a copy of a book in a temp directory. A real book is a `.bound` file holding someone's manuscript.
3. **Upgrading pinned beta versions casually.** NSH 0.10, `effect` 4, and `vite-plus` are young; check NSH QuickJS compatibility before bumping any of them.

## Hit every surface

The most common defect is a change that works on the path you tested and is missing everywhere else. Before calling work done, walk this list and say which entries applied:

- **Entry points.** A behavior reachable from one place is usually also reachable from others. Fixing one is not fixing the feature.
- **Agents.** A capability a user can trigger is usually one an agent should reach through tools, and scheduled tasks run the same paths. That only works when it is a service method, not handler code.
- **Contracts.** Anything crossing a process or network boundary is typed in one place. Change the schema and every consumer follows.
- **Reverse states.** If you added a way in, add the way out and the way to see it. Snooze needs unsnooze. Close needs reopen. A one-way door is a bug.
- **Docs.** Check whether the change makes existing guidance inaccurate. Apply the [documentation rules](#documentation) before adding anything.

Surfaces here: the NSH desktop app, the Effect server, and the agent tools of `bound mcp` (`Mcp.ts`). A change to what a book holds touches all three.

## Dev servers

- The NSH CLI (`nsh` 0.10) is not on npm; it must be installed on the host.
- `bun run dev` runs `bound Dev` with hot reload against `bun apps/server/src/main.ts` and the writer's real data (building `apps/desktop/@bound/bound-server` only when absent); `bun run dev:sandbox` runs `bound Sandbox` isolated in `.dev-data/`. The desktop app's tests need a real host, because the app spawns the server: `nsh test apps/desktop --target macos` with `BOUND_SERVER_ENTRY` (the path to `apps/server/src/main.ts`) and one throwaway folder as both `BOUND_DATA_DIR` and `BOUND_BOOKS_DIR` (where new books go, `~/Documents` otherwise).

- Stop what you started, by the PID you tracked. See "Killing by pattern".
- Run dev servers and builds from your own shell so they end with your session. Do not detach them with `systemd-run`, `nohup`, `setsid`, or `tmux` unless the user asks for one that outlives the session. Detached servers ran for weeks and filled RAM and swap.
- Need a second checkout? `git worktree add` it next to this worktree, not in `/tmp`. Remove it when done.

## Test data

An empty database is a bad test. Seed your sandbox with a copy of real data instead of pointing at live state. Copy in, never symlink. Data flows one way: into your sandbox, never back out.

## Verifying

- Fast check: `bun run check`. One test file: `bunx --bun vp test <path>` (tests run under Bun, as the server does). One desktop flow: `nsh test apps/desktop --target macos --filter <part of its name>` while you iterate, and the whole of `App.test.tsx` once before you commit.

- Test behavior that can break, such as orchestration, protocol translation, auth and permission guards, persistence and migrations, external-format parsing, race fixes, and the logic a bug fix changed. Leave out tests for what types already guarantee, trivial logic, copy text, smoke runs, mock-call mirrors, callback wiring, and props rendered to static markup.
- Extend before you add. When an existing test or table covers the behavior, add a row or an assertion there. Write a new test only when no case fits.
- Test at one layer: the lowest one that fails on `main`. Do not repeat the case in a wrapper test, at each call site, or in copies of the same logic.
- Write a desktop test in `App.test.tsx` only for behavior that needs the real app: layout and scrolling, focus and pointer input, native menus, or a screen wired to the server. Logic a screen calls gets a unit test beside it.
- **Do not run repo-wide checks** unless asked. CI (`.github/workflows/ci.yml`) runs lint, the type checks and the server tests on every push; the desktop tests run only on a Mac with a screen, before you commit.
- Backend behavior changes ship with focused tests for that behavior.
- Proof for a bug fix depends on the bug. Logic, data, state, and protocol bugs get a failing test first (the fewest that fail on `main` for that reason, in an existing case where one fits), then the fix. Purely visual bugs (spacing, colour, alignment, a layout shift) get before/after captures as their proof and no test. A server-only fix with no visible surface ships the test plus a short runtime transcript.
- Never wait on sleeps or polling. Await the event, promise, or queue item that marks the milestone. A test that needs a timeout to pass is wrong.
  - No per-test timeout argument or `retry`. Flaky tests are fixed, not retried.
  - No `performance.now()` or `Date.now()` deltas. Assert on events and counts, not elapsed time.
  - `it.skip` and friends need a tracking issue on the line above: `// quarantine: #1234 <why>`.
- User-visible changes get one integrated pass in a real client (`test-bound-app`). The primary agent does this once after integrating. Subagents do not launch their own dev servers.
- Real agent turns cost money. Use a free replay or mock provider when one exists. Use a real provider only when the change depends on that provider's behavior, and then pick its cheapest model.

## Releasing

- `scripts/release.sh <version>` raises `apps/desktop/nsh.json`, checks, packages, and commits and tags `v<version>`; `scripts/release.sh publish <version>` pushes them, and CI (`.github/workflows/release.yml`) builds and publishes the GitHub release the app updates from. Releases are signed with the self-signed `bound Local Signing` certificate (`~/.config/bound/signing.p12` and `signing.password`, secrets `BOUND_SIGN_P12` and `BOUND_SIGN_PASSWORD` in CI, next to `BOUND_UPDATE_KEY`) so the designated requirement survives updates; never replace it casually, or macOS forgets every install's 文稿 grant. A local build signs ad hoc unless `BOUND_SIGN_IDENTITY` is set.

## Pull requests

- Never make a PR unless the developer explicitly asks you to do so.
- `origin` is not always GitHub. Check `git remote get-url origin` before your first forge command and use that forge's CLI and skill.
- Conventional commit titles, plain language: `fix(web): new threads no longer spike CPU`.
- Body: the problem in a sentence or two, then how you fixed it. End with the model and harness that did the work.
- UI changes need before/after images. Motion or timing needs a short video.
- Upload PR evidence to the forge. Never commit PR-only screenshots or assets.
- One request is one PR. Split it only when the maintainer asks.
- When babysitting: do not poll or sleep. Verify each bot finding against the source, fix real ones, dismiss false positives with a written reason. Stay quiet when nothing is new. Stop when the bots are green on the latest commit.

## Documentation

Most code changes do not need an internal documentation change. Agents can read the code.

- Internal docs are for architectural decisions and their reasons, constraints that span components, and implementation traps that are hard to discover from the source. Before adding a paragraph, ask what a maintainer would get wrong without it. If reading the relevant code answers the question, leave it out.
- Do not document every feature, enumerate fields or methods, narrate control flow, maintain file catalogs, or append PR summaries. Types, tests, and code already record the implementation. The glossary defines shared vocabulary; it is not a feature index.
- A local reason the code can't show goes in a short nearby code comment. Use an internal doc when the reasoning crosses boundaries or needs context the code cannot carry well. Link to the relevant source instead of copying it.
- When a documented decision or constraint changes, rewrite or remove the affected text. Do not append another account of the new behavior. A new internal page needs a distinct, durable reason to exist.
- User docs help users accomplish tasks. Give each major feature a concise section explaining what it does, how to start, and anything unintuitive. A settings path is useful; descriptions of visible buttons, icons, layouts, animations, or every UI state are not. Before adding text, ask what task or decision it helps the user with.
- Keep user docs in the shipped product's voice, without implementation details or contributor tooling. Update the relevant feature section when how to use it changes. A UI tweak does not need a documentation entry, and a new control does not need its own page.
- Operations docs hold maintainer setup, release, and debugging procedures. Instructions for operating what users install belong in user docs.

## Plans and work artifacts

- Do not commit implementation plans, research notes, or agent scratch files. Keep temporary working material outside the worktree.
- Track active maintainer work in the issue or project item that owns it.
- A merged PR is the implementation record. Close or update its tracking item when the work lands; do not preserve a second checklist in the repository.

## How it works

The Effect 4 server (Bun, compiled to one binary) is the only process that writes a book; it holds the book file's lock while the book is open. The NSH desktop app spawns it at launch, stops it on quit, and talks to it with `effect/rpc` over a localhost WebSocket; schemas live in `packages/contracts`. Agents run `bound mcp` (the same binary with the `mcp` argument), an MCP server on stdio whose tools call the running server through the port and token it writes to `server.json` in the data folder. Diffs and three-way merges split text into sentences, because a whole paragraph is one line.

## Where code lives

- `apps/desktop` - NSH (TSX on QuickJS). No `Intl`, no file watching, no listening sockets: anything that needs them belongs in the server. The screens follow [apps/desktop/DESIGN.md](apps/desktop/DESIGN.md). `components/ui/` and `lib/ui/` are [shadcn-nsh](https://shadcn-nsh.aning.dev/)'s NSH 0.10 line from its `main`, at the commit `nsh-ui.json`'s registry pins (no npm release has it yet; the 0.20.0 CLI installs from it), copied in with `bunx shadcn-nsh@0.20.0 add <name>` and ours to change; the theme is `themes/bound.ts` (NSH Gallery's theme with our sizes, the build-time preset in `lib/ui/preset.ts`) with the same values in `theme.json`. Mark a change to a copied file with a `bound:` comment, and check `shadcn-nsh diff` before `add --overwrite`. To move to a newer registry commit, `add` every item from the old and the new commit into two scratch apps and three-way merge (`git merge-file`) those into ours: the registry's JSON has its imports before the CLI rewrites them. The macOS menu bar and context menus are native (`nsh/desktop` `Menu`), so a command lives in both the menu and ⌘K's command list in `App.tsx`. Native inputs draw above views, so anything that must cover one (a toast, a dialog) goes in an `Overlay`. A save that waits for a pause in typing goes through `TextSync` or `debounced` (`src/book/textSync.ts`): `finishSaves` runs them before another book opens, the book closes or the app quits, and a timer of its own would be lost.
- NSH's official guides rule the desktop app: the `nsh` skill (Coding Guides) for its code, `nsh-design-guides` for any screen. Where `DESIGN.md` or a web shadcn habit disagrees with them, follow the guide and fix `DESIGN.md`. The skills sit in `.agents/skills/`, locked in `skills-lock.json` to the NSH release we build with; when NSH moves, add them again from the new tag (`bunx skills add https://github.com/longbridge/nsh/tree/<tag>/skills -p -a claude-code codex --skill '*'`).
- The desktop tests drive a real app (`App.test.tsx`). After `chooseMenuItem` the window swallows the next press while it becomes key again, so the tests press `id:tab-toc` first, except when the menu opens a dialog: that press would land outside it and close it.
- `apps/server` - the Effect services; `Rpc.ts` maps each rpc to one service method and turns database failures into contract errors. Services that work on a book belong in `BookLayer` (`Library.ts`): built when the book opens, released in reverse when it closes, so the closing backup is made before the file is let go. The book's tables are the one migration in `BookDb.ts`; with no real users yet, change it in place. Every row read from a book is decoded with Schema (`SqlSchema` through `Rows.ts`), never cast: a book file can be damaged or edited outside the app. Time comes from `DateTime` in the writer's local zone, settings from `Config`. Tests make books in temp folders (`BookTestLayer`).
- `packages/contracts` - the rpc groups (`AppRpcs` for the app, `BookRpcs` for the open book) and every schema that crosses the websocket.

- `.repos/` - vendored read-only references. Prefer their patterns over invented ones. Never edit or import from them. Refresh one when you bump the dependency it mirrors.

## Taste

- Complexity belongs at the adapter boundary. Orchestration stays pure, UI stays dumb.
- Server features are services; transports stay thin. An RPC handler, HTTP route, or MCP tool decodes input, calls one service method, and maps errors.
- UI library components own their look. Pick a `variant` or `size`; do not restyle one with `className`. If none fits and the look is a generic concept, add a variant to the component; a look that belongs to one feature stays in that feature's own component. Layout classes (width, flex, margin, position) belong on the parent.
- Inferred types over annotations. `any` is the enemy.
- File names follow Effect and T3 Code: a module imported as a namespace or exporting one service is PascalCase after it (`import * as Prose from "./Prose.ts"`, `Manuscript.ts`); entry points, helpers and the contracts' schema files are camelCase; a test takes its file's name.
- Default to no comment. Write one only for a constraint, an external quirk, or an invariant the code can't show, in one line where you can and four at most. Don't restate names or signatures, narrate steps, record history, or explain the fix you just made; the PR carries that.
- No continuously repainting animations; they peg the GPU on high-refresh displays.
- If a rule here fights the task in front of you, say so loudly and get a human sign-off before breaking it.

## Additional tips

- Security is important, but should not be over-indexed on, especially for dev mode/maintainer-only features.
