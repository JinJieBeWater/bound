import type { OpenedBook, Plan, PlanUpdate } from "@bunsho/contracts";
import { computed, effect, Scroll, signal, Text, View } from "nsh";
import { watch } from "../client.ts";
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
              {(p) => <Toc plan={p()} current={current()?.id} onOpen={open} />}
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
    </View>
  );
}
