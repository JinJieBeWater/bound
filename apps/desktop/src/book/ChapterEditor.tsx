import type { LoreEntry, PlanChapter, PlanVolume, TextPart } from "@bound/contracts";
import {
  cleanup,
  effect,
  keymap,
  Scroll,
  signal,
  Text,
  token,
  untracked,
  View,
  type Bounds,
  type ScrollRef,
} from "nsh";
import { Button } from "@/components/ui/button";
import { Separator } from "@/components/ui/separator";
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
import { chapterEyebrow, chapterLabel, groupDigits } from "./format.ts";
import { docOf, offsetOf, positionOf, schema, textOf } from "./paragraphs.ts";
import { column, columnMax, columnWidth, paragraph, prose, type } from "../look.ts";
import { TopBar } from "./TopBar.tsx";
import { FindBar } from "./FindBar.tsx";
import { pick, type Find, type Range } from "./find.ts";
import { SelectionBar } from "./SelectionBar.tsx";
import { TextSync } from "./textSync.ts";
import { Presence } from "../Presence.tsx";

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
        (base, next) =>
          call((c) => c.ApplyChange({ doc, part, base, text: next })).then((r) => r.text),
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
  volume: PlanVolume | undefined;
  multiVolume: boolean;
  prevChapter: PlanChapter | undefined;
  nextChapter: PlanChapter | undefined;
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
  /** Main area width in points, and whether it fits the right-hand margin outline beside prose. */
  mainWidth: number;
  wide: boolean;
  /** Unified outline state: wide shows the right-hand margin note, narrow flips the page to the outline editor. */
  outlineOpen: boolean;
  onCloseOutline: () => void;
}

const MARGIN_W = 216;
const MARGIN_GAP = 48;
const SIDE_PAD = 24;

const boxOf = (coords: unknown): Bounds | undefined => {
  if (coords === null || typeof coords !== "object") return undefined;
  const { x, y, width, height } = coords as { x: number; y: number; width: number; height: number };
  return { origin: { x, y }, size: { width, height } };
};

/** Read-only outline snippet of an adjacent chapter shown for continuity in the narrow outline view. */
function NeighborOutline(props: { label: string; chapter: PlanChapter }) {
  const text = watch((c) => c.WatchDocument({ doc: props.chapter.id, part: "outline" }));
  return (
    <If when={(text() ?? "").trim()}>
      {(body) => (
        <View>
          <Text class={`mb-1 ${type.meta} text-muted-foreground`}>
            {props.label} · {chapterLabel(props.chapter)}
          </Text>
          <Text class={`${type.ui} text-muted-foreground`}>{body()}</Text>
        </View>
      )}
    </If>
  );
}

/** Narrow-screen full-canvas outline editor: Esc returns directly to prose at the preserved scroll and caret. */
function NarrowOutlinePage(props: {
  eyebrow: string;
  title: string;
  outline: ReturnType<typeof useText>;
  prevChapter: PlanChapter | undefined;
  nextChapter: PlanChapter | undefined;
  onClose: () => void;
}) {
  keymap.bind("escape", props.onClose, { overFocused: true, when: "always" });
  return (
    <Scroll
      fadingEdgeLength={{ start: token("fade"), end: token("fade") }}
      class="flex-1"
      contentClass="items-center px-6"
    >
      <View testID="outline-page" class={`${column()} pb-24`}>
        <Text class={`mb-1.5 ${type.meta} text-muted-foreground`}>{props.eyebrow} · 章纲</Text>
        <Text
          class={`${type.heading} ${props.title ? "text-foreground" : "text-muted-foreground"}`}
        >
          {props.title || "无标题"}
        </Text>
        <Input
          testID="chapter-outline"
          multiline
          autoFocus
          value={props.outline.value() ?? ""}
          placeholder="写下本章的剧情走向、关键冲突与转折…"
          accessibilityLabel="章纲"
          onChange={(e) => props.outline.edit(e.value)}
          class={`mt-6 min-h-[160px] border-0 bg-transparent p-0 ${type.ui} leading-7 text-foreground placeholder:text-muted-foreground`}
        />
        <If when={props.prevChapter || props.nextChapter}>
          <View class="mt-8 gap-4">
            <Separator />
            <If when={props.prevChapter}>
              {(ch) => <NeighborOutline label="上一章" chapter={ch()} />}
            </If>
            <If when={props.nextChapter}>
              {(ch) => <NeighborOutline label="下一章" chapter={ch()} />}
            </If>
          </View>
        </If>
      </View>
    </Scroll>
  );
}

/** The chapter as the writer writes it: eyebrow + title, prose, and the unified margin/narrow outline. */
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

  const narrowOutline = () => !props.wide && props.outlineOpen;
  const wideMargin = () => props.wide && props.outlineOpen;
  const spreadLayout = () => {
    const avail = Math.max(0, props.mainWidth - SIDE_PAD * 2);
    const proseW = Math.min(columnMax(), Math.max(480, avail - MARGIN_W - MARGIN_GAP));
    const spreadW = proseW + MARGIN_GAP + MARGIN_W;
    const right = Math.max(SIDE_PAD, Math.round((props.mainWidth - spreadW) / 2));
    return { proseW, spreadW, right };
  };
  const eyebrow = () => chapterEyebrow(props.volume, props.chapter, props.multiVolume);

  // The text is paragraphs in a RichEditor as tall as they are, inside the page's scroll with the title: the page,
  // not the editor, scrolls, to keep the caret in sight as the writer types and to bring a search hit to the middle.
  let page: ScrollRef | undefined;
  let offset = 0;
  let savedOffset: number | undefined;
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

  // Preserve the prose scroll position across narrow outline flips.
  let wasNarrowOutline = untracked(narrowOutline);
  effect(() => {
    const now = narrowOutline();
    if (now && !wasNarrowOutline) {
      savedOffset = offset;
      editor?.dispose();
      editor = undefined;
      placed = false;
    }
    wasNarrowOutline = now;
  });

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
  // Once the text is laid out, restore a flip's scroll position or bring the opening caret into sight, mid-page.
  let placed = false;
  const place = () => {
    if (placed || editor === undefined || viewport === 0) return;
    if (savedOffset !== undefined) {
      placed = true;
      const target = savedOffset;
      savedOffset = undefined;
      scrollTo(target);
      return;
    }
    const caret = boxOf(editor.coordsAtPos(positionOf(shown, props.caret ?? 0)));
    if (caret === undefined) return;
    placed = true;
    const top = textTop + caret.origin.y;
    if (top + caret.size.height > viewport - 80) scrollTo(top - viewport / 2);
  };

  // ⌘F: every hit of the word on the faint highlight, the current one selected and brought into sight.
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
    if (top < offset || top + box.size.height > offset + viewport - 80)
      scrollTo(top - viewport / 2);
  };
  const finding = find.attach({
    selected,
    // With the bar closed (⌘G) the hits are found for the step alone and not left on the page.
    step: (by) => {
      if (finding.opened() > 0) return go(pick(hits(), selectionNow(), by));
      go(pick(searchFor(find.query()), selectionNow(), by));
      searchFor("");
    },
  });
  cleanup(finding.detach);
  effect(() => {
    const open = finding.opened() > 0;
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
      <TopBar>
        <If when={finding.opened() > 0}>
          <View class={`${columnWidth()} flex-row justify-end pt-1`}>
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
      </TopBar>
      <If
        when={narrowOutline()}
        else={
          <View class="relative flex-1">
            <Scroll
              ref={(node: ScrollRef) => (page = node)}
              onLayout={(e) => (viewport = e.bounds.size.height)}
              onScroll={(e) => (offset = e.offset.y)}
              fadingEdgeLength={{ start: token("fade"), end: token("fade") }}
              class="flex-1"
              contentClass="items-center px-6"
            >
              <View
                class={wideMargin() ? "" : columnWidth()}
                style={wideMargin() ? { width: spreadLayout().spreadW } : undefined}
              >
                <View
                  class="pb-24 pt-(--page-inset)"
                  style={wideMargin() ? { width: spreadLayout().proseW } : undefined}
                >
                  <Text
                    testID="chapter-eyebrow"
                    class={`mb-1.5 ${type.meta} text-muted-foreground`}
                  >
                    {eyebrow()}
                  </Text>
                  <Input
                    testID="chapter-title"
                    value={title.value() ?? ""}
                    placeholder="无标题"
                    accessibilityLabel="章名"
                    onChange={(e) => title.edit(e.value)}
                    class={`mb-7 border-0 bg-transparent p-0 ${type.heading} text-foreground placeholder:text-muted-foreground`}
                  />
                  <If when={text.value() !== undefined}>
                    <RichEditor
                      testID="chapter-text"
                      accessibilityLabel="正文"
                      placeholder="开始写作…"
                      editor={editor ?? open(untracked(() => text.value()) ?? "")}
                      autoFocus
                      classes={{
                        content: "p-0",
                        caret: "bg-primary-ink",
                        selection: "bg-sel",
                        placeholder: "text-muted-foreground",
                        nodes: { paragraph: `${prose()} ${paragraph} text-foreground` },
                      }}
                      onChange={() => {
                        if (editor === undefined) return;
                        typed = true;
                        barHidden.set(true);
                        shown = textOf(editor.doc);
                        text.edit(shown);
                        if (finding.opened() > 0) hits.set(editor.getMatchHighlights());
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
                            ? {
                                origin: first.origin,
                                size: {
                                  width: Math.max(1, last.origin.x - first.origin.x),
                                  height: last.origin.y + last.size.height - first.origin.y,
                                },
                              }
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
              </View>
            </Scroll>
            {/* Tufte-style margin outline on the same paper surface: sticky as prose scrolls, zero box or border. */}
            <If when={wideMargin()}>
              <View
                testID="outline-margin"
                style={{
                  position: "absolute",
                  top: token("page-inset"),
                  right: spreadLayout().right,
                  width: MARGIN_W,
                }}
              >
                <Text class={`mb-2 ${type.meta} text-muted-foreground`}>章纲</Text>
                <Input
                  testID="chapter-outline"
                  multiline
                  value={outline.value() ?? ""}
                  placeholder="写几句章纲…"
                  accessibilityLabel="章纲"
                  onChange={(e) => outline.edit(e.value)}
                  class={`max-h-[420px] border-0 bg-transparent p-0 ${type.ui} text-foreground placeholder:text-muted-foreground`}
                />
              </View>
            </If>
          </View>
        }
      >
        <NarrowOutlinePage
          eyebrow={eyebrow()}
          title={title.value() ?? ""}
          outline={outline}
          prevChapter={props.prevChapter}
          nextChapter={props.nextChapter}
          onClose={props.onCloseOutline}
        />
      </If>
      <Presence
        when={
          !narrowOutline() &&
          !props.covered &&
          finding.opened() === 0 &&
          !barHidden() &&
          !composing() &&
          selected() !== ""
            ? selectionBox()
            : undefined
        }
        enter={{ scale: 0.98 }}
      >
        {(anchor, fade) => (
          <SelectionBar
            motion={fade}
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
      </Presence>
      {/* Borderless status strip aligned to the prose/spread edge: word count, or save error + retry. */}
      <View class="h-8 items-center px-6">
        <View
          class={wideMargin() ? "flex-row justify-end" : `${columnWidth()} flex-row justify-end`}
          style={wideMargin() ? { width: spreadLayout().spreadW } : undefined}
        >
          <If
            when={failures() > 0}
            else={
              <If
                when={narrowOutline()}
                else={
                  <If
                    when={text.value() === undefined && slow()}
                    else={
                      <Text testID="chapter-words" class={`${type.meta} text-muted-foreground`}>
                        当前 {groupDigits(props.chapter.words)} 字
                      </Text>
                    }
                  >
                    <Spinner
                      size="sm"
                      tint={token("muted-foreground") as string}
                      accessibilityLabel="正在打开"
                    />
                  </If>
                }
              >
                <Text class={`${type.meta} text-muted-foreground`}>按 ⌘\ 或 Esc 回到正文</Text>
              </If>
            }
          >
            <View
              class="flex-row items-center gap-2"
              tooltip={tooltipBubble(
                failures() >= 3 ? "保存失败，请检查磁盘空间后重试" : "保存失败，稍后将自动重试",
              )}
            >
              <Text
                testID="unsaved"
                accessibilityLiveRegion="polite"
                class={`${type.meta} text-destructive`}
              >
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
