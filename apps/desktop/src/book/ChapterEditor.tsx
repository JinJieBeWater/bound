import type { PlanChapter, TextPart } from "@bunsho/contracts";
import { cleanup, effect, Scroll, signal, Text, View } from "nsh";
import { Input } from "nsh/base";
import { call, watch } from "../client.ts";
import { chineseNumber, groupDigits } from "./format.ts";
import { TextSync } from "./textSync.ts";

/** A text of a document, shown and saved: the value to show, and what to call as the writer types. */
export function useText(doc: string, part: TextPart) {
  const value = signal<string | undefined>(undefined);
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
      );
      value.set(text);
    } else sync.remote(text);
  });
  cleanup(() => void sync?.flush());
  return {
    value,
    edit: (text: string) => {
      value.set(text);
      sync?.edit(text);
    },
  };
}

export interface ChapterEditorProps {
  chapter: PlanChapter;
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

  return (
    <View class="flex-1">
      <View desktop={{ windowDrag: true }} class="h-11" />
      <Scroll class="flex-1" contentClass="items-center">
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
              onChange={(e) => text.edit(e.value)}
              onSelectionChange={(e) => props.onCaret(e.end)}
              onContentSizeChange={(e) => height.set(Math.max(400, e.size.height))}
              style={{ height: height() }}
              class="border-0 bg-transparent p-0 text-base leading-[30px] text-foreground"
            />
          </If>
        </View>
      </Scroll>
      <Text testID="chapter-words" class="absolute bottom-3.5 right-5 text-xs tabular-nums text-muted-foreground">
        本章 {groupDigits(props.chapter.words)} 字
      </Text>
    </View>
  );
}
