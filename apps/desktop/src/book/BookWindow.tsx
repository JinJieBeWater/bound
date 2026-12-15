import type { OpenedBook, Plan, PlanChapter, PlanUpdate, PlanVolume } from "@bunsho/contracts";
import { computed, effect, Scroll, signal, Text, View } from "nsh";
import { Menu } from "nsh/desktop";
import { call, watch } from "../client.ts";
import { Button } from "../ui/button.tsx";
import { Dialog } from "../ui/dialog.tsx";
import { createToaster } from "../ui/toast.tsx";
import { chapterLabel, numbersShift, volumeLabel } from "./format.ts";
import { Tabs } from "../ui/tabs.tsx";
import { ChapterEditor } from "./ChapterEditor.tsx";
import { readPlace, writePlace, type Place } from "./place.ts";
import { Toc } from "./Toc.tsx";

/** The plan a stream of updates builds: the whole plan, then chapter rows replaced as they change. */
export function applyUpdate(plan: Plan | undefined, update: PlanUpdate): Plan | undefined {
  if (update._tag === "Full") return update.plan;
  if (plan === undefined) return plan;
  return {
    ...plan,
    words: update.words,
    volumes: plan.volumes.map((v) => ({ ...v, chapters: v.chapters.map((c) => (c.id === update.chapter.id ? update.chapter : c)) })),
  };
}

export interface BookWindowProps {
  book: OpenedBook;
  sidebar: () => boolean;
}

/** One book's window: the sidebar (目录 | 设定) and the chapter being written. */
export function BookWindow(props: BookWindowProps) {
  const updates = watch((c) => c.WatchPlan());
  const plan = signal<Plan | undefined>(undefined);
  effect(() => {
    const update = updates();
    if (update !== undefined) plan.update((p) => applyUpdate(p, update));
  });

  const tab = signal<"toc" | "lore">("toc");
  const place = signal<Place | undefined>(undefined);
  const loaded = signal(false);
  void readPlace(props.book.id).then((saved) => {
    place.set(saved);
    loaded.set(true);
  });

  const chapters = computed(() => plan()?.volumes.flatMap((v) => v.chapters) ?? []);
  // The chapter the writer left, or the first one (a new book's first chapter).
  const current = computed(() => {
    const all = chapters();
    return all.find((c) => c.id === place()?.chapter) ?? all[0];
  });
  const open = (chapter: string) => {
    place.set({ chapter, caret: 0 });
    void writePlace(props.book.id, { chapter, caret: 0 });
  };
  let caretTimer: number | undefined;
  const caretMoved = (caret: number) => {
    const chapter = current()?.id;
    if (chapter === undefined) return;
    clearTimeout(caretTimer);
    caretTimer = setTimeout(() => void writePlace(props.book.id, { chapter, caret }), 500);
  };

  const { show: toast, Toaster } = createToaster();

  // Operations on the table of contents.
  const naming = signal<string | undefined>(undefined);
  const newChapter = (volume: string) => void call((c) => c.CreateChapter({ volume })).then(open);
  const newVolume = () => void call((c) => c.CreateVolume({})).then((id) => naming.set(id));
  const named = (volume: string, title: string) => {
    if (naming() !== volume) return;
    naming.set(undefined);
    if (title.trim() !== "") void call((c) => c.ApplyChange({ doc: volume, part: "title", base: "", text: title.trim() }));
  };
  const restore = (id: string, reopen: boolean) =>
    void call((c) => c.RestoreDeleted({ id })).then(() => {
      if (reopen) open(id);
    });
  const deleteNow = (chapter: PlanChapter) => {
    const all = chapters();
    const at = all.findIndex((c) => c.id === chapter.id);
    const wasCurrent = current()?.id === chapter.id;
    void call((c) => c.DeleteChapter({ id: chapter.id })).then(() => {
      const neighbour = all[at + 1] ?? all[at - 1];
      if (wasCurrent && neighbour) open(neighbour.id);
      toast({ text: `已删除「${chapterLabel(chapter)}」`, action: { label: "撤销", run: () => restore(chapter.id, wasCurrent) } });
    });
  };
  const confirming = signal<{ chapter: PlanChapter; after: ReadonlyArray<number> } | undefined>(undefined);
  /** Deleting moves the numbers of the chapters after it: ask first. Otherwise delete, with 撤销. */
  const remove = (chapter: PlanChapter) => {
    const all = chapters();
    const after = chapter.number === null ? [] : all.slice(all.findIndex((c) => c.id === chapter.id) + 1).flatMap((c) => (c.number === null ? [] : [c.number]));
    if (after.length === 0) deleteNow(chapter);
    else confirming.set({ chapter, after });
  };
  const chapterMenu = (chapter: PlanChapter) =>
    void Menu.popup([
      { label: chapter.extra ? "改回正文" : "改成番外", onSelect: () => void call((c) => c.SetChapterExtra({ id: chapter.id, extra: !chapter.extra })) },
      { type: "separator" },
      { label: "删除", shortcut: "cmd+backspace", onSelect: () => remove(chapter) },
    ]);
  const volumeMenu = (volume: PlanVolume) =>
    void Menu.popup([
      {
        label: "删除",
        disabled: volume.chapters.length > 0,
        onSelect: () =>
          void call((c) => c.DeleteVolume({ id: volume.id })).then(() =>
            toast({ text: `已删除「${volumeLabel(volume)}」`, action: { label: "撤销", run: () => restore(volume.id, false) } }),
          ),
      },
    ]);

  return (
    <View testID="book-window" class="flex-1 flex-row bg-background">
      <If when={props.sidebar()}>
        <View class="w-[300px] border-r border-sidebar-border bg-sidebar">
          <View desktop={{ windowDrag: true }} class="h-11" />
          <Text testID="book-title" class="px-4 pb-3 pt-0.5 text-[15px] font-semibold text-sidebar-foreground">
            {plan()?.title || props.book.title || "未命名"}
          </Text>
          <Tabs
            class="mx-3 mb-3"
            value={tab()}
            onChange={tab.set}
            items={[
              { value: "toc", label: "目录" },
              { value: "lore", label: "设定" },
            ]}
          />
          <Scroll class="flex-1" contentClass="pb-4">
            <If when={tab() === "toc" ? plan() : undefined}>
              {(p) => (
                <Toc
                  plan={p()}
                  current={current()?.id}
                  onOpen={open}
                  onNewChapter={newChapter}
                  onNewVolume={newVolume}
                  onChapterMenu={chapterMenu}
                  onVolumeMenu={volumeMenu}
                  naming={naming()}
                  onNamed={named}
                />
              )}
            </If>
          </Scroll>
        </View>
      </If>
      <View class="flex-1">
        <If when={loaded() ? current() : undefined}>
          {(chapter) => (
            <Each of={[chapter().id]} key={(id) => id}>
              {() => <ChapterEditor chapter={chapter()} caret={place()?.chapter === chapter().id ? place()?.caret : undefined} onCaret={caretMoved} />}
            </Each>
          )}
        </If>
      </View>
      <If when={confirming()}>
        {(ask) => (
          <Dialog
            open
            title={`删除「${chapterLabel(ask().chapter)}」？`}
            description={`后面的章号会往前挪一位：${numbersShift(ask().after)}。删掉的章可以在回收站里恢复。`}
            onClose={() => confirming.set(undefined)}
            footer={
              <>
                <Button variant="outline" onPress={() => confirming.set(undefined)}>
                  取消
                </Button>
                <Button
                  variant="destructive"
                  testID="confirm-delete"
                  onPress={() => {
                    confirming.set(undefined);
                    deleteNow(ask().chapter);
                  }}
                >
                  删除
                </Button>
              </>
            }
          />
        )}
      </If>
      <Toaster />
    </View>
  );
}
