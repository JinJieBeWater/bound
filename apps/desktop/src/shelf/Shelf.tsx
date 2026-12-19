import type { RecentBook } from "@bound/contracts";
import {
  cleanup,
  effect,
  reduceMotion,
  resource,
  Scroll,
  signal,
  Text,
  token,
  untracked,
  View,
  type ViewRef,
} from "nsh";
import { Button as Press } from "nsh/base";
import { Menu, moveToTrash, revealPath } from "nsh/desktop";
import { call } from "../client.ts";
import { clip } from "../book/format.ts";
import { toastPlain, toastUndo } from "../undo.ts";
import { toastUpdate, type UpdateNotice } from "../updates.ts";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Field, FieldError, FieldLabel } from "@/components/ui/field";
import { Empty, EmptyContent, EmptyHeader, EmptyTitle } from "@/components/ui/empty";
import { Input } from "@/components/ui/input";
import { Kbd } from "@/components/ui/kbd";
import { createToaster } from "@/components/ui/toast";
import { Plus } from "@/components/icons";
import { Icon } from "@/lib/ui/icons";
import { motionClass } from "@/lib/ui/motion";
import { feedback, surfaceShadow, motion as themeMotion } from "@/lib/ui/theme";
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
  /** What 文件's shelf items act on (the cover the keyboard is on), as it changes; undefined once the shelf goes. */
  onMenu: (menu: ShelfMenu | undefined) => void;
}

/** The book the keyboard is on, for 文件 › 在 Finder 中显示 and 移到废纸篓 (⌘⌫). */
export interface ShelfMenu {
  cover: RecentBook | undefined;
  reveal: () => void;
  trash: () => void;
  /** Shows an update notice in this window. */
  notify: (notice: UpdateNotice) => void;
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
function Cover(props: {
  book: RecentBook;
  onOpen: () => void;
  onTrash: () => void;
  onFocus: (on: boolean) => void;
}) {
  const menu = () =>
    Menu.popup([
      {
        label: "在 Finder 中显示",
        disabled: props.book.missing,
        onSelect: () => void revealPath(props.book.path),
      },
      { type: "separator" },
      {
        label: props.book.missing ? "从书架移除" : "移到废纸篓",
        shortcut: "cmd+backspace",
        onSelect: props.onTrash,
      },
    ]);
  return (
    <Press
      testID={`cover-${props.book.title}`}
      accessibilityLabel={props.book.title}
      disabled={props.book.missing}
      onPress={props.onOpen}
      onContextMenu={menu}
      onFocusIn={() => props.onFocus(true)}
      onFocusOut={() => props.onFocus(false)}
      focusVisibleStyle={feedback.focusRing()}
      hoverStyle={reduceMotion() ? undefined : { transform: [{ scale: 1.01 }] }}
      class={`group aspect-[3/4] w-(--w-cover) flex-row-reverse gap-1 rounded-md border border-border bg-cover p-4 ${motionClass("transform")}`}
      style={{ boxShadow: surfaceShadow("card") }}
    >
      {/* Pressed, the cover's own grey deepens by the press wash. */}
      <View
        class={`absolute inset-0 rounded-md group-active:bg-press ${motionClass("colors", themeMotion.fast)}`}
      />
      {titleColumns(props.book.title || "未命名", 8).map((column) => (
        <View class={props.book.missing ? "opacity-35" : ""}>
          {column.map((ch) => (
            <Text class="font-serif text-prose leading-6 font-semibold text-foreground">{ch}</Text>
          ))}
        </View>
      ))}
      <If when={props.book.missing}>
        <Text class={`absolute bottom-3.5 left-4 ${type.meta} text-muted-foreground`}>
          文件缺失
        </Text>
      </If>
    </Press>
  );
}

/** The new-book dialog: only the title. The book goes to ~/Documents/bound/, numbered past a name taken. */
function NewBook(props: {
  open: boolean;
  onClose: () => void;
  onCancel: () => void;
  onOpen: (path: string) => void;
}) {
  const title = signal("");
  const error = signal("");
  const creating = signal(false);
  effect(() => {
    if (!props.open) return;
    untracked(() => {
      title.set("");
      error.set("");
    });
  });
  const create = () => {
    if (title().trim() === "" || creating()) return;
    creating.set(true);
    error.set("");
    void call((c) => c.SuggestBookPath({ title: title() }))
      .then((file) => call((c) => c.CreateBook({ path: file, title: title().trim() || "未命名" })))
      .then((book) => {
        props.onClose();
        props.onOpen(book.path);
      })
      .catch((e: unknown) => {
        console.error("建书失败", e);
        error.set("无法创建书籍，请检查磁盘空间与写入权限。");
      })
      .finally(() => creating.set(false));
  };

  return (
    <Dialog open={props.open} onOpenChange={(open) => !open && props.onCancel()}>
      <DialogContent width={400}>
        <DialogHeader>
          <DialogTitle>新建书籍</DialogTitle>
        </DialogHeader>
        <Field invalid={error() !== ""}>
          <FieldLabel>书名</FieldLabel>
          <Input
            value={title()}
            onValueChange={title.set}
            onSubmit={create}
            autoFocus
            testID="new-title"
          />
          <If when={error()}>
            <FieldError>{error()}</FieldError>
          </If>
        </Field>
        <DialogFooter>
          <Button variant="secondary" onPress={props.onCancel}>
            取消
          </Button>
          <Button
            onPress={create}
            disabled={title().trim() === ""}
            pending={creating()}
            testID="create-book"
          >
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

const nameOf = (path: string) => (path.split("/").at(-1) ?? path).replace(/\.bound$/, "");
const openFailure = (tag: string | undefined, title: string) =>
  tag === "NotABook"
    ? `无法打开《${title}》，文件格式不受支持`
    : tag === "BookInUse"
      ? `《${title}》已在其他位置打开`
      : tag === "FileFailed"
        ? `无权访问《${title}》，请在「系统设置 › 隐私与安全性 › 文件和文件夹」中允许 Bound`
        : `无法打开《${title}》，文件可能已损坏`;

/** The shelf: every book opened before, newest first, and 新建书 last. */
export function Shelf(props: ShelfProps) {
  const books = resource(() => call((c) => c.RecentBooks()), { initialValue: [] });
  const { toast, toaster: Toaster } = createToaster();
  const reveal = (path: string) => ({
    label: "在 Finder 中显示",
    run: () => void revealPath(path),
  });
  const titleOf = (path: string) =>
    clip(books().find((b) => b.path === path)?.title || nameOf(path));
  const open = (path: string) =>
    void props
      .onOpen(path)
      .then(() => hide(path, false))
      .catch((e: { _tag?: string }) => {
        toastPlain(
          toast,
          openFailure(e._tag, titleOf(path)),
          e._tag === undefined ? reveal(path) : undefined,
        );
        books.refetch();
      });
  // A book trashed or taken off stays on the shelf, hidden, while its toast can bring it back; it is forgotten after.
  const away = signal<ReadonlySet<string>>(new Set());
  const hide = (path: string, on: boolean) =>
    away.update((paths) => {
      const next = new Set(paths);
      if (on) next.add(path);
      else next.delete(path);
      return next;
    });
  // Forgotten, it stays hidden until it is opened again (from 打开书…), so the shelf never shows it back meanwhile.
  const forget = (path: string) => () => call((c) => c.ForgetBook({ path })).finally(books.refetch);
  const remove = (book: RecentBook) => {
    const title = clip(book.title || "未命名");
    if (book.missing) {
      hide(book.path, true);
      return toastUndo(
        toast,
        `已将《${title}》从书架移除`,
        { what: "从书架移除", run: () => hide(book.path, false) },
        forget(book.path),
      );
    }
    // The file goes to the Trash once the toast leaves: macOS lets no app take it back out of ~/.Trash for 撤销.
    void props.onRelease(book.path).then(() => {
      hide(book.path, true);
      toastUndo(
        toast,
        `已将《${title}》移到废纸篓`,
        { what: "移到废纸篓", run: () => hide(book.path, false) },
        () =>
          moveToTrash(book.path).then(forget(book.path), () => {
            hide(book.path, false);
            const where = book.path.startsWith("/Volumes/")
              ? `无法将外接磁盘上的《${title}》移到废纸篓`
              : `无法将《${title}》移到废纸篓`;
            toastPlain(toast, where, reveal(book.path));
          }),
      );
    });
  };
  let newBookTile: ViewRef | undefined;
  const focused = signal<string | undefined>(undefined);
  effect(() => {
    const book = books().find((b) => b.path === focused());
    untracked(() =>
      props.onMenu({
        cover: book,
        reveal: () => book !== undefined && !book.missing && void revealPath(book.path),
        trash: () => book !== undefined && remove(book),
        notify: (notice) => toastUpdate(toast, notice),
      }),
    );
  });
  cleanup(() => props.onMenu(undefined));
  effect(() => {
    if (!props.choosing()) return;
    untracked(() => props.setChoosing(false));
    void call((c) => c.ChooseBook())
      .then((file) => file !== null && open(file))
      .catch((e: unknown) => {
        console.error("打开对话框失败", e);
        toastPlain(toast, "无法打开所选文件");
      });
  });
  // As many columns as fit, the grid centred: the same room left and right.
  const width = signal(0);
  const columns = () => Math.max(1, Math.floor((width() - 64 + GAP) / (COVER + GAP)));
  const shown = () => books().filter((book) => !away().has(book.path));
  // A first launch (or a shelf emptied) says what a book is and how to start; the first book brings the grid back.
  const empty = () => books.state() === "ready" && shown().length === 0;
  const newBook = () => (
    <Press
      testID="new-book"
      ref={(node: ViewRef) => (newBookTile = node)}
      onPress={() => props.setCreating(true)}
      accessibilityLabel="新建书籍"
      focusVisibleStyle={feedback.focusRing()}
      class={`aspect-[3/4] w-(--w-cover) items-center justify-center gap-2 rounded-md border border-border hover:bg-hover active:bg-press ${motionClass("colors")}`}
    >
      <Icon icon={Plus} size={16} tint={token("muted-foreground")} />
      <Text class={`${type.ui} text-muted-foreground`}>新建书籍</Text>
    </Press>
  );
  return (
    <View class="flex-1 bg-background" onLayout={(e) => width.set(e.bounds.size.width)}>
      <View desktop={{ windowDrag: true }} class="h-(--h-bar)" />
      <If
        when={!empty()}
        else={
          <View testID="shelf-empty" class="flex-1 items-center justify-center pb-(--h-bar)">
            <Empty>
              <EmptyHeader>
                <EmptyTitle>书架为空</EmptyTitle>
              </EmptyHeader>
              <EmptyContent class="items-center gap-5">
                {newBook()}
                <Button
                  variant="secondary"
                  testID="open-existing"
                  onPress={() => props.setChoosing(true)}
                >
                  打开…
                </Button>
              </EmptyContent>
            </Empty>
            <View class="absolute bottom-6 flex-row items-center gap-4">
              {[
                ["⌘N", "新建书籍"],
                ["⌘O", "打开"],
                ["⌘,", "设置"],
              ].map(([key, what]) => (
                <View class="flex-row items-center gap-1">
                  <Kbd>{key}</Kbd>
                  <Text class={`${type.meta} text-muted-foreground`}>{what}</Text>
                </View>
              ))}
            </View>
          </View>
        }
      >
        <Scroll class="flex-1" contentClass="items-center">
          <View
            class="flex-row flex-wrap gap-x-12 gap-y-12 pb-12 pt-(--page-inset)"
            style={{ width: columns() * COVER + (columns() - 1) * GAP }}
          >
            {shown().map((book) => (
              <Cover
                book={book}
                onOpen={() => open(book.path)}
                onTrash={() => remove(book)}
                onFocus={(on) =>
                  on ? focused.set(book.path) : focused() === book.path && focused.set(undefined)
                }
              />
            ))}
            {newBook()}
          </View>
        </Scroll>
      </If>
      <NewBook
        open={props.creating()}
        onClose={() => props.setCreating(false)}
        onCancel={() => {
          props.setCreating(false);
          newBookTile?.focus();
        }}
        onOpen={open}
      />
      <Toaster />
    </View>
  );
}
