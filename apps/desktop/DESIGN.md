# bound desktop: design standards

The rules every screen of the desktop app follows, for people and coding agents alike. They come from NSH's Design Guides (`.agents/skills/nsh-design-guides`); this file holds what bound decided on top of them, and the code holds the values (`themes/bound.ts`, `src/look.ts`). When a decision here changes, rewrite it in place.

## What the screens are for

Screens are laid out by what the writer needs while writing, not by what the book contains:

| How often         | What                                                                     | Where it lives                                                |
| ----------------- | ------------------------------------------------------------------------ | ------------------------------------------------------------- |
| All the time      | The text, this chapter's outline, the outlines of the chapters around it | Always on screen                                              |
| Now and then      | One character's, place's or thread's lore entry                          | Appears when called up                                        |
| Not while writing | Other volumes, the lore category tree, the recycle bin, history          | Out of sight; reached from ⌘K, a context menu or the menu bar |

Out of scope for now: a conflict screen (the writer's own save wins a sentence both sides changed), an agent and draft-review screen (designed separately later), drag reordering, moving chapters across volumes, inserting a chapter mid-volume, daily word counts and writing stats, book-wide replace, annotations, export, bold and italic, and a 「下一章」 prompt after the text (the sidebar already shows the next outline).

Decided against: a switch for marking changes in history (they are always marked), 「上次写到…」 on the book home (opening a book already returns to the caret), entry counts after lore categories, and renaming a book from the shelf's context menu (the book home renames it).

Settled while building:

- One book is open at a time; opening another from the shelf replaces it, after finishing unsaved writing.
- A chapter reopens at its last caret, kept on this Mac rather than in the book; a chapter never opened here starts at the top.
- A chapter restored from the recycle bin is not opened; its toast offers 打开, so the writer can restore several in a row.
- 移到废纸篓 runs when its toast goes or the app quits: macOS does not let the app move a file back out of `~/.Trash`, so undo within those seconds is a plain restore.

## Platform and density

- macOS desktop only, pointer and keyboard. Density is medium; toolbars and overlays are compact.
- One book per window. The sidebar and the version column sit on the system sidebar material (the book window's `backdrop="sidebar"`), or on the opaque `sidebar-solid` grey when 设置 › 外观 turns the material off. The text area, overlays and the bookshelf window are opaque.
- Window zoning by scope:
  - Traffic lights right side: always `PanelLeft` (sidebar toggle) → book title (opens book home), whether the sidebar is open or collapsed. No persistent shelf icon in the book window (shelf opens via menu bar, ⇧⌘O, or ⌘K).
  - Sidebar header: `目录 | 设定` tabs + a single compact `+` button at the trailing edge (`目录` opens a 2-item popover for 新建章节 at the latest volume's end and 新建卷; `设定` creates a lore entry directly). Lists hold pure book data; multi-volume headers carry a trailing `+` and context menu to add chapters to any specific volume.
  - Main area top & bottom bars: borderless unified paper (scroll edges fade over `fade` = 12pt). Top-right shows only controls valid for the current view (chapter: 章纲 `⌘\`, 搜索 `⌘K`, 历史版本 `⌥⌘Y`; lore/home: 搜索 only, never disabled dead icons). Bottom-right shows `当前 N 字` (or save error + 重试).
  - Chapter canvas: eyebrow chapter number (`第一章` / `第二卷 · 第六十一章` / `番外`) above a standalone 28pt serif title (`无标题` placeholder), directly into prose (`开始写作…`). Chapter outline uses the single `⌘\` / top-right toggle: on wide main panes (≥ 920pt), a frameless sticky margin note on the same paper surface beside prose; on narrow panes (< 920pt), an in-place outline editor page that preserves prose scroll and caret.
  - Lore & book home pages: eyebrow + heading + clean label-value rows / section headers parted by hairlines, no heavy gray boxes.
- Minimum window size is 760 × 520. The 640 column narrows to 480 first. After that the sidebar collapses, the same as ⌘B. In history the table of contents collapses before the version column does.
- No sounds. Icons are Lucide only, from `nsh-icon-lucide` (re-exported in `components/icons.ts`, drawn by `nsh-icon`), 14 or 16.
- Fonts are system fonts only, never bundled. The interface uses the system sans with PingFang SC. What the writer writes is set in the font, size, leading and column width 设置 › 写作 picks (Songti SC 18 on 34 in 640 by default; the classes are in `src/look.ts`).

## Tokens

Every colour, size, radius and duration is a token. Presentation code never holds a literal. The colours, shadows and surface finish are NSH Gallery's (`lib/ui/base.ts`), which `themes/bound.ts` extends with the design's shapes, sizes and motion; `theme.json` holds the same colours for classes. The names follow the guide's semantic roles. Names outside the role table are `hover`, `press`, `sel`, `ins`, `hl`, `cover` and the `sidebar-*` washes.

| Role    | Token                                         | Use                                                                                                                                                                                                                                                                                                                           |
| ------- | --------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Grounds | `background`, `sidebar`, `popover`, `cover`   | The text layer, the material tint (the only layer that sets transparency), every overlay, a book's cover                                                                                                                                                                                                                      |
| Text    | `foreground`, `muted-foreground`              | Two greys. What the writer typed is `foreground`, in a field too; `muted-foreground` is for labels, meta and placeholders                                                                                                                                                                                                     |
| Lines   | `border`, `line`; `input`                     | Frames and section hairlines. A field's edge is the gallery's quiet hairline, under 3:1                                                                                                                                                                                                                                       |
| States  | `hover` 4% < `accent` (current) < `press` 10% | A row's grounds. On the material: `sidebar-hover` 3%, `sidebar-accent` 6%, `sidebar-press` 8%                                                                                                                                                                                                                                 |
| Citrus  | `primary`, `primary-ink`, `sel`, `hl`, `ins`  | NSH citrus green (`#b4e04a` / `#c4ec6a`) under dark ink `#13160c`; lime text, icons and the caret are `primary-ink` (`#457f00` / `#c4ec6a`). Only for the primary action, switches, the highlighted option in ⌘K and menus, selection and find hits, the caret, and text added in history. The focus `ring` is a neutral grey |
| Red     | `destructive`                                 | Only for delete and 未保存                                                                                                                                                                                                                                                                                                    |

The current row's ground is `accent`, not `current`: Tailwind's `bg-current` means `currentColor`.

## Type

- Five sizes: 28 (`heading`), 18 (`prose`), 16 (`title`), 14 (`ui`), 12 (`meta`). Each screen uses at most four.
- Two weights: 400, and 600 for headings (chapter, book and volume names, dialog and page titles, lore names, group names, search hits).
- Secondary text is told apart by colour (`muted-foreground`), not by a smaller size.
- The classes are in `src/look.ts`.

## Sizes, spacing and radii

One `size` sets height, padding, text, icon, gap and radius together. Heights are minimums.

| size         | Height | Side padding | Text | Icon | Gap | Radius |
| ------------ | ------ | ------------ | ---- | ---- | --- | ------ |
| md (default) | 32     | 12           | 14   | 16   | 8   | 8      |
| sm           | 28     | 8            | 14   | 14   | 4   | 4      |
| xs (Kbd)     | 20     | 4            | 12   | —    | —   | 4      |

- A list row is 36, and a chapter with an outline is 56. Rows put their icon in a 16 slot, so the text starts at 40.
- Spacing comes from 4 · 8 · 12 · 16 · 24 · 32 · 48 only.
- Radii are 8 for controls, 12 for dialogs and ⌘K, and 4 for small controls and selection grounds. Nested shapes are concentric: an inner radius equals the outer radius minus the gap. A floating bar is 8 with 4 padding, so its buttons are sm with radius 4.
- A scroll edge with no hairline fades its content over 12 (`fadingEdgeLength`, token `fade`), on that edge only.
- Shadows are the theme's surfaces (`surface(role)`, `surfaceShadow(role)`), never Tailwind's `shadow-*`: `card` for covers and settings groups, `overlay` for menus, toasts and ⌘K, `modal` for dialogs.
- Buttons are `ghost` in bars and inline, `secondary` (raised: an edge, a top highlight and a contact shadow) when they stand on a page, `default` (the lime with its sheen) for at most one main action per surface, and `destructive`; `outline` is not used.

## Interaction states

|        | Hover                                        | Press                       | Current / open            | Focus (keyboard only)                     | Disabled                                  | Pending                                         |
| ------ | -------------------------------------------- | --------------------------- | ------------------------- | ----------------------------------------- | ----------------------------------------- | ----------------------------------------------- |
| Row    | `hover`                                      | `press`; rows don't scale   | `accent`; no hover on top | 3 px `ring` outside, following the corner | 50% opacity, no hover or press, announced |                                                 |
| Button | the theme's (`feedback` in `lib/ui/base.ts`) | the theme's, scaled to 0.97 |                           | 3 px `ring`                               | the theme's                               | 70% opacity, same size, no second press, `busy` |
| Cover  | Scales to 1.01                               | `press` ground              |                           |                                           |                                           |                                                 |

Buttons press to 0.97 on a soft settle (`cubic-bezier(0.22, 1, 0.36, 1)`), and icon buttons to 0.95.

Something that is on (the 章纲 switch, the lore name in the selection bar) is a `Toggle`, on at the gallery's neutral `on` ground. The chosen tab is the gallery's pill on its capsule track.

## Motion

| Token            | Duration | Use                                                              |
| ---------------- | -------- | ---------------------------------------------------------------- |
| `instant`        | 120      | Hover grounds, colour changes, overlays leaving                  |
| `fast`           | 180      | Press, control states, the selection bar, ⌘K and dialogs opening |
| `base`           | 240      | The current ground sliding, chevrons, folds, toasts              |
| `slow`, `slower` | 360, 500 | Not used                                                         |

- Only what the writer calls up over the page moves: ⌘K, dialogs, menus, the selection bar, toasts. Pages, chapters, tabs, the margin outline and list rows change in place, as in T3 Code.
- Entering eases out, moving between two places eases in-out, and leaving eases in. Leaving is faster than entering.
- Entering starts from a scale of 0.98, with no offset; a toast slides in from its edge.
- Nothing repaints continuously.
- With Reduce Motion on, transitions finish at once, with no offset or scale. Layout changes jump.
- An overlay that comes and goes keeps itself through its exit with `Presence` (`src/Presence.tsx`).

## Words

- The lexicon: 书, 卷, 章, 番外, 章纲, 卷纲, 总纲, 设定, 历史版本 (the command; the column's title is 历史), 回收站, 书架, and 废纸篓 (the system's).
- An item that opens a dialog, a window or needs more input ends with 「…」: 新建书…, 打开书…, 书架…, 搜索全书…. The selection bar's 搜索全书 acts at once, so it has none.
- Errors say what happened in plain words and what to do next. The technical text goes to the log.
- Every command a key reaches is also in the menu bar with the same shortcut, and in ⌘K. An item that can't act is disabled, never hidden.
