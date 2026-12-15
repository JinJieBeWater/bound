import type { RecentBook } from "@bunsho/contracts";
import { effect, resource, Scroll, signal, Text, untracked, View } from "nsh";
import { Button as Press } from "nsh/base";
import { Menu } from "nsh/desktop";
import { call } from "../client.ts";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { createToaster } from "@/components/ui/toast";

export interface ShelfProps {
  /** Open the book at `path` in the book window. */
  onOpen: (path: string) => Promise<void>;
  /** The book at `path` went to the Trash; the server closed it if it was open. */
  onTrashed: (path: string) => void;
  /** Set by the app's ⌘N: show the new-book dialog. */
  creating: () => boolean;
  setCreating: (open: boolean) => void;
  /** Set by the app's ⌘O: ask for a book file with the system's open dialog. */
  choosing: () => boolean;
  setChoosing: (on: boolean) => void;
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

/** The new-book dialog: only the title. The book goes to ~/Documents/bunsho/, numbered past a name taken. */
function NewBook(props: { open: boolean; onClose: () => void; onOpen: (path: string) => void }) {
  const title = signal("");
  const error = signal("");
  effect(() => {
    if (!props.open) return;
    untracked(() => {
      title.set("");
      error.set("");
    });
  });
  const create = () =>
    void call((c) => c.SuggestBookPath({ title: title() }))
      .then((file) => call((c) => c.CreateBook({ path: file, title: title().trim() || "未命名" })))
      .then((book) => {
        props.onClose();
        props.onOpen(book.path);
      })
      .catch((e: unknown) => {
        console.error("建书失败", e);
        error.set("建不了这本书，再试一次。");
      });

  return (
    <Dialog open={props.open} onOpenChange={(open) => !open && props.onClose()}>
      <DialogContent width={400}>
        <DialogHeader>
          <DialogTitle>新建书</DialogTitle>
        </DialogHeader>
        <View class="gap-3">
          <Input value={title()} placeholder="书名" onValueChange={title.set} onSubmit={create} autoFocus testID="new-title" />
          <If when={error()}>
            <Text class="text-sm text-destructive">{error()}</Text>
          </If>
        </View>
        <DialogFooter>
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
  effect(() => {
    if (!props.choosing()) return;
    untracked(() => props.setChoosing(false));
    void call((c) => c.ChooseBook())
      .then((file) => file !== null && open(file))
      .catch((e: unknown) => {
        console.error("打开对话框失败", e);
        show("打不开这本书。");
      });
  });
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
