import type { OpenedBook } from "@bound/contracts";
import {
  cleanup,
  computed,
  effect,
  mount,
  openUrl,
  signal,
  Storage,
  Text,
  token,
  untracked,
  View,
} from "nsh";
import { Application, focusedWindow, Menu, Window } from "nsh/desktop";
import {
  ChevronDown,
  ChevronUp,
  Download,
  FilePlus,
  FolderOpen,
  FolderPlus,
  History,
  Library,
  PanelLeft,
  Search,
  Settings as SettingsIcon,
  TextAlignStart,
  Trash2,
} from "@/components/icons";
import { call, connect } from "./src/client.ts";
import { createFind } from "./src/book/find.ts";
import { finishSaves } from "./src/book/textSync.ts";
import { startServer, type RunningServer } from "./src/server.ts";
import { BookWindow, type BookMenu } from "./src/book/BookWindow.tsx";
import { Shelf, type ShelfMenu } from "./src/shelf/Shelf.tsx";
import { pendingUndo, settleUndos } from "./src/undo.ts";
import { animateLayout } from "./src/look.ts";
import { Overview } from "./src/Overview.tsx";
import { createUpdates, nativeUpdater, type UpdateNotice } from "./src/updates.ts";
import { loadPrefs, prefs } from "./src/prefs.ts";
import { Settings, type SettingsPage } from "./src/settings/Settings.tsx";
import { About } from "./src/settings/About.tsx";

// The component overview is for whoever works on the app: only the dev run (bun, not the bundled server) offers it.
const DEV = process.env.BOUND_SERVER_ENTRY !== undefined;
const ISSUES = "https://github.com/JinJieBeWater/bound/issues";
// The book to open again after 现在重启 installed an update.
const REOPEN = "reopen";
// The book open when bound last quit, for 启动时打开 › 上次关闭时的书; closing its window forgets it.
const LAST = "last";

/** The app: the shelf window, and the window of the one open book. */
function App() {
  // Both windows' title bars are the theme's bar height, the traffic lights centred in it.
  const BAR = token("h-bar");
  const ready = signal(false);
  const failure = signal("");
  // A quick start shows nothing; only a slow one says it is starting.
  const slow = signal(false);
  setTimeout(() => slow.set(true), 500);
  const book = signal<OpenedBook | null>(null);
  const shelfOpen = signal(true);
  const creating = signal(false);
  const choosing = signal(false);
  // Open or collapsed is remembered for the book window; a collapse because the window got narrow is not.
  const sidebar = signal(true);
  void Storage.getItem("sidebar").then((saved) => saved === "closed" && sidebar.set(false));
  const toggleSidebar = () => {
    animateLayout();
    sidebar.update((on) => !on);
    void Storage.setItem("sidebar", sidebar() ? "open" : "closed");
  };
  const sidebarWidth = signal(280);
  void Storage.getItem("sidebar-width").then(
    (saved) =>
      saved !== null && sidebarWidth.set(Math.min(360, Math.max(220, Number(saved) || 280))),
  );
  const setSidebarWidth = (width: number, done: boolean) => {
    sidebarWidth.set(width);
    if (done) void Storage.setItem("sidebar-width", String(width));
  };
  const settingsPage = signal<SettingsPage>("general");
  const settingsOpen = signal(false);
  const aboutOpen = signal(false);
  const dataDir = signal<string | undefined>(undefined);
  // One settings window: asked for again, it comes to the front on the page asked for.
  const showSettings = (page?: SettingsPage) => {
    if (page !== undefined) settingsPage.set(page);
    if (settingsOpen()) Window.get("settings")?.focus();
    else settingsOpen.set(true);
  };
  const showAbout = () => {
    if (aboutOpen()) Window.get("about")?.focus();
    else aboutOpen.set(true);
  };
  const palette = signal<string | undefined>(undefined);
  const history = signal(false);
  const trash = signal(false);
  const overview = signal(false);
  // What the menu bar's items act on: the book window's current chapter and selection, the shelf's focused cover.
  const bookMenu = signal<BookMenu | undefined>(undefined);
  const shelfMenu = signal<ShelfMenu | undefined>(undefined);
  const shelfKey = signal(false);
  const fullScreen = signal(false);
  const find = createFind();
  // A computed, so the menu is built again only when the word comes or goes, not on each key typed in the find bar.
  const noWord = computed(() => find.query() === "");
  let server: RunningServer | undefined;

  // The window in front shows an update notice: the shelf while it has the keyboard or no book is open.
  // A shelf closed as a book opened is told no focus change, so its `shelfKey` stays on: the book window shows it then.
  const notify = (notice: UpdateNotice) =>
    untracked(() => {
      const shown = (shelfKey() ? shelfMenu() : undefined) ?? bookMenu() ?? shelfMenu();
      if (shown) shown.notify(notice);
      else console.log(notice.text);
    });
  const updates = createUpdates(nativeUpdater, {
    notify,
    // As a quit does: what is typed is saved, and the book open now is closed (its backup made, its file let go) to open again.
    prepare: async () => {
      await Promise.all([finishSaves(), settleUndos()]);
      const open = book();
      if (!open) return;
      await Storage.setItem(REOPEN, open.path);
      await call((c) => c.CloseBook());
    },
    recover: () => {
      void Storage.removeItem(REOPEN);
      const open = book();
      if (open) void openBook(open.path).catch((e: unknown) => console.error("没能重新打开书", e));
    },
    // Until the preferences load, the defaults: check, and install on quit.
    auto: () => prefs()?.autoUpdate ?? true,
    installOnQuit: () => prefs()?.installOnQuit ?? true,
  });
  // 退出时自动安装 turned on sets an update already downloaded to install.
  effect(() => {
    if (prefs()?.installOnQuit) untracked(() => void updates.armInstall());
  });
  // 检查更新…, or once an update is downloaded, the restart into it: in the menu and in ⌘K.
  const updateItem = () => {
    const update = updates.state();
    return update.kind === "ready"
      ? { label: `重启并更新至 ${update.version}`, run: () => void updates.restart() }
      : { label: "检查更新…", run: () => void updates.check(true) };
  };

  startServer((line) => console.log(`[server] ${line}`))
    .then((running) => {
      server = running;
      connect(running);
      void call((c) => c.ServerInfo()).then((info) => dataDir.set(info.dataDir));
      return loadPrefs()
        .catch((e: unknown) => console.error("没能读出设置", e))
        .then(() => {
          ready.set(true);
          updates.start();
          return launchBook();
        });
    })
    .catch((error: unknown) => {
      console.error("服务启动失败", error);
      failure.set("Bound 启动失败，请重新打开。");
    });
  // Windows closing as the app quits are not the writer closing the book: it opens again next launch.
  let quitting = false;
  Application.on("quitRequest", () => {
    quitting = true;
    void Promise.all([finishSaves(), settleUndos()]).finally(() => Application.quit());
  });
  Application.on("quit", () => server?.stop());
  cleanup(() => server?.stop());

  // A restart into an update opens again the book that was open; otherwise 启动时打开 says whether the book open at
  // the last quit opens. Its place brings back the chapter and caret.
  const launchBook = async () => {
    const reopen = await Storage.getItem(REOPEN);
    if (reopen !== null) void Storage.removeItem(REOPEN);
    const last = prefs()?.launch === "shelf" ? null : await Storage.getItem(LAST);
    const path = reopen ?? last;
    if (path !== null)
      await openBook(path).catch((e: unknown) => console.error("没能重新打开书", e));
  };

  // The server holds one book: what is typed in the open one is saved before another opens.
  const openBook = (path: string) =>
    finishSaves()
      .then(() => call((c) => c.OpenBook({ path })))
      .then((opened) => {
        book.set(opened);
        shelfOpen.set(false);
        void Storage.setItem(LAST, opened.path);
      });
  const close = () => {
    const saved = finishSaves();
    book.set(null);
    return saved.then(() => call((c) => c.CloseBook()));
  };
  const closeBook = () => {
    void close();
    if (!quitting) void Storage.removeItem(LAST);
    showShelf();
  };
  const release = (path: string) => (book()?.path === path ? close() : Promise.resolve());
  const showShelf = () => shelfOpen.set(true);
  const newBook = () => {
    showShelf();
    creating.set(true);
  };
  const openFromDisk = () => {
    showShelf();
    choosing.set(true);
  };

  const setHistory = history.set;
  const toggleHistory = () => setHistory(!history());
  effect(() => {
    const b = bookMenu();
    const shelf = shelfKey() ? shelfMenu() : undefined;
    const undo = pendingUndo();
    const update = updateItem();
    Menu.setApplicationMenu([
      {
        label: "Bound",
        submenu: [
          { label: "关于 Bound", onSelect: showAbout },
          { label: update.label, onSelect: update.run },
          { type: "separator" },
          { label: "设置…", shortcut: "cmd+,", onSelect: () => showSettings() },
          { type: "separator" },
          { role: "hide", label: "隐藏 Bound" },
          { role: "hideOthers", label: "隐藏其他" },
          { role: "showAll", label: "全部显示" },
          { type: "separator" },
          { role: "quit", label: "退出 Bound" },
        ],
      },
      {
        label: "文件",
        submenu: [
          { label: "新建书籍…", shortcut: "cmd+n", onSelect: newBook },
          { label: "打开…", shortcut: "cmd+o", onSelect: openFromDisk },
          { label: "书架…", shortcut: "shift+cmd+o", onSelect: showShelf },
          { label: "回收站", disabled: b === undefined, onSelect: () => trash.set(true) },
          shelf && { type: "separator" },
          shelf && {
            label: "在 Finder 中显示",
            disabled: shelf.cover === undefined || shelf.cover.missing,
            onSelect: shelf.reveal,
          },
          shelf && {
            label: shelf.cover?.missing ? "从书架移除" : "移到废纸篓",
            shortcut: "cmd+backspace",
            when: "auto",
            disabled: shelf.cover === undefined,
            onSelect: shelf.trash,
          },
          { type: "separator" },
          { role: "close", label: "关闭窗口" },
        ],
      },
      {
        label: "编辑",
        submenu: [
          undo
            ? { label: `撤销${undo.what}`, shortcut: "cmd+z", onSelect: undo.take }
            : { role: "undo", label: "撤销" },
          { role: "redo", label: "重做" },
          { type: "separator" },
          { role: "cut", label: "剪切" },
          { role: "copy", label: "拷贝" },
          { role: "paste", label: "粘贴" },
          { role: "selectAll", label: "全选" },
          { type: "separator" },
          { label: "查找", shortcut: "cmd+f", disabled: b === undefined, onSelect: find.open },
          {
            label: "查找下一个",
            shortcut: "cmd+g",
            disabled: b === undefined || noWord(),
            onSelect: () => find.step(1),
          },
          {
            label: "查找上一个",
            shortcut: "shift+cmd+g",
            disabled: b === undefined || noWord(),
            onSelect: () => find.step(-1),
          },
        ],
      },
      {
        label: "章节",
        submenu: [
          { label: "新建章节", disabled: !b?.hasVolume, onSelect: () => b?.newChapter() },
          { label: "新建卷", disabled: b === undefined, onSelect: () => b?.newVolume() },
          { type: "separator" },
          // ⌘⌫ is the shelf's 移到废纸篓 while the shelf has the keyboard.
          {
            label: "删除章节",
            shortcut: shelf ? undefined : "cmd+backspace",
            when: "auto",
            disabled: b?.extra === undefined,
            onSelect: () => b?.deleteChapter(),
          },
          {
            label: b?.extra ? "设为正文" : "设为番外",
            disabled: b?.extra === undefined,
            onSelect: () => b?.toggleExtra(),
          },
          { type: "separator" },
          {
            label: "历史版本",
            shortcut: "alt+cmd+y",
            disabled: b?.extra === undefined,
            onSelect: () => setHistory(true),
          },
          { type: "separator" },
          { label: "删除卷", disabled: b?.volumeEmpty !== true, onSelect: () => b?.deleteVolume() },
        ],
      },
      {
        label: "显示",
        submenu: [
          {
            label: "搜索全书…",
            shortcut: "cmd+k",
            disabled: b === undefined,
            onSelect: () => b?.search(),
          },
          {
            label: "查看设定",
            shortcut: "cmd+i",
            disabled: !b?.lore,
            onSelect: () => b?.showLore(),
          },
          { type: "separator" },
          {
            label: sidebar() ? "隐藏侧栏" : "显示侧栏",
            shortcut: "cmd+b",
            disabled: b === undefined,
            onSelect: toggleSidebar,
          },
          {
            label: b?.outlineOpen ? "隐藏章纲" : "显示章纲",
            shortcut: "cmd+\\",
            checked: b?.outlineOpen,
            disabled: b?.extra === undefined,
            onSelect: () => b?.toggleOutline(),
          },
          {
            label: "历史版本",
            shortcut: "alt+cmd+y",
            checked: history(),
            disabled: b === undefined,
            onSelect: toggleHistory,
          },
          { type: "separator" },
          { role: "toggleFullScreen", label: fullScreen() ? "退出全屏幕" : "进入全屏幕" },
        ],
      },
      {
        label: "窗口",
        submenu: [
          { role: "minimize", label: "最小化" },
          { role: "zoom", label: "缩放" },
          { type: "separator" },
          { label: "关闭", onSelect: () => focusedWindow()?.close() },
        ],
      },
      {
        label: "帮助",
        submenu: [
          { label: "键盘快捷键", onSelect: () => showSettings("keys") },
          { label: "反馈问题", onSelect: () => void openUrl(ISSUES) },
          DEV && { type: "separator" },
          DEV && { label: "组件总览", onSelect: () => overview.set(true) },
        ],
      },
    ]);
  });

  return (
    <>
      <Window
        id="shelf"
        title="书架"
        open={shelfOpen()}
        onOpenChange={(e) => shelfOpen.set(e.open)}
        defaultSize={{ width: 1280, height: 800 }}
        minSize={{ width: 760, height: 520 }}
        titleBar={{ style: "hidden", height: BAR }}
        restoreBounds
        onFocusChange={(e) => shelfKey.set(e.focused)}
      >
        <If when={ready()} else={<Status text={failure() || (slow() ? "正在启动…" : "")} />}>
          <Shelf
            onOpen={openBook}
            onRelease={release}
            creating={creating}
            setCreating={creating.set}
            choosing={choosing}
            setChoosing={choosing.set}
            onMenu={shelfMenu.set}
          />
        </If>
      </Window>
      <If when={settingsOpen()}>
        <Window
          id="settings"
          title="设置"
          onOpenChange={(e) => settingsOpen.set(e.open)}
          defaultSize={{ width: 740, height: 560 }}
          minSize={{ width: 660, height: 480 }}
          maximizable={false}
          backdrop={prefs()?.translucentSidebar === false ? "none" : "sidebar"}
          titleBar={{ style: "hidden", height: BAR }}
        >
          <Settings page={settingsPage} setPage={settingsPage.set} updates={updates} />
        </Window>
      </If>
      <If when={aboutOpen()}>
        <Window
          id="about"
          title="关于 Bound"
          onOpenChange={(e) => aboutOpen.set(e.open)}
          defaultSize={{ width: 360, height: 320 }}
          resizable={false}
          maximizable={false}
          minimizable={false}
          closeOnEscape
          titleBar={{ style: "hidden", height: BAR }}
        >
          <About updates={updates} dataDir={dataDir} />
        </Window>
      </If>
      <If when={DEV && overview()}>
        <Window
          id="overview"
          title="组件总览"
          defaultSize={{ width: 1100, height: 820 }}
          titleBar={{ style: "hidden", height: BAR }}
          onOpenChange={(e) => overview.set(e.open)}
        >
          <Overview />
        </Window>
      </If>
      <If when={book()}>
        {(open) => (
          <Window
            id="book"
            title={open().title || "未命名"}
            defaultSize={{ width: 1280, height: 820 }}
            minSize={{ width: 760, height: 520 }}
            backdrop={prefs()?.translucentSidebar === false ? "none" : "sidebar"}
            titleBar={{ style: "hidden", height: BAR }}
            restoreBounds
            onOpenChange={(e) => {
              if (!e.open) closeBook();
            }}
            onModeChange={(e) => fullScreen.set(e.mode === "fullScreen")}
          >
            <Each of={[open().id]} key={(id) => id}>
              {() => (
                <BookWindow
                  book={open()}
                  sidebar={sidebar}
                  toggleSidebar={toggleSidebar}
                  sidebarWidth={sidebarWidth}
                  setSidebarWidth={setSidebarWidth}
                  collapse={() => {
                    animateLayout();
                    sidebar.set(false);
                  }}
                  palette={palette}
                  setPalette={palette.set}
                  history={history}
                  setHistory={setHistory}
                  trash={trash}
                  setTrash={trash.set}
                  find={find}
                  onMenu={bookMenu.set}
                  commands={[
                    {
                      id: "shelf",
                      label: "书架…",
                      shortcut: "shift+mod+o",
                      icon: Library,
                      run: showShelf,
                    },
                    {
                      id: "new-book",
                      label: "新建书籍…",
                      shortcut: "mod+n",
                      icon: FilePlus,
                      run: newBook,
                    },
                    {
                      id: "open",
                      label: "打开…",
                      shortcut: "mod+o",
                      icon: FolderOpen,
                      run: openFromDisk,
                    },
                    {
                      id: "new-volume",
                      label: "新建卷",
                      icon: FolderPlus,
                      run: () => bookMenu()?.newVolume(),
                    },
                    {
                      id: "sidebar",
                      label: sidebar() ? "隐藏侧栏" : "显示侧栏",
                      shortcut: "mod+b",
                      icon: PanelLeft,
                      run: toggleSidebar,
                    },
                    {
                      id: "outline",
                      label: bookMenu()?.outlineOpen ? "隐藏章纲" : "显示章纲",
                      shortcut: "mod+\\",
                      icon: TextAlignStart,
                      run: () => bookMenu()?.toggleOutline(),
                    },
                    {
                      id: "history",
                      label: "历史版本",
                      shortcut: "alt+mod+y",
                      icon: History,
                      run: () => setHistory(true),
                    },
                    { id: "trash", label: "回收站", icon: Trash2, run: () => trash.set(true) },
                    { id: "find", label: "查找", shortcut: "mod+f", icon: Search, run: find.open },
                    {
                      id: "find-next",
                      label: "查找下一个",
                      shortcut: "mod+g",
                      icon: ChevronDown,
                      run: () => find.step(1),
                    },
                    {
                      id: "find-prev",
                      label: "查找上一个",
                      shortcut: "shift+mod+g",
                      icon: ChevronUp,
                      run: () => find.step(-1),
                    },
                    {
                      id: "settings",
                      label: "设置…",
                      shortcut: "mod+,",
                      icon: SettingsIcon,
                      run: () => showSettings(),
                    },
                    { id: "update", icon: Download, ...updateItem() },
                  ]}
                />
              )}
            </Each>
          </Window>
        )}
      </If>
    </>
  );
}

function Status(props: { text: string }) {
  return (
    <View class="flex-1 items-center justify-center bg-background">
      <Text testID="status" class="text-ui text-muted-foreground">
        {props.text}
      </Text>
    </View>
  );
}

mount(App);
