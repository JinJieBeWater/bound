import type {
  LoreEntry,
  OpenedBook,
  Plan,
  PlanChapter,
  PlanUpdate,
  PlanVolume,
  SearchHit,
} from "@bound/contracts";
import { Button as Press, TitleBar } from "nsh/base";
import {
  cleanup,
  computed,
  effect,
  keymap,
  PanResponder,
  signal,
  Text,
  untracked,
  View,
} from "nsh";
import { currentWindow, Menu } from "nsh/desktop";
import { call, watch } from "../client.ts";
import { createToaster } from "@/components/ui/toast";
import { chapterLabel, chineseNumber, clip, volumeLabel } from "./format.ts";
import { sidebarGround, type } from "../look.ts";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { ListItem } from "@/components/ui/list-item";
import { tooltipBubble } from "@/components/ui/tooltip";
import { IconButton } from "@/components/ui/button";
import {
  FilePlus,
  FolderPlus,
  History,
  PanelLeft,
  Plus,
  Search,
  TextAlignStart,
} from "@/components/icons";
import { motionClass } from "@/lib/ui/motion";
import { Toggle } from "@/components/ui/toggle";
import { motion as themeMotion } from "@/lib/ui/theme";
import { Presence } from "../Presence.tsx";
import { feedback } from "@/lib/ui/theme";
import { ChapterEditor } from "./ChapterEditor.tsx";
import type { Find } from "./find.ts";
import { readPlace, writePlace, type Place } from "./place.ts";
import { HistoryDialog } from "./HistoryDialog.tsx";
import { HomePage } from "./HomePage.tsx";
import { LorePage } from "./LorePage.tsx";
import { LoreTab } from "./LoreTab.tsx";
import { offsetOf, placeOf } from "./search.ts";
import { type PaletteCommand, SearchPalette, SearchResults } from "./SearchPalette.tsx";
import { Toc } from "./Toc.tsx";
import { TitleInset } from "./TopBar.tsx";
import { type Restored, TrashPage } from "./TrashPage.tsx";
import { loreNamed } from "./SelectionBar.tsx";
import { pendingUndo, toastPlain, toastUndo, type Undo } from "../undo.ts";
import { toastUpdate, type UpdateNotice } from "../updates.ts";

/** The plan a stream of updates builds: the whole plan, then chapter rows replaced as they change. */
export function applyUpdate(plan: Plan | undefined, update: PlanUpdate): Plan | undefined {
  if (update._tag === "Full") return update.plan;
  if (plan === undefined) return plan;
  return {
    ...plan,
    words: update.words,
    volumes: plan.volumes.map((v) => ({
      ...v,
      chapters: v.chapters.map((c) => (c.id === update.chapter.id ? update.chapter : c)),
    })),
  };
}

/** What the menu bar's 章 and 显示 menus act on in the book window, and whether each can. */
export interface BookMenu {
  /** Shows an update notice in this window. */
  notify: (notice: UpdateNotice) => void;
  /** The current chapter is an extra; undefined without a current chapter. */
  extra: boolean | undefined;
  /** The volume 删除卷 acts on (the one the keyboard is on in 目录, else the current chapter's) is empty;
   * undefined without one. */
  volumeEmpty: boolean | undefined;
  /** Whether the book has at least one volume for 新建章节. */
  hasVolume: boolean;
  /** The selection names a lore entry: 查看设定 can show its card. */
  lore: boolean;
  /** Whether the chapter outline is currently visible (margin on wide, page on narrow). */
  outlineOpen: boolean;
  newChapter: () => void;
  newVolume: () => void;
  deleteChapter: () => void;
  toggleExtra: () => void;
  deleteVolume: () => void;
  toggleOutline: () => void;
  /** ⌘K, holding the selected words. */
  search: () => void;
  showLore: () => void;
}

export interface BookWindowProps {
  book: OpenedBook;
  sidebar: () => boolean;
  /** ⌘B: the sidebar's toggle in the title row does the same. */
  toggleSidebar: () => void;
  /** The window got too narrow for the sidebar: it collapses, as ⌘B would. */
  collapse: () => void;
  /** The sidebar's width, dragged at its edge between 220 and 360; `done` once the drag ends. */
  sidebarWidth: () => number;
  setSidebarWidth: (width: number, done: boolean) => void;
  /** ⌘K: open with the query given, closed while undefined. */
  palette: () => string | undefined;
  setPalette: (query: string | undefined) => void;
  /** The app's commands ⌘K offers besides search. */
  commands: ReadonlyArray<PaletteCommand>;
  /** The chapter's history shows in a dialog over its text. */
  history: () => boolean;
  setHistory: (on: boolean) => void;
  /** 回收站 shows in the main area. */
  trash: () => boolean;
  setTrash: (on: boolean) => void;
  /** ⌘F in the chapter or its history. */
  find: Find;
  /** What the menu bar can do in this window, as it changes; undefined once the window goes. */
  onMenu: (menu: BookMenu | undefined) => void;
}

/** One book's window: the sidebar (目录 | 设定) and the chapter being written. */
export function BookWindow(props: BookWindowProps) {
  const updates = watch((c) => c.WatchPlan());
  const plan = signal<Plan | undefined>(undefined);
  effect(() => {
    const update = updates();
    if (update === undefined) return;
    plan.update((p) => applyUpdate(p, update));
  });

  // The column narrows from 640 to 480 first; under that the sidebar goes.
  const win = currentWindow();
  const narrow = computed(
    () => (win.state()?.contentBounds.size.width ?? Infinity) < props.sidebarWidth() + 480 + 48,
  );
  let wasNarrow = untracked(narrow);
  effect(() => {
    const now = narrow();
    if (now && !wasNarrow) untracked(props.collapse);
    wasNarrow = now;
  });

  const tab = signal<"toc" | "lore" | "search">("toc");
  // Esc took the sidebar from the search results back to 目录: the TOC built again puts the keyboard on the current row.
  const fromSearch = signal(false);
  effect(() => {
    if (tab() !== "toc") untracked(() => fromSearch.set(false));
  });
  const results = signal<{ query: string; hits: ReadonlyArray<SearchHit> } | undefined>(undefined);
  // A list of at most one, keyed by the search: a new 列出全部 builds the results again from its query.
  const resultList = computed(() => {
    const r = results();
    return r === undefined ? [] : [r];
  });
  // Bumped by a jump to the chapter already open, so its editor starts again at the hit.
  const jumps = signal(0);
  /** What the main area shows: the chapter being written, a lore entry, or the book's home. */
  const view = signal<{ kind: "chapter" } | { kind: "lore"; id: string } | { kind: "home" }>({
    kind: "chapter",
  });
  const lore = watch((c) => c.WatchLore());
  const fresh = signal<string | undefined>(undefined);
  const loreShown = computed(() => {
    const v = view();
    return v.kind === "lore" ? lore()?.find((e) => e.id === v.id) : undefined;
  });
  const openLore = (id: string) => {
    props.setTrash(false);
    props.setHistory(false);
    narrowOutline.set(false);
    view.set({ kind: "lore", id });
  };
  // Main area width drives the unified outline presentation: right margin on wide (>= 920), page flip on narrow.
  const mainWidth = signal(1000);
  const wide = computed(() => mainWidth() >= 920);
  const marginOpen = signal(true);
  const narrowOutline = signal(false);
  let wasWide = untracked(wide);
  effect(() => {
    const now = wide();
    if (now && !wasWide && untracked(narrowOutline)) {
      untracked(() => {
        marginOpen.set(true);
        narrowOutline.set(false);
      });
    }
    wasWide = now;
  });
  const outlineOpen = computed(() => (wide() ? marginOpen() : narrowOutline()));
  // History is a chapter's: asked for on another page, it shows the chapter being written; 回收站 takes its place.
  effect(() => {
    if (props.history())
      untracked(() => {
        props.setTrash(false);
        narrowOutline.set(false);
        view.set({ kind: "chapter" });
      });
  });
  effect(() => {
    if (props.trash())
      untracked(() => {
        props.setHistory(false);
        narrowOutline.set(false);
      });
  });
  const place = signal<Place | undefined>(undefined);
  const loaded = signal(false);
  // Where the caret last was in each chapter, for an editor built again (back from a lore page, home).
  const carets = new Map<string, number>();
  void readPlace(props.book.id).then((saved) => {
    if (saved !== undefined) carets.set(saved.chapter, saved.caret);
    place.set(saved);
    loaded.set(true);
  });

  const chapters = computed(() => plan()?.volumes.flatMap((v) => v.chapters) ?? []);
  // The chapter the writer left, or the first one (a new book's first chapter).
  const current = computed(() => {
    const all = chapters();
    return all.find((c) => c.id === place()?.chapter) ?? all[0];
  });
  // The length of the hit a jump selects in the text it opens; any other opening selects nothing.
  let selecting = 0;
  // A caret write still waiting would land after the place a switch writes and send the book back there.
  let caretTimer: number | undefined;
  const setPlace = (chapter: string, caret: number, length = 0) => {
    clearTimeout(caretTimer);
    selecting = length;
    carets.set(chapter, caret);
    narrowOutline.set(false);
    view.set({ kind: "chapter" });
    if (place()?.chapter === chapter) jumps.update((n) => n + 1);
    place.set({ chapter, caret });
    void writePlace(props.book.id, { chapter, caret });
  };
  const open = (chapter: string) => {
    props.setTrash(false);
    narrowOutline.set(false);
    view.set({ kind: "chapter" });
    selecting = 0;
    clearTimeout(caretTimer);
    const caret = carets.get(chapter) ?? 0;
    place.set({ chapter, caret });
    void writePlace(props.book.id, { chapter, caret });
  };
  const caretMoved = (caret: number) => {
    const chapter = current()?.id;
    if (chapter === undefined) return;
    carets.set(chapter, caret);
    clearTimeout(caretTimer);
    caretTimer = setTimeout(() => void writePlace(props.book.id, { chapter, caret }), 500);
  };

  // The text editor is a native view that takes key equivalents before the menu does: the menu's shortcuts for the
  // book are bound here as well, over it.
  // The words selected in the text: ⌘K starts with them, and 查看设定 shows the entry they name.
  const selectedText = signal("");
  const search = () => props.setPalette(selectedText().trim());
  const loreCard = signal(0);
  const showLore = () => {
    if (loreNamed(lore() ?? [], selectedText()) !== undefined) loreCard.update((n) => n + 1);
  };
  const toggleOutline = () => {
    if (chapterShown() === undefined) return;
    if (wide()) marginOpen.update((on) => !on);
    else narrowOutline.update((on) => !on);
  };
  keymap.bind("mod+k", search, { overFocused: true, when: "always" });
  keymap.bind("mod+i", showLore, { overFocused: true, when: "always" });
  // While a toast offers 撤销, ⌘Z takes that back first, even in the text; after, the text has its own undo again.
  effect(() => {
    const undo = pendingUndo();
    if (undo === undefined) return;
    const unbind = keymap.bind("mod+z", undo.take, { overFocused: true, when: "always" });
    cleanup(unbind);
  });
  for (const command of untracked(() => props.commands)) {
    if (command.shortcut !== undefined)
      keymap.bind(command.shortcut, () => command.run(), { overFocused: true, when: "always" });
  }

  const { toast: show, toaster: Toaster } = createToaster();
  // One toast at a time (a new one replaces it), with at most one action (撤销, 打开): its button is toast-action.
  const toast = (text: string, action?: { label: string; run: () => void }) =>
    toastPlain(show, text, action);
  const undoable = (text: string, undo: Undo) => toastUndo(show, text, undo);

  /** Goes to a search hit: the chapter (at the hit, in its text), the home page or the lore entry. */
  const jump = (hit: SearchHit, length: number) => {
    const p = plan();
    if (p === undefined) return;
    const place = placeOf(p, lore() ?? [], hit.doc);
    if (place.kind === "home") {
      props.setHistory(false);
      return view.set({ kind: "home" });
    }
    if (place.kind === "lore") return openLore(hit.doc);
    if (hit.part !== "text") return open(hit.doc);
    void call((c) => c.ReadDocuments({ docs: [hit.doc] })).then(([doc]) => {
      const caret = offsetOf(doc?.text ?? "", hit.line, hit.column);
      view.set({ kind: "chapter" });
      setPlace(hit.doc, caret, length);
    });
  };

  const newLore = () =>
    void call((c) => c.CreateLore({ name: "", category: "" })).then((id) => {
      fresh.set(id);
      openLore(id);
    });
  const loreMenu = (entry: LoreEntry) =>
    void Menu.popup([
      {
        label: "删除",
        onSelect: () =>
          void call((c) => c.DeleteLore({ id: entry.id })).then(() => {
            if (view().kind === "lore") view.set({ kind: "chapter" });
            undoable(`已删除「${clip(entry.name || "未命名")}」`, {
              what: "删除设定",
              run: () => restore(entry.id, false),
            });
          }),
      },
    ]);

  // Operations on the table of contents.
  const naming = signal<string | undefined>(undefined);
  const addOpen = signal(false);
  const newChapter = (volume: string) => void call((c) => c.CreateChapter({ volume })).then(open);
  const newVolume = () => void call((c) => c.CreateVolume({})).then((id) => naming.set(id));
  const named = (volume: string, title: string) => {
    if (naming() !== volume) return;
    naming.set(undefined);
    if (title.trim() !== "")
      void call((c) => c.ApplyChange({ doc: volume, part: "title", base: "", text: title.trim() }));
  };
  const restore = (id: string, reopen: boolean) =>
    void call((c) => c.RestoreDeleted({ id })).then(() => {
      if (reopen) open(id);
    });
  // A chapter back from 回收站 says where it is now, once the plan has it again: its number moved with the others.
  const restoredChapter = signal<Restored | undefined>(undefined);
  effect(() => {
    const restored = restoredChapter();
    const chapter = restored && chapters().find((c) => c.id === restored.id);
    if (restored === undefined || chapter === undefined) return;
    untracked(() => restoredChapter.set(undefined));
    const where = chapter.number === null ? "番外" : `第${chineseNumber(chapter.number)}章`;
    toast(chapter.title ? `已恢复「${chapter.title}」，现在是${where}` : `已恢复${where}`, {
      label: "打开",
      run: () => open(chapter.id),
    });
  });
  const announce = (restored: Restored) => {
    if (restored.kind === "chapter") restoredChapter.set(restored);
    else toast(`已恢复「${restored.name || "未命名"}」`);
  };
  /** Deletes at once, with 撤销. */
  const remove = (chapter: PlanChapter) => {
    const all = chapters();
    const at = all.findIndex((c) => c.id === chapter.id);
    const wasCurrent = current()?.id === chapter.id;
    void call((c) => c.DeleteChapter({ id: chapter.id })).then(() => {
      const neighbour = all[at + 1] ?? all[at - 1];
      if (wasCurrent && neighbour) open(neighbour.id);
      const name = chapterLabel({ number: chapter.number, title: clip(chapter.title) });
      undoable(`已删除「${name}」`, {
        what: "删除章节",
        run: () => restore(chapter.id, wasCurrent),
      });
    });
  };
  const toggleExtra = (chapter: PlanChapter) =>
    void call((c) => c.SetChapterExtra({ id: chapter.id, extra: !chapter.extra }));
  const removeVolume = (volume: PlanVolume) =>
    void call((c) => c.DeleteVolume({ id: volume.id })).then(() =>
      undoable(`已删除「${clip(volumeLabel(volume))}」`, {
        what: "删除卷",
        run: () => restore(volume.id, false),
      }),
    );
  const chapterMenu = (chapter: PlanChapter) =>
    void Menu.popup([
      { label: chapter.extra ? "设为正文" : "设为番外", onSelect: () => toggleExtra(chapter) },
      {
        label: "历史版本",
        shortcut: "alt+cmd+y",
        onSelect: () => {
          open(chapter.id);
          props.setHistory(true);
        },
      },
      { type: "separator" },
      { label: "删除章节", shortcut: "cmd+backspace", onSelect: () => remove(chapter) },
    ]);
  const volumeMenu = (volume: PlanVolume) =>
    void Menu.popup([
      { label: "新建章节", onSelect: () => newChapter(volume.id) },
      { type: "separator" },
      {
        label: "删除卷",
        disabled: volume.chapters.length > 0,
        onSelect: () => removeVolume(volume),
      },
    ]);

  // Global 新建章节 defaults to the latest volume (or the focused volume row in 目录); 删除卷 acts on focused or current volume.
  const focusedVolume = signal<string | undefined>(undefined);
  const latestVolume = computed(() => plan()?.volumes.at(-1));
  const targetVolume = computed(() => {
    const volumes = plan()?.volumes ?? [];
    const id = current()?.id;
    return (
      volumes.find((v) => v.id === focusedVolume()) ??
      volumes.find((v) => v.chapters.some((c) => c.id === id))
    );
  });
  const newChapterVolume = computed(() => {
    const volumes = plan()?.volumes ?? [];
    return volumes.find((v) => v.id === focusedVolume()) ?? volumes.at(-1);
  });
  const currentVolume = computed(() => {
    const id = current()?.id;
    return plan()?.volumes.find((v) => v.chapters.some((c) => c.id === id));
  });
  const currentIndex = computed(() => {
    const id = current()?.id;
    return id === undefined ? -1 : chapters().findIndex((c) => c.id === id);
  });
  const chapterShown = computed(() =>
    !props.trash() && view().kind === "chapter" ? current() : undefined,
  );
  const menuState = computed(() => {
    const chapter = chapterShown();
    const volume = targetVolume();
    const latest = latestVolume();
    const named = loreNamed(lore() ?? [], selectedText()) !== undefined;
    return `${chapter?.id ?? ""}|${chapter?.extra ?? ""}|${volume?.id ?? ""}|${volume?.chapters.length ?? ""}|${latest?.id ?? ""}|${named}|${outlineOpen()}`;
  });
  effect(() => {
    menuState();
    untracked(() => {
      const chapter = chapterShown();
      const volume = targetVolume();
      props.onMenu({
        notify: (notice) => toastUpdate(show, notice),
        extra: chapter?.extra,
        volumeEmpty: volume === undefined ? undefined : volume.chapters.length === 0,
        hasVolume: latestVolume() !== undefined,
        lore: loreNamed(lore() ?? [], selectedText()) !== undefined,
        outlineOpen: outlineOpen(),
        newChapter: () => {
          const v = newChapterVolume();
          if (v !== undefined) newChapter(v.id);
        },
        newVolume,
        deleteChapter: () => {
          const c = chapterShown();
          if (c !== undefined) remove(c);
        },
        toggleExtra: () => {
          const c = chapterShown();
          if (c !== undefined) toggleExtra(c);
        },
        deleteVolume: () => {
          const v = targetVolume();
          if (v !== undefined && v.chapters.length === 0) removeVolume(v);
        },
        toggleOutline,
        search,
        showLore,
      });
    });
  });
  cleanup(() => props.onMenu(undefined));

  // The title row: the sidebar's toggle and the book's name after the traffic lights, in the sidebar or, with it
  // collapsed, over the main area's top bar (whose pages keep clear of its width).
  const inset = signal(0);
  const home = () => view().kind === "home" && !props.trash();
  const titleRow = () => (
    <TitleBar class="items-center gap-1 pr-2">
      <IconButton
        testID="sidebar-toggle"
        icon={PanelLeft}
        accessibilityLabel={props.sidebar() ? "隐藏侧栏" : "显示侧栏"}
        tooltip={tooltipBubble(props.sidebar() ? "隐藏侧栏" : "显示侧栏", { shortcut: "mod+b" })}
        onPress={props.toggleSidebar}
      />
      {/* The book's name opens the book's home, current while that shows. */}
      <Press
        testID="book-title"
        tooltip={tooltipBubble("书籍概览")}
        accessibilityLabel={`${plan()?.title || props.book.title || "未命名"}，书籍概览`}
        selected={home()}
        focusVisibleStyle={feedback.focusRing()}
        onPress={() => {
          props.setTrash(false);
          props.setHistory(false);
          view.set({ kind: "home" });
        }}
        class={`min-w-0 shrink rounded-sm px-2 py-1 ${motionClass("colors")} ${home() ? "bg-sidebar-accent" : "hover:bg-sidebar-hover active:bg-sidebar-press"}`}
      >
        <Text class={`line-clamp-1 ${type.ui} font-semibold text-foreground`}>
          {plan()?.title || props.book.title || "未命名"}
        </Text>
      </Press>
    </TitleBar>
  );
  const toolsShown = () => props.find.opened() === 0 && !props.trash();

  // The sidebar's edge follows the pointer 1:1; a double click puts it back to 280.
  let from = 0;
  let lastRelease = { at: -Infinity, moved: true };
  const clampWidth = (width: number) => Math.min(360, Math.max(220, Math.round(width)));
  const resize = PanResponder.create({
    onStartShouldSetPanResponder: () => true,
    onPanResponderGrant: (e) => {
      from = props.sidebarWidth();
      if (!lastRelease.moved && e.timestamp - lastRelease.at < 400) {
        props.setSidebarWidth(280, true);
      }
    },
    onPanResponderMove: (_, g) => props.setSidebarWidth(clampWidth(from + g.dx), false),
    onPanResponderRelease: (e, g) => {
      lastRelease = { at: e.timestamp, moved: Math.abs(g.dx) > 2 };
      if (lastRelease.moved) props.setSidebarWidth(clampWidth(from + g.dx), true);
    },
  });

  return (
    <View testID="book-window" class="flex-1 flex-row">
      <If when={props.sidebar()}>
        <View
          testID="sidebar"
          style={{ width: props.sidebarWidth() }}
          class={`shrink-0 border-r border-border ${sidebarGround()}`}
        >
          {titleRow()}
          {/* The search results take the sidebar's place: neither tab is current while they show. */}
          <If when={tab() !== "search"}>
            <View class="mx-2 mb-3 flex-row items-center gap-1.5">
              <Tabs
                class="flex-1"
                value={tab() === "lore" ? "lore" : "toc"}
                onValueChange={(value) => tab.set(value === "lore" ? "lore" : "toc")}
              >
                <TabsList fill>
                  <TabsTrigger value="toc" testID="tab-toc">
                    目录
                  </TabsTrigger>
                  <TabsTrigger value="lore" testID="tab-lore">
                    设定
                  </TabsTrigger>
                </TabsList>
              </Tabs>
              <If
                when={tab() === "lore"}
                else={
                  <Popover open={addOpen()} onOpenChange={addOpen.set}>
                    <PopoverTrigger
                      testID="sidebar-add"
                      variant="ghost"
                      size="sm"
                      icon={Plus}
                      accessibilityLabel="新建章节或卷"
                      tooltip={tooltipBubble("新建章节或卷")}
                    />
                    <PopoverContent
                      side="bottom"
                      align="end"
                      sideOffset={4}
                      width={220}
                      style={{ padding: 4 }}
                    >
                      <ListItem
                        testID="new-chapter"
                        icon={FilePlus}
                        label="新建章节"
                        detail={
                          (plan()?.volumes.length ?? 0) > 1 && latestVolume()
                            ? `${volumeLabel(latestVolume()!)}末尾`
                            : undefined
                        }
                        onPress={() => {
                          addOpen.set(false);
                          const v = latestVolume();
                          if (v !== undefined) newChapter(v.id);
                        }}
                      />
                      <ListItem
                        testID="new-volume"
                        icon={FolderPlus}
                        label="新建卷"
                        onPress={() => {
                          addOpen.set(false);
                          newVolume();
                        }}
                      />
                    </PopoverContent>
                  </Popover>
                }
              >
                <IconButton
                  testID="new-lore"
                  size="sm"
                  icon={Plus}
                  accessibilityLabel="新建设定"
                  tooltip={tooltipBubble("新建设定")}
                  onPress={newLore}
                />
              </If>
            </View>
          </If>
          <If when={tab() === "toc" ? plan() : undefined}>
            {(p) => (
              <Toc
                plan={p()}
                current={current()?.id}
                onOpen={open}
                onNewChapter={newChapter}
                onChapterMenu={chapterMenu}
                onVolumeMenu={volumeMenu}
                onFocusVolume={focusedVolume.set}
                naming={naming()}
                focusCurrent={fromSearch()}
                onNamed={named}
              />
            )}
          </If>
          <If when={tab() === "search" ? plan() : undefined}>
            {(p) => (
              <Each of={resultList()} key={(r) => r}>
                {(r) => (
                  <SearchResults
                    plan={p()}
                    query={r().query}
                    hits={r().hits}
                    onJump={jump}
                    onBack={() => {
                      fromSearch.set(true);
                      tab.set("toc");
                    }}
                  />
                )}
              </Each>
            )}
          </If>
          <If when={tab() === "lore"}>
            <LoreTab
              entries={lore() ?? []}
              current={view().kind === "lore" ? (view() as { id: string }).id : undefined}
              onOpen={openLore}
              onMenu={loreMenu}
            />
          </If>
          <View
            testID="sidebar-edge"
            {...resize.panHandlers}
            style={{ cursor: "col-resize" }}
            class="absolute bottom-0 right-0 top-0 w-1.5"
          />
        </View>
      </If>
      <TitleInset.Provider value={() => (props.sidebar() ? 0 : inset())}>
        <View class="flex-1 bg-background" onLayout={(e) => mainWidth.set(e.bounds.size.width)}>
          <If when={props.trash() ? plan() : undefined}>
            {(p) => (
              <TrashPage
                plan={p}
                lore={lore}
                onExit={() => props.setTrash(false)}
                onRestored={announce}
              />
            )}
          </If>
          <If when={!props.trash() && view().kind === "home" ? plan() : undefined}>
            {(p) => <HomePage plan={p()} />}
          </If>
          <If when={props.trash() ? undefined : loreShown()}>
            {(entry) => (
              <Each of={[entry().id]} key={(id) => id}>
                {() => <LorePage entry={entry()} focusName={fresh() === entry().id} />}
              </Each>
            )}
          </If>
          <If
            when={loaded() && !props.trash() && view().kind === "chapter" ? current() : undefined}
          >
            {(chapter) => (
              <Each of={[`${chapter().id}:${jumps()}`]} key={(id) => id}>
                {() => (
                  <ChapterEditor
                    chapter={chapter()}
                    volume={currentVolume()}
                    multiVolume={(plan()?.volumes.length ?? 0) > 1}
                    prevChapter={currentIndex() > 0 ? chapters()[currentIndex() - 1] : undefined}
                    nextChapter={currentIndex() >= 0 ? chapters()[currentIndex() + 1] : undefined}
                    caret={carets.get(chapter().id)}
                    select={selecting}
                    onCaret={caretMoved}
                    find={props.find}
                    lore={lore() ?? []}
                    onSearch={(text) => props.setPalette(text)}
                    onSelected={selectedText.set}
                    loreCard={loreCard}
                    covered={props.palette() !== undefined}
                    mainWidth={mainWidth()}
                    wide={wide()}
                    outlineOpen={outlineOpen()}
                    onCloseOutline={() => narrowOutline.set(false)}
                    onOpenLore={(id) => {
                      tab.set("lore");
                      openLore(id);
                    }}
                  />
                )}
              </Each>
            )}
          </If>
          {/* Document-only actions at the top bar's end (never shelf or disabled icons); fade out for find and 回收站. */}
          <View
            style={{ pointerEvents: toolsShown() ? "box-none" : "none" }}
            class={`absolute right-4 top-0 h-(--h-bar) flex-row items-center gap-1 ${motionClass("opacity")} ${toolsShown() ? "opacity-100" : "opacity-0"}`}
          >
            <If when={chapterShown() !== undefined}>
              <Toggle
                testID="outline-toggle"
                pressed={outlineOpen()}
                icon={TextAlignStart}
                accessibilityLabel="章纲"
                tooltip={tooltipBubble(outlineOpen() ? "隐藏章纲" : "显示章纲", {
                  shortcut: "mod+\\",
                })}
                onPressedChange={toggleOutline}
              />
            </If>
            <IconButton
              testID="top-search"
              icon={Search}
              accessibilityLabel="搜索全书"
              tooltip={tooltipBubble("搜索全书", { shortcut: "mod+k" })}
              onPress={search}
            />
            <If when={chapterShown() !== undefined}>
              <IconButton
                testID="top-history"
                icon={History}
                accessibilityLabel="历史版本"
                tooltip={tooltipBubble("历史版本", { shortcut: "alt+mod+y" })}
                onPress={() => props.setHistory(true)}
              />
            </If>
          </View>
        </View>
      </TitleInset.Provider>
      <If when={!props.sidebar()}>
        <View
          class="absolute left-0 top-0 max-w-[320px]"
          onLayout={(e) => inset.set(e.bounds.size.width)}
        >
          {titleRow()}
        </View>
      </If>
      <If
        when={
          props.history() && !props.trash() && view().kind === "chapter" ? current() : undefined
        }
      >
        {(chapter) => (
          <Each of={[chapter().id]} key={(id) => id}>
            {() => (
              <HistoryDialog
                chapter={chapter()}
                volume={currentVolume()}
                multiVolume={(plan()?.volumes.length ?? 0) > 1}
                onExit={() => props.setHistory(false)}
                toast={undoable}
                find={props.find}
              />
            )}
          </Each>
        )}
      </If>
      <Presence
        when={props.palette() !== undefined ? plan() : undefined}
        enter={{ scale: 0.98 }}
        exit={themeMotion.fast}
      >
        {(p, fade) => (
          <SearchPalette
            motion={fade}
            plan={p()}
            lore={lore() ?? []}
            query={props.palette() ?? ""}
            commands={props.commands}
            onClose={() => props.setPalette(undefined)}
            onJump={jump}
            onListAll={(query, hits) => {
              results.set({ query, hits });
              tab.set("search");
            }}
          />
        )}
      </Presence>
      <Toaster />
    </View>
  );
}
