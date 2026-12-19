import type { DiffSegment, PlanChapter, PlanVolume, Version } from "@bound/contracts";
import {
  cleanup,
  computed,
  effect,
  keymap,
  List,
  resource,
  Scroll,
  signal,
  Text,
  token,
  untracked,
  View,
  type ListRef,
  type ScrollRef,
  type ViewRef,
} from "nsh";
import { ListItem } from "@/components/ui/list-item";
import { call, watch } from "../client.ts";
import { Button } from "@/components/ui/button";
import { Separator } from "@/components/ui/separator";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { chapterEyebrow, dayLabel, deltaLabel, timeLabel } from "./format.ts";
import { paragraph, prose, type } from "../look.ts";
import { FindBar } from "./FindBar.tsx";
import { cut, findAll, pick, type Find, type Range } from "./find.ts";
import { markedParagraphs } from "./paragraphs.ts";
import type { Undo } from "../undo.ts";

export interface HistoryDialogProps {
  chapter: PlanChapter;
  volume: PlanVolume | undefined;
  multiVolume: boolean;
  onExit: () => void;
  /** Says what was restored, with 撤销. */
  toast: (text: string, undo: Undo) => void;
  find: Find;
}

/** A version's place in the list: its time, then whether it is the current one, who changed it (not the writer) and
 * the words it added. */
function VersionRow(props: {
  version: Version;
  current: boolean;
  selected: boolean;
  onSelect: () => void;
  ref: (node: ViewRef) => void;
}) {
  const by = () =>
    [props.current ? "当前" : "", props.version.author ?? "", deltaLabel(props.version.delta)]
      .filter((s) => s !== "")
      .join(" · ");
  return (
    <ListItem
      testID={`version-${props.version.id}`}
      material
      class="mb-0.5"
      current={props.selected}
      label={timeLabel(new Date(props.version.at))}
      end={by()}
      accessibilityLabel={`${timeLabel(new Date(props.version.at))}，${by()}`}
      onPress={props.onSelect}
      ref={props.ref}
    />
  );
}

/** The text of a version with what it changed marked: what it added underlined on a faint blue, what it took out
 * struck through and faint; ⌘F's hits over that, the current one as a selection (while ⌘F is open the added text keeps
 * only its underline). Read aloud, each change says what it is. `onPlaced` gets each paragraph's top. */
function Marked(props: {
  finding: boolean;
  paragraphs: ReadonlyArray<ReadonlyArray<DiffSegment>>;
  starts: ReadonlyArray<number>;
  hits: ReadonlyArray<Range>;
  current: Range | undefined;
  onPlaced: (paragraph: number, top: number) => void;
}) {
  // A hit's ground replaces the added text's: one span takes one ground.
  const look = (s: DiffSegment & { hit?: "hit" | "current" }) =>
    [
      s.hit === "current"
        ? "bg-sel"
        : s.hit === "hit"
          ? "bg-hl"
          : s.kind === "added" && !props.finding
            ? "bg-ins"
            : "",
      s.kind === "removed" ? "text-muted-foreground line-through" : "",
    ]
      .filter((c) => c !== "")
      .join(" ");
  const added = () =>
    ({
      textDecorationLine: "underline",
      textDecorationColor: token("primary-ink"),
      textUnderlineOffset: 5,
    }) as const;
  const spoken = (segments: ReadonlyArray<DiffSegment>) =>
    segments
      .map((s) =>
        s.kind === "added" ? `新增：${s.text}` : s.kind === "removed" ? `删除：${s.text}` : s.text,
      )
      .join("");
  return (
    <>
      {props.paragraphs.map((segments, i) => (
        <Text
          class={`${prose()} ${paragraph} text-foreground`}
          accessibilityLabel={spoken(segments)}
          onLayout={(e) => props.onPlaced(i, e.bounds.origin.y)}
        >
          {cut(segments, props.starts[i] ?? 0, props.hits, props.current).map((s) => (
            <Text class={look(s)} style={s.kind === "added" ? added() : undefined}>
              {s.text}
            </Text>
          ))}
        </Text>
      ))}
    </>
  );
}

/**
 * The chapter's history in a dialog over its text: a version, read-only (its words can be copied), with what it
 * changed marked, and the list of versions by day. 恢复此版本 puts it back (with 撤销); 关闭 or Esc leaves.
 */
export function HistoryDialog(props: HistoryDialogProps) {
  const doc = props.chapter.id;
  const versions = watch((c) => c.WatchVersions({ doc }));
  const chosen = signal<number | undefined>(undefined);
  // The version shown: the one chosen, else the one before the current (what the writer most likely wants back).
  const selected = () => {
    const list = versions() ?? [];
    return list.find((v) => v.id === chosen()) ?? list[1] ?? list[0];
  };
  const previous = () => {
    const list = versions() ?? [];
    const at = list.findIndex((v) => v.id === selected()?.id);
    return at === -1 ? undefined : list[at + 1];
  };
  const shown = resource(
    () => selected()?.id,
    async (id) => {
      const before = previous()?.id;
      const [title, outline, marks] = await Promise.all([
        call((c) => c.TextAt({ doc, part: "title", version: id })),
        call((c) => c.TextAt({ doc, part: "outline", version: id })),
        before === undefined
          ? call((c) => c.TextAt({ doc, part: "text", version: id })).then(
              (text): DiffSegment[] => [{ kind: "added", text }],
            )
          : call((c) => c.Compare({ doc, part: "text", from: before, to: id })),
      ]);
      return { title, outline, marks };
    },
  );
  // The keyboard starts on the version shown; ↑↓ go to the next newer or older one, the row taking the focus.
  let list: ListRef | undefined;
  const visible = new Set<string>();
  const rowsOf = new Map<number, ViewRef>();
  let focusOn: number | undefined = -1;
  const placeRow = (id: number) => (node: ViewRef) => {
    rowsOf.set(id, node);
    if (focusOn === id || (focusOn === -1 && id === selected()?.id)) {
      focusOn = undefined;
      queueMicrotask(() => node.focus());
    }
  };
  const step = (by: number) => {
    const list_ = versions() ?? [];
    const next = list_[list_.findIndex((v) => v.id === selected()?.id) + by];
    if (next === undefined) return;
    chosen.set(next.id);
    if (visible.has(`v:${next.id}`)) return rowsOf.get(next.id)?.focus();
    focusOn = next.id;
    list?.scrollToIndex({
      index: rows().findIndex((r) => r.key === `v:${next.id}`),
      viewPosition: by > 0 ? 1 : 0,
      animated: false,
    });
  };
  keymap.bind("up", () => step(-1), { when: "notEditing" });
  keymap.bind("down", () => step(1), { when: "notEditing" });

  // ⌘F over the version shown, struck text too: what is on the page is what is found.
  const find = props.find;
  const paragraphs = computed(() => markedParagraphs(shown()?.marks ?? []));
  const starts = computed(() => {
    let at = 0;
    return paragraphs().map((segments) => {
      const start = at;
      at += segments.reduce((n, s) => n + s.text.length, 0) + 1;
      return start;
    });
  });
  const hits = computed(() =>
    findAll(
      paragraphs()
        .map((segments) => segments.map((s) => s.text).join(""))
        .join("\n"),
      find.query(),
    ),
  );
  const at = signal<Range | undefined>(undefined);
  const current = () => hits().findIndex((h) => h.from === at()?.from && h.to === at()?.to);
  let page: ScrollRef | undefined;
  let offset = 0;
  let viewport = 0;
  let textTop = 0;
  const tops: number[] = [];
  const go = (hit: Range | undefined) => {
    at.set(hit);
    if (hit === undefined || page === undefined) return;
    const top = textTop + (tops[starts().findLastIndex((start) => start <= hit.from)] ?? 0);
    if (top < offset || top > offset + viewport - 80)
      page.scrollTo({ y: Math.max(0, top - viewport / 2), animated: false });
  };
  const finding = find.attach({
    selected: () => "",
    step: (by) => go(pick(hits(), at() ?? { from: 0, to: 0 }, by)),
  });
  cleanup(finding.detach);
  // A new word (or ⌘F) goes to its first hit from the current one; closing leaves the current one marked, for ⌘G.
  effect(() => {
    if (finding.opened() === 0) return;
    const found = hits();
    untracked(() => go(pick(found, at() ?? { from: 0, to: 0 }, 0)));
  });
  effect(() => {
    if (versions()?.length === 0) props.onExit();
  });

  const stamp = (v: Version) =>
    `${dayLabel(new Date(v.at), new Date())} ${timeLabel(new Date(v.at))}`;
  const restoring = signal(false);
  const restore = () => {
    const version = selected();
    const current = versions()?.[0];
    if (version === undefined || current === undefined || restoring()) return;
    restoring.set(true);
    void call((c) => c.RestoreVersion({ doc, version: version.id }))
      .then(() => {
        props.onExit();
        props.toast(`已恢复到${stamp(version)}的版本`, {
          what: "恢复版本",
          run: () => void call((c) => c.RestoreVersion({ doc, version: current.id })),
        });
      })
      .finally(() => restoring.set(false));
  };

  const days = () => {
    const groups: Array<{ day: string; versions: Version[] }> = [];
    const now = new Date();
    for (const version of versions() ?? []) {
      const day = dayLabel(new Date(version.at), now);
      const group = groups.at(-1);
      if (group?.day === day) group.versions.push(version);
      else groups.push({ day, versions: [version] });
    }
    return groups;
  };

  type Row = { key: string; day: string; first: boolean } | { key: string; version: Version };
  const rows = computed<Row[]>(() =>
    days().flatMap((group, i) => [
      { key: `d:${group.day}`, day: group.day, first: i === 0 } as Row,
      ...group.versions.map((version) => ({ key: `v:${version.id}`, version })),
    ]),
  );

  return (
    <Dialog open onOpenChange={(open) => !open && props.onExit()}>
      {/* Esc closes an open find bar first. */}
      <DialogContent
        testID="history"
        width={880}
        boxStyle={{ height: 640 }}
        scroll={false}
        closeOnEscape={finding.opened() === 0}
      >
        <DialogHeader>
          <DialogTitle>历史版本</DialogTitle>
          <DialogDescription>
            {chapterEyebrow(props.volume, props.chapter, props.multiVolume)}
          </DialogDescription>
        </DialogHeader>
        <View class="-mx-6 flex-1 flex-row border-y border-border">
          <View class="flex-1">
            <Scroll
              ref={(node: ScrollRef) => (page = node)}
              onLayout={(e) => (viewport = e.bounds.size.height)}
              onScroll={(e) => (offset = e.offset.y)}
              fadingEdgeLength={{ start: token("fade"), end: token("fade") }}
              class="flex-1"
              contentClass="px-6 pb-12 pt-5"
            >
              <If when={shown()}>
                {(v) => (
                  <>
                    <Text
                      class={`${type.heading} ${v().title ? "text-foreground" : "text-muted-foreground"}`}
                    >
                      {v().title || "无标题"}
                    </Text>
                    <If when={v().outline}>
                      <View class="mt-4">
                        <Text class={`mb-1 ${type.meta} text-muted-foreground`}>章纲</Text>
                        <Text class={`${type.ui} text-muted-foreground`}>{v().outline}</Text>
                        <Separator class="mt-5" />
                      </View>
                    </If>
                    <View selectable class="mt-6" onLayout={(e) => (textTop = e.bounds.origin.y)}>
                      <Marked
                        finding={finding.opened() > 0}
                        paragraphs={paragraphs()}
                        starts={starts()}
                        hits={
                          finding.opened() > 0
                            ? hits()
                            : hits().filter((h) => h === hits()[current()])
                        }
                        current={at()}
                        onPlaced={(i, top) => (tops[i] = top)}
                      />
                    </View>
                  </>
                )}
              </If>
            </Scroll>
            <If when={finding.opened() > 0}>
              <View style={{ pointerEvents: "box-none" }} class="absolute right-4 top-2">
                <FindBar find={find} at={current()} total={hits().length} onClose={() => {}} />
              </View>
            </If>
          </View>
          <List
            testID="versions"
            ref={(node: ListRef) => (list = node)}
            onViewableItemsChange={({ changed }) => {
              for (const t of changed) t.isViewable ? visible.add(t.key) : visible.delete(t.key);
            }}
            each={rows()}
            keyExtractor={(r) => r.key}
            fadingEdgeLength={{ start: token("fade") }}
            class="w-[248px] border-l border-border"
            contentClass="px-2 py-3"
          >
            {(row) => (
              <Each of={[row()]} key={(r) => r}>
                {(r) => {
                  const item = r();
                  if ("day" in item) {
                    return (
                      <Text
                        role="header"
                        class={`px-3 pb-1 ${item.first ? "pt-1" : "pt-4"} ${type.meta} text-muted-foreground`}
                      >
                        {item.day}
                      </Text>
                    );
                  }
                  return (
                    <VersionRow
                      version={item.version}
                      current={item.version.id === versions()?.[0]?.id}
                      selected={item.version.id === selected()?.id}
                      onSelect={() => chosen.set(item.version.id)}
                      ref={placeRow(item.version.id)}
                    />
                  );
                }}
              </Each>
            )}
          </List>
        </View>
        <DialogFooter>
          <Text class={`flex-1 ${type.ui} text-muted-foreground`}>
            {selected() === undefined ? "" : `${stamp(selected()!)} 的版本 · 只读，可以选中复制`}
          </Text>
          <Button variant="secondary" testID="history-exit" onPress={props.onExit}>
            关闭
          </Button>
          <Button
            testID="history-restore"
            disabled={selected() === undefined || selected()?.id === versions()?.[0]?.id}
            pending={restoring()}
            onPress={restore}
          >
            恢复此版本
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
