import type { LoreEntry, PlanChapter, TextPart } from "@bunsho/contracts";
import { cleanup, effect, Scroll, signal, Text, View, type Bounds, type ScrollRef } from "nsh";
import { Input } from "nsh/base";
import { call, watch } from "../client.ts";
import { chineseNumber, groupDigits } from "./format.ts";
import { SelectionBar } from "./SelectionBar.tsx";
import { TextSync } from "./textSync.ts";

/** A text of a document, shown and saved: the value to show, and what to call as the writer types. */
export function useText(doc: string, part: TextPart) {
  const value = signal<string | undefined>(undefined);
  const failed = signal(false);
  const remote = watch((c) => c.WatchDocument({ doc, part }));
  let sync: TextSync | undefined;
  effect(() => {
    const text = remote();
    if (text === undefined) return;
    if (sync === undefined) {
      sync = new TextSync(
        text,
        (base, next) => call((c) => c.ApplyChange({ doc, part, base, text: next })).then((r) => r.text),
        (shown) => value.set(shown),
        undefined,
        failed.set,
      );
      value.set(text);
    } else sync.remote(text);
  });
  cleanup(() => void sync?.flush());
  return {
    value,
    failed,
    edit: (text: string) => {
      value.set(text);
      sync?.edit(text);
    },
  };
}

export interface ChapterEditorProps {
  chapter: PlanChapter;
  lore: ReadonlyArray<LoreEntry>;
  onSearch: (text: string) => void;
  onOpenLore: (entry: string) => void;
  /** Where the caret was when the writer left this chapter, to put it back. */
  caret: number | undefined;
  onCaret: (at: number) => void;
}

/** The chapter as the writer writes it: its number and title, the outline under it, the text, and its word count. */
export function ChapterEditor(props: ChapterEditorProps) {
  const title = useText(props.chapter.id, "title");
  const outline = useText(props.chapter.id, "outline");
  const text = useText(props.chapter.id, "text");
  const height = signal(400);
  // The selection in the text and where its caret is, for the bar over it; typing hides the bar.
  const selection = signal({ start: 0, end: 0 });
  const caretAt = signal<Bounds | undefined>(undefined);
  const barHidden = signal(false);
  const selected = () => {
    const { start, end } = selection();
    return end > start ? (text.value() ?? "").slice(start, end) : "";
  };
  // The text grows inside the page's scroll, not its own: the page scrolls so the caret stays in sight as the writer
  // types. Only then: where NSH reports a caret set by code (on opening, a jump) can be far from where it is drawn.
  let page: ScrollRef | undefined;
  let offset = 0;
  let viewport = 0;
  let textTop = 0;
  let typed = false;
  const follow = (caret: Bounds) => {
    // A caret not laid out yet has an empty box.
    if (page === undefined || viewport === 0 || caret.size.height === 0) return;
    const top = textTop + caret.origin.y;
    const end = top + caret.size.height;
    const next = end > offset + viewport - 80 ? end - viewport + 80 : top < offset ? Math.max(0, top - 24) : offset;
    if (next === offset) return;
    offset = next;
    page.scrollTo({ y: offset, animated: false });
  };
  return (
    <View class="flex-1">
      <View desktop={{ windowDrag: true }} class="h-11" />
      <Scroll
        ref={(node: ScrollRef) => (page = node)}
        onLayout={(e) => (viewport = e.bounds.size.height)}
        onScroll={(e) => (offset = e.offset.y)}
        class="flex-1"
        contentClass="items-center"
      >
        <View class="w-[600px] pb-24 pt-11">
          <View class="mb-2 flex-row items-baseline gap-2">
            <Text class="text-2xl font-semibold text-foreground">
              {props.chapter.number === null ? "番外" : `第${chineseNumber(props.chapter.number)}章`}
            </Text>
            <Input
              testID="chapter-title"
              value={title.value() ?? ""}
              placeholder="章名"
              onChange={(e) => title.edit(e.value)}
              class="flex-1 border-0 bg-transparent p-0 text-2xl font-semibold text-foreground"
            />
          </View>
          <Input
            testID="chapter-outline"
            multiline
            value={outline.value() ?? ""}
            placeholder="章纲"
            onChange={(e) => outline.edit(e.value)}
            class="mb-8 border-0 bg-transparent p-0 text-[13px] leading-5 text-muted-foreground"
          />
          <If when={text.value() !== undefined}>
            <Input
              testID="chapter-text"
              multiline
              autoFocus
              scrollbar={false}
              value={text.value() ?? ""}
              selectedRange={props.caret === undefined ? undefined : { start: props.caret }}
              onChange={(e) => {
                typed = true;
                barHidden.set(true);
                text.edit(e.value);
              }}
              onSelectionChange={(e) => {
                selection.set({ start: Math.min(e.start, e.end), end: Math.max(e.start, e.end) });
                barHidden.set(false);
                props.onCaret(e.end);
              }}
              onCaretMove={(e) => {
                caretAt.set(e.pageBounds);
                if (typed) follow(e.bounds);
                typed = false;
              }}
              onLayout={(e) => (textTop = e.bounds.origin.y)}
              onContentSizeChange={(e) => height.set(Math.max(400, e.size.height))}
              style={{ height: height() }}
              class="border-0 bg-transparent p-0 text-base leading-[30px] text-foreground"
            />
          </If>
        </View>
      </Scroll>
      <If when={!barHidden() && selected() !== "" ? caretAt() : undefined}>
        {(anchor) => (
          <SelectionBar
            selected={selected()}
            anchor={anchor()}
            lore={props.lore}
            onSearch={props.onSearch}
            onOpenLore={props.onOpenLore}
            onClose={() => barHidden.set(true)}
          />
        )}
      </If>
      <View class="absolute bottom-3.5 right-5 flex-row gap-3">
        <If when={title.failed() || outline.failed() || text.failed()}>
          <Text testID="unsaved" class="text-xs text-destructive">未保存</Text>
        </If>
        <Text testID="chapter-words" class="text-xs tabular-nums text-muted-foreground">
          本章 {groupDigits(props.chapter.words)} 字
        </Text>
      </View>
    </View>
  );
}
