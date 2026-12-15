import type { RecentBook } from "@bunsho/contracts";
import { effect, resource, Scroll, signal, Text, untracked, View } from "nsh";
import { Button as Press } from "nsh/base";
import { Menu } from "nsh/desktop";
import { call } from "../client.ts";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { createToaster } from "@/components/ui/toast";
import { FolderOpen } from "@/lib/ui/icons";

export interface ShelfProps {
  /** Open the book at `path` in the book window. */
  onOpen: (path: string) => Promise<void>;
  /** The book at `path` went to the Trash; the server closed it if it was open. */
  onTrashed: (path: string) => void;
  /** Set by the app's ⌘N: show the new-book dialog. */
  creating: () => boolean;
  setCreating: (open: boolean) => void;
}

/** A cover: grey, the title set top to bottom, as shadcn's Avatar fallback is a muted square with text. */
function Cover(props: { book: RecentBook; onOpen: () => void; onTrash: () => void; onChanged: () => void }) {
  const menu = () =>
    Menu.popup([
      { label: "在 Finder 中显示", onSelect: () => void call((c) => c.RevealBook({ path: props.book.path })) },
      { type: "separator" },
      props.book.missing
        ? { label: "从书架移除", onSelect: () => void call((c) => c.ForgetBook({ path: props.book.path })).then(props.onChanged) }
        : { label: "移到废纸篓", onSelect: props.onTrash },
    ]);
  return (
    <View class="w-[160px]">
      <Press
        testID={`cover-${props.book.title}`}
        disabled={props.book.missing}
        onPress={props.onOpen}
        onContextMenu={menu}
        class="aspect-[3/4] items-end rounded-l-[3px] rounded-r-lg border border-border bg-muted p-3.5 shadow-md hover:-translate-y-[3px] hover:shadow-lg disabled:opacity-60"
      >
        <View class="absolute inset-y-0 left-0 w-1 rounded-l-[3px] bg-black/5" />
        <View class="items-center">
          {[...props.book.title].map((ch) => (
            <Text class="text-2xl font-semibold leading-tight text-foreground">{ch}</Text>
          ))}
        </View>
      </Press>
      <Text class="mt-3 line-clamp-1 text-sm font-medium text-foreground">
        {props.book.title}
      </Text>
      <Text class="mt-0.5 text-xs text-muted-foreground">{props.book.missing ? "找不到" : " "}</Text>
    </View>
  );
}

/** A path as Finder people read it: the home folder as ~. */
const shortPath = (file: string) => file.replace(/^\/Users\/[^/]+/, "~");

/** The new-book dialog: a title, where its file goes (the system's save dialog to change it), and opening one. */
function NewBook(props: { open: boolean; onClose: () => void; onOpen: (path: string) => void }) {
  const title = signal("");
  // The suggested file follows the title until the writer picks a place.
  const chosen = signal<string | undefined>(undefined);
  const suggested = signal("");
  const error = signal("");
  effect(() => {
    if (!props.open) return;
    untracked(() => {
      title.set("");
      chosen.set(undefined);
      error.set("");
      suggest("");
    });
  });
  const suggest = (value: string) =>
    void call((c) => c.SuggestBookPath({ title: value })).then((file) => title() === value && suggested.set(file));
  const titleChanged = (value: string) => {
    title.set(value);
    suggest(value);
  };
  const create = () => {
    const name = title().trim() || "未命名";
    const place = chosen();
    // Asked again at the moment of creating, so a suggestion still on its way cannot be the one used.
    void (place === undefined ? call((c) => c.SuggestBookPath({ title: title() })) : Promise.resolve(place))
      .then((file) => call((c) => c.CreateBook({ path: file, title: name })))
      .then((book) => {
        props.onClose();
        props.onOpen(book.path);
      })
      .catch((e: { _tag?: string }) => error.set(e._tag === "BookExists" ? "这个文件已经存在，换一个位置。" : "建不了这本书。"));
  };
  const changePlace = () =>
    void call((c) => c.ChooseBookLocation({ path: chosen() ?? suggested() }))
      .then((file) => file !== null && chosen.set(file))
      .catch(() => error.set("打不开选择位置的窗口。"));
  const openExisting = () =>
    void call((c) => c.ChooseBook())
      .then((file) => {
        if (file === null) return;
        props.onClose();
        props.onOpen(file);
      })
      .catch(() => error.set("打不开选择文件的窗口。"));

  return (
    <Dialog open={props.open} onOpenChange={(open) => !open && props.onClose()}>
      <DialogContent width={440}>
        <DialogHeader>
          <DialogTitle>新建书</DialogTitle>
        </DialogHeader>
        <View class="gap-3">
          <Input value={title()} placeholder="书名" onValueChange={titleChanged} onSubmit={create} autoFocus testID="new-title" />
          <View class="flex-row items-center gap-2">
            <Text testID="new-path" class="line-clamp-1 flex-1 text-[13px] text-muted-foreground">
              存为 {shortPath(chosen() ?? suggested())}
            </Text>
            <Button variant="ghost" size="sm" onPress={changePlace} testID="change-path">
              更改…
            </Button>
          </View>
          <If when={error()}>
            <Text class="text-sm text-destructive">{error()}</Text>
          </If>
        </View>
        <DialogFooter>
          <Button variant="ghost" size="sm" icon={FolderOpen} onPress={openExisting} testID="open-existing">
            打开已有的书…
          </Button>
          <View class="flex-1" />
          <Button variant="outline" size="sm" onPress={props.onClose}>
            取消
          </Button>
          <Button size="sm" onPress={create} testID="create-book">
            创建
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

const openFailure = (tag: string | undefined) =>
  tag === "NotABook" ? "这不是 bunsho 的书。" : tag === "BookInUse" ? "这本书正在别处打开。" : "打不开这本书。";

/** The shelf: every book opened before, newest first, and 新建书 last. */
export function Shelf(props: ShelfProps) {
  const books = resource(() => call((c) => c.RecentBooks()), { initialValue: [] });
  const { toast, toaster: Toaster } = createToaster();
  const show = (text: string) => void toast(text, { id: "toast", testID: "toast" });
  const open = (path: string) =>
    void props.onOpen(path).catch((e: { _tag?: string }) => {
      show(openFailure(e._tag));
      books.refetch();
    });
  const trash = (path: string) =>
    void call((c) => c.TrashBook({ path }))
      .then(() => props.onTrashed(path))
      .catch(() => show("移不到废纸篓。"))
      .finally(books.refetch);
  return (
    <View class="flex-1 bg-background">
      <Scroll class="flex-1" contentClass="items-center">
        <View class="w-[900px] flex-row flex-wrap gap-x-6 gap-y-8 py-10">
          {books().map((book) => (
            <Cover book={book} onOpen={() => open(book.path)} onTrash={() => trash(book.path)} onChanged={books.refetch} />
          ))}
          <Press
            testID="new-book"
            onPress={() => props.setCreating(true)}
            class="aspect-[3/4] w-[160px] self-start items-center justify-center gap-2 rounded-l-[3px] rounded-r-lg border border-dashed border-border hover:bg-accent/50"
          >
            <Text class="text-2xl text-muted-foreground">+</Text>
            <Text class="text-sm text-muted-foreground">新建书</Text>
          </Press>
        </View>
      </Scroll>
      <NewBook open={props.creating()} onClose={() => props.setCreating(false)} onOpen={open} />
      <Toaster />
    </View>
  );
}
