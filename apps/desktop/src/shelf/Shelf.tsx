import type { RecentBook } from "@bunsho/contracts";
import { effect, resource, Scroll, signal, Text, token, untracked, View } from "nsh";
import { Button as Press } from "nsh/base";
import { Menu, moveToTrash, revealPath } from "nsh/desktop";
import { call } from "../client.ts";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { createToaster } from "@/components/ui/toast";
import { Icon, Plus } from "@/lib/ui/icons";
import { type } from "../look.ts";

export interface ShelfProps {
  /** Open the book at `path` in the book window. */
  onOpen: (path: string) => Promise<void>;
  /** Close the book at `path` if it is open, so its file can go to the Trash. */
  onRelease: (path: string) => Promise<void>;
  /** Set by the app's ⌘N: show the new-book dialog. */
  creating: () => boolean;
  setCreating: (open: boolean) => void;
  /** Set by the app's ⌘O: ask for a book file with the system's open dialog. */
  choosing: () => boolean;
  setChoosing: (on: boolean) => void;
}

/** The characters of a title in columns of at most `rows`, read top to bottom, right to left. */
export function titleColumns(title: string, rows: number): string[][] {
  const chars = [...title];
  const columns: string[][] = [];
  for (let at = 0; at < chars.length; at += rows) columns.push(chars.slice(at, at + rows));
  return columns;
}

/**
 * A cover: grey, the title set top to bottom in Songti from its top right, as shadcn's Avatar fallback is a muted
 * square with text. A book whose file is gone fades and says 找不到; its menu can take it off the shelf.
 */
function Cover(props: { book: RecentBook; onOpen: () => void; onTrash: () => void; onChanged: () => void }) {
  const menu = () =>
    Menu.popup([
      { label: "在 Finder 中显示", onSelect: () => void revealPath(props.book.path) },
      { type: "separator" },
      props.book.missing
        ? { label: "从书架移除", onSelect: () => void call((c) => c.ForgetBook({ path: props.book.path })).then(props.onChanged) }
        : { label: "移到废纸篓", onSelect: props.onTrash },
    ]);
  return (
    <Press
      testID={`cover-${props.book.title}`}
      accessibilityLabel={props.book.title}
      disabled={props.book.missing}
      onPress={props.onOpen}
      onContextMenu={menu}
      class="aspect-[3/4] w-(--w-cover) flex-row-reverse gap-1 rounded-md border border-border bg-cover p-5 shadow-sm"
    >
      {titleColumns(props.book.title || "未命名", 8).map((column) => (
        <View class={props.book.missing ? "opacity-35" : ""}>
          {column.map((ch) => (
            <Text class="font-serif text-prose leading-6 font-semibold text-foreground">{ch}</Text>
          ))}
        </View>
      ))}
      <If when={props.book.missing}>
        <Text class={`absolute bottom-3.5 left-4 ${type.meta} text-muted-foreground`}>找不到</Text>
      </If>
    </Press>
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
            <Text class={`${type.ui} text-destructive`}>{error()}</Text>
          </If>
        </View>
        <DialogFooter>
          <Button variant="outline" onPress={props.onClose}>
            取消
          </Button>
          <Button onPress={create} testID="create-book">
            创建
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** A cover's width and the room between covers across: the theme's `w-cover` and the grid's `gap-x-12`. */
const COVER = 176;
const GAP = 48;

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
    void props
      .onRelease(path)
      .then(() => moveToTrash(path))
      .then(() => call((c) => c.ForgetBook({ path })))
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
  // As many columns as fit, the grid centred: the same room left and right.
  const width = signal(0);
  const columns = () => Math.max(1, Math.floor((width() - 64 + GAP) / (COVER + GAP)));
  return (
    <View class="flex-1 bg-background" onLayout={(e) => width.set(e.bounds.size.width)}>
      <View desktop={{ windowDrag: true }} class="h-(--h-bar)" />
      <Scroll class="flex-1" contentClass="items-center">
        <View class="flex-row flex-wrap gap-x-12 gap-y-10 pb-11 pt-(--page-inset)" style={{ width: columns() * COVER + (columns() - 1) * GAP }}>
          {books().map((book) => (
            <Cover book={book} onOpen={() => open(book.path)} onTrash={() => trash(book.path)} onChanged={books.refetch} />
          ))}
          <Press
            testID="new-book"
            onPress={() => props.setCreating(true)}
            class="aspect-[3/4] w-(--w-cover) items-center justify-center gap-2 rounded-md border border-border hover:bg-hover"
          >
            <Icon icon={Plus} size={18} tint={token("fg3")} />
            <Text class={`${type.ui} text-fg3`}>新建书</Text>
          </Press>
        </View>
      </Scroll>
      <NewBook open={props.creating()} onClose={() => props.setCreating(false)} onOpen={open} />
      <Toaster />
    </View>
  );
}
