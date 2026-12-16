import type { OpenedBook } from "@bunsho/contracts";
import { effect, mount, signal, Text, token, View } from "nsh";
import { Application, Menu, Window } from "nsh/desktop";
import { FilePlus, History, Library, Trash2 } from "@/components/icons";
import { FolderOpen, PanelLeft } from "@/lib/ui/icons";
import { call, connect } from "./src/client.ts";
import { finishSaves } from "./src/book/textSync.ts";
import { startServer, type RunningServer } from "./src/server.ts";
import { BookWindow } from "./src/book/BookWindow.tsx";
import { Shelf } from "./src/shelf/Shelf.tsx";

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
  const sidebar = signal(true);
  const palette = signal<string | undefined>(undefined);
  const history = signal(false);
  const trash = signal(false);
  let server: RunningServer | undefined;

  startServer((line) => console.log(`[server] ${line}`))
    .then((running) => {
      server = running;
      connect(running);
      ready.set(true);
    })
    .catch((error: unknown) => {
      console.error("服务启动失败", error);
      failure.set("bunsho 没能启动，请重新打开。");
    });
  Application.on("quitRequest", () => void finishSaves().finally(() => Application.quit()));
  Application.on("quit", () => server?.stop());

  // The server holds one book: what is typed in the open one is saved before another opens.
  const openBook = (path: string) =>
    finishSaves()
      .then(() => call((c) => c.OpenBook({ path })))
      .then((opened) => {
        book.set(opened);
        shelfOpen.set(false);
      });
  const close = () => {
    const saved = finishSaves();
    book.set(null);
    return saved.then(() => call((c) => c.CloseBook()));
  };
  const closeBook = () => {
    void close();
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

  effect(() =>
    Menu.setApplicationMenu([
      {
        label: "bunsho",
        submenu: [{ role: "about" }, { type: "separator" }, { role: "hide" }, { role: "hideOthers" }, { role: "showAll" }, { type: "separator" }, { role: "quit" }],
      },
      {
        label: "文件",
        submenu: [
          {
            label: "新建书",
            shortcut: "cmd+n",
            onSelect: newBook,
          },
          { label: "打开…", shortcut: "cmd+o", onSelect: openFromDisk },
          { label: "书架", shortcut: "shift+cmd+o", onSelect: showShelf },
          { label: "回收站…", disabled: book() === null, onSelect: () => trash.set(true) },
          { type: "separator" },
          { role: "close" },
        ],
      },
      {
        label: "编辑",
        submenu: [{ role: "undo" }, { role: "redo" }, { type: "separator" }, { role: "cut" }, { role: "copy" }, { role: "paste" }, { role: "selectAll" }],
      },
      {
        label: "显示",
        submenu: [
          { label: "搜索全书", shortcut: "cmd+k", disabled: book() === null, onSelect: () => palette.set("") },
          { label: sidebar() ? "隐藏侧栏" : "显示侧栏", shortcut: "cmd+b", disabled: book() === null, onSelect: () => sidebar.update((on) => !on) },
          { label: "历史", shortcut: "alt+cmd+y", disabled: book() === null, onSelect: () => history.update((on) => !on) },
        ],
      },
      { label: "窗口", submenu: [{ role: "minimize" }] },
    ]),
  );

  return (
    <>
      <Window
        id="shelf"
        title="书架"
        open={shelfOpen()}
        onOpenChange={(e) => shelfOpen.set(e.open)}
        defaultSize={{ width: 1280, height: 800 }}
        titleBar={{ style: "hidden", height: BAR }}
        restoreBounds
      >
        <If when={ready()} else={<Status text={failure() || (slow() ? "正在启动…" : "")} />}>
          <Shelf onOpen={openBook} onRelease={release} creating={creating} setCreating={creating.set} choosing={choosing} setChoosing={choosing.set} />
        </If>
      </Window>
      <If when={book()}>
        {(open) => (
          <Window
            id="book"
            title={open().title || "未命名"}
            defaultSize={{ width: 1280, height: 820 }}
            titleBar={{ style: "hidden", height: BAR }}
            restoreBounds
            onOpenChange={(e) => {
              if (!e.open) closeBook();
            }}
          >
            <Each of={[open().id]} key={(id) => id}>
              {() => (
            <BookWindow
              book={open()}
              sidebar={sidebar}
              palette={palette}
              setPalette={palette.set}
              history={history}
              setHistory={history.set}
              trash={trash}
              setTrash={trash.set}
              commands={[
                { id: "shelf", label: "书架", shortcut: "shift+mod+o", icon: Library, run: showShelf },
                { id: "new-book", label: "新建书", shortcut: "mod+n", icon: FilePlus, run: newBook },
                { id: "open", label: "打开书…", shortcut: "mod+o", icon: FolderOpen, run: openFromDisk },
                { id: "sidebar", label: sidebar() ? "隐藏侧栏" : "显示侧栏", shortcut: "mod+b", icon: PanelLeft, run: () => sidebar.update((on) => !on) },
                { id: "history", label: "历史版本", shortcut: "alt+mod+y", icon: History, run: () => history.set(true) },
                { id: "trash", label: "回收站", icon: Trash2, run: () => trash.set(true) },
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
    <View class="flex-1 items-center justify-center bg-page">
      <Text testID="status" class="text-ui text-fg2">
        {props.text}
      </Text>
    </View>
  );
}

mount(App);
