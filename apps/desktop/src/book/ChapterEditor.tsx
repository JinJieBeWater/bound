import type { LoreEntry, PlanChapter, TextPart } from "@bunsho/contracts";
import { cleanup, effect, Scroll, signal, Text, token, untracked, View, type Bounds, type ScrollRef } from "nsh";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { tooltipBubble } from "@/components/ui/tooltip";
import {
  baseKeymap,
  createRichEditor,
  history,
  Input,
  redo,
  RichEditor,
  search,
  setSearchState,
  setTextSelection,
  undo,
  type RichEditorSession,
} from "nsh/base";
import { call, watch } from "../client.ts";
import { chineseNumber, groupDigits } from "./format.ts";
import { docOf, offsetOf, positionOf, schema, textOf } from "./paragraphs.ts";
import { column, paragraph, type } from "../look.ts";
import { FindBar } from "./FindBar.tsx";
import { pick, type Find, type Range } from "./find.ts";
import { SelectionBar } from "./SelectionBar.tsx";
import { TextSync } from "./textSync.ts";

/** A text of a document, shown and saved: the value to show, and what to call as the writer types. */
export function useText(doc: string, part: TextPart) {
  const value = signal<string | undefined>(undefined);
  // Saves failed in a row: 未保存 from one, and from three the writer is asked to check the disk and 重试.
  const failures = signal(0);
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
        failures.set,
      );
      value.set(text);
    } else sync.remote(text);
  });
  cleanup(() => void sync?.flush());
  return {
    value,
    failures,
    retry: () => void sync?.flush(),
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
  /** The words selected in the text, "" for none, as the selection changes. */
  onSelected: (text: string) => void;
  /** Bumped by 查看设定 (⌘I): the bar over the selection opens the card of the entry the selection names. */
  loreCard: () => number;
  /** ⌘K is over the page: the bar over the selection, a native overlay too, would draw above it. */
  covered: boolean;
  /** Where the caret was when the writer left this chapter, to put it back. */
  caret: number | undefined;
  /** How many characters from the caret a search jump selects (its hit), 0 for none. */
  select: number;
  onCaret: (at: number) => void;
  find: Find;
}

const boxOf = (coords: unknown): Bounds | undefined => {
  if (coords === null || typeof coords !== "object") return undefined;
  const { x, y, width, height } = coords as { x: number; y: number; width: number; height: number };
  return { origin: { x, y }, size: { width, height } };
};

/** The chapter as the writer writes it: its number and title, the outline under it, the text, and its word count. */
export function ChapterEditor(props: ChapterEditorProps) {
  const title = useText(props.chapter.id, "title");
  const outline = useText(props.chapter.id, "outline");
  const text = useText(props.chapter.id, "text");
  const height = signal(400);
  // The selection in the text (offsets in it) and its box on the page, for the bar over it; typing hides the bar.
  const selection = signal({ start: 0, end: 0 });
  const selectionBox = signal<Bounds | undefined>(undefined);
  const barHidden = signal(false);
  const composing = signal(false);
  const selected = () => {
    const { start, end } = selection();
    return end > start ? (text.value() ?? "").slice(start, end) : "";
  };
  effect(() => props.onSelected(selected()));
  const failures = () => Math.max(title.failures(), outline.failures(), text.failures());
  const retry = () => {
    title.retry();
    outline.retry();
    text.retry();
  };
  // A chapter that opens quickly shows nothing while it loads; after a second the count's place turns.
  const slow = signal(false);
  const slowTimer = setTimeout(() => slow.set(true), 1000);
  cleanup(() => clearTimeout(slowTimer));
  cleanup(() => props.onSelected(""));
  // ⌘I brings back a bar Esc or typing hid, its card open with the keyboard in it.
  const keyCard = signal(false);
  let cards = untracked(props.loreCard);
  effect(() => {
    const asked = props.loreCard();
    if (asked === cards) return;
    cards = asked;
    untracked(() => {
      barHidden.set(false);
      keyCard.set(true);
    });
  });

  // The text is paragraphs in a RichEditor as tall as they are, inside the page's scroll with the title and the
  // outline: the page, not the editor, scrolls, to keep the caret in sight as the writer types and to bring a search
  // hit to the middle.
  let page: ScrollRef | undefined;
  let offset = 0;
  let viewport = 0;
  let textTop = 0;
  let typed = false;
  const scrollTo = (next: number) => {
    if (page === undefined || next === offset) return;
    offset = Math.max(0, next);
    page.scrollTo({ y: offset, animated: false });
  };
  const follow = (caret: Bounds) => {
    if (viewport === 0 || caret.size.height === 0) return;
    const top = textTop + caret.origin.y;
    const end = top + caret.size.height;
    if (end > offset + viewport - 80) scrollTo(end - viewport + 80);
    else if (top < offset) scrollTo(top - 24);
  };

  let editor: RichEditorSession | undefined;
  let shown = "";
  const open = (initial: string) => {
    shown = initial;
    const anchor = positionOf(initial, props.caret ?? 0);
    const head = positionOf(initial, (props.caret ?? 0) + props.select);
    editor = createRichEditor({
      schema,
      doc: docOf(initial),
      selection: { type: "text", anchor, head },
      plugins: [
        history(),
        baseKeymap(),
        { plugin: "keymap", bindings: { "Mod-z": undo(), "Shift-Mod-z": redo() } },
        search({ matchClass: "bg-hl", activeMatchClass: "bg-sel" }),
      ],
    });
    return editor;
  };
  cleanup(() => editor?.dispose());
  // A change from elsewhere (a merge, an accepted draft, a restore) replaces what the editor holds.
  effect(() => {
    const value = text.value();
    if (editor === undefined || value === undefined || value === shown) return;
    shown = value;
    editor.setContent(docOf(value));
  });
  // Once the text is laid out, the caret it opens at (a search hit's, the writer's last) comes into sight, mid-page.
  let placed = false;
  const place = () => {
    if (placed || editor === undefined || viewport === 0) return;
    const caret = boxOf(editor.coordsAtPos(positionOf(shown, props.caret ?? 0)));
    if (caret === undefined) return;
    placed = true;
    const top = textTop + caret.origin.y;
    if (top + caret.size.height > viewport - 80) scrollTo(top - viewport / 2);
  };

  // ⌘F: every hit of the word on the faint blue, the current one selected and brought into sight.
  const find = props.find;
  const hits = signal<Range[]>([]);
  const at = signal<Range>({ from: 0, to: 0 });
  const selectionNow = (): Range => {
    const { anchor = 0, head = anchor } = editor?.selection ?? {};
    return { from: Math.min(anchor, head), to: Math.max(anchor, head) };
  };
  const searchFor = (query: string) => {
    if (editor === undefined) return [];
    editor.run(setSearchState({ search: query, literal: true }));
    return query === "" ? [] : editor.getMatchHighlights();
  };
  const go = (hit: Range | undefined) => {
    if (editor === undefined || hit === undefined) return;
    editor.run(setTextSelection(hit.from, hit.to));
    const box = boxOf(editor.coordsAtPos(hit.from));
    if (box === undefined || viewport === 0) return;
    const top = textTop + box.origin.y;
    if (top < offset || top + box.size.height > offset + viewport - 80) scrollTo(top - viewport / 2);
  };
  find.attach({
    selected,
    // With the bar closed (⌘G) the hits are found for the step alone and not left on the page.
    step: (by) => {
      if (find.opened() > 0) return go(pick(hits(), selectionNow(), by));
      go(pick(searchFor(find.query()), selectionNow(), by));
      searchFor("");
    },
  });
  effect(() => {
    const open = find.opened() > 0;
    const query = find.query();
    untracked(() => {
      const found = open ? searchFor(query) : [];
      if (!open && hits().length > 0) searchFor("");
      hits.set(found);
      go(pick(found, selectionNow(), 0));
    });
  });
  const current = () => hits().findIndex((h) => h.from === at().from && h.to === at().to);

  return (
    <View class="flex-1">
      <View desktop={{ windowDrag: true }} class="h-(--h-bar) items-center px-6">
        <If when={find.opened() > 0}>
          <View class="w-full max-w-(--w-col) flex-row justify-end pt-1">
            <FindBar
              find={find}
              at={current()}
              total={hits().length}
              onClose={() => {
                barHidden.set(true);
                editor?.focus();
              }}
            />
          </View>
        </If>
      </View>
      <Scroll
        ref={(node: ScrollRef) => (page = node)}
        onLayout={(e) => (viewport = e.bounds.size.height)}
        onScroll={(e) => (offset = e.offset.y)}
        fadingEdgeLength={{ start: token("fade"), end: token("fade") }}
        class="flex-1"
        contentClass="items-center px-6"
      >
        <View class={`${column} pb-24`}>
          <View class="flex-row items-baseline gap-2">
            <Text class={`${type.heading} text-foreground`}>
              {props.chapter.number === null ? "番外" : `第${chineseNumber(props.chapter.number)}章`}
            </Text>
            <Input
              testID="chapter-title"
              value={title.value() ?? ""}
              placeholder="章名"
              accessibilityLabel="章名"
              onChange={(e) => title.edit(e.value)}
              class={`flex-1 border-0 bg-transparent p-0 ${type.heading} text-foreground placeholder:text-fg3`}
            />
          </View>
          <Input
            testID="chapter-outline"
            multiline
            value={outline.value() ?? ""}
            placeholder="章纲"
            accessibilityLabel="章纲"
            onChange={(e) => outline.edit(e.value)}
            class={`mb-8 mt-2 border-0 bg-transparent p-0 ${type.ui} text-muted-foreground placeholder:text-fg3`}
          />
          <If when={text.value() !== undefined}>
            <RichEditor
              testID="chapter-text"
              accessibilityLabel="正文"
              editor={editor ?? open(untracked(() => text.value()) ?? "")}
              autoFocus
              classes={{ content: "p-0", caret: "bg-primary", selection: "bg-sel", nodes: { paragraph: `${type.prose} ${paragraph} text-foreground` } }}
              onChange={() => {
                if (editor === undefined) return;
                typed = true;
                barHidden.set(true);
                shown = textOf(editor.doc);
                text.edit(shown);
                if (find.opened() > 0) hits.set(editor.getMatchHighlights());
              }}
              onSelectionChange={(e) => {
                if (editor === undefined) return;
                const { from, to, head } = e.selection;
                at.set({ from, to });
                selection.set({ start: offsetOf(shown, from), end: offsetOf(shown, to) });
                const first = boxOf(editor.pageCoordsAtPos(from));
                const last = boxOf(editor.pageCoordsAtPos(to));
                selectionBox.set(
                  first && last
                    ? { origin: first.origin, size: { width: Math.max(1, last.origin.x - first.origin.x), height: last.origin.y + last.size.height - first.origin.y } }
                    : undefined,
                );
                if (typed) {
                  const caret = boxOf(editor.coordsAtPos(head));
                  if (caret !== undefined) follow(caret);
                }
                typed = false;
                if (!composing()) barHidden.set(false);
                props.onCaret(offsetOf(shown, head));
              }}
              onCompositionChange={(e) => {
                composing.set(e.composing);
                if (e.composing) barHidden.set(true);
              }}
              onLayout={(e) => {
                textTop = e.bounds.origin.y;
                place();
              }}
              onContentSizeChange={(e) => {
                height.set(Math.max(400, e.contentSize.height));
                place();
              }}
              style={{ height: height() }}
            />
          </If>
        </View>
      </Scroll>
      <If when={!props.covered && find.opened() === 0 && !barHidden() && !composing() && selected() !== "" ? selectionBox() : undefined}>
        {(anchor) => (
          <SelectionBar
            selected={selected()}
            anchor={anchor()}
            lore={props.lore}
            onSearch={props.onSearch}
            onOpenLore={props.onOpenLore}
            keyCard={keyCard()}
            onReturn={() => {
              keyCard.set(false);
              editor?.focus();
            }}
            onClose={() => {
              keyCard.set(false);
              barHidden.set(true);
            }}
          />
        )}
      </If>
      {/* The count has a strip of its own under the text, its end on the column's; a failed save says so there. */}
      <View class="h-8 items-center px-6">
        <View class="w-full max-w-(--w-col) flex-row justify-end">
          <If
            when={failures() > 0}
            else={
              <If when={text.value() === undefined && slow()} else={
                <Text testID="chapter-words" class={`${type.meta} text-fg3`}>
                  本章 {groupDigits(props.chapter.words)} 字
                </Text>
              }>
                <Spinner size="sm" tint={token("fg3") as string} accessibilityLabel="正在打开" />
              </If>
            }
          >
            <View
              class="flex-row items-center gap-2"
              tooltip={tooltipBubble(failures() >= 3 ? "没存上，检查磁盘空间后重试" : "没存上，接着写会自动再试")}
            >
              <Text testID="unsaved" accessibilityLiveRegion="polite" class={`${type.meta} text-destructive`}>
                未保存
              </Text>
              <If when={failures() >= 3}>
                <Button variant="ghost" size="sm" testID="retry" onPress={retry} class="-my-1">
                  重试
                </Button>
              </If>
            </View>
          </If>
        </View>
      </View>
    </View>
  );
}
