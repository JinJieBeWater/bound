import type { ChapterOutline, Plan, PlanChapter, PlanVolume } from "@bound/contracts";
import { computed, effect, List, type ListRef, signal, Text, token, untracked, View } from "nsh";
import { Input } from "nsh/base";
import { watch } from "../client.ts";
import { ListItem } from "@/components/ui/list-item";
import { ChevronDown, ChevronRight, Plus } from "@/components/icons";
import { Icon } from "@/lib/ui/icons";
import { animateLayout, sidebarGround, type } from "../look.ts";
import { chapterLabel, chapterRange, volumeLabel } from "./format.ts";
import { treeKeys } from "./treeKeys.ts";

export interface TocProps {
  plan: Plan;
  current: string | undefined;
  onOpen: (chapter: string) => void;
  onNewChapter: (volume: string) => void;
  onNewVolume: () => void;
  onChapterMenu: (chapter: PlanChapter) => void;
  onVolumeMenu: (volume: PlanVolume) => void;
  /** The keyboard came to a volume's row (its id) or left it (undefined): the menu bar's 章 menu acts on that volume. */
  onFocusVolume: (volume: string | undefined) => void;
  /** The keyboard comes back to 目录 (Esc from the search results): the current chapter's row takes the focus. */
  focusCurrent?: boolean;
  /** The volume just made, whose title is typed in place. */
  naming: string | undefined;
  onNamed: (volume: string, title: string) => void;
}

type Row =
  | { kind: "volume"; key: string; volume: PlanVolume }
  | { kind: "naming"; key: string; volume: PlanVolume }
  | { kind: "chapter"; key: string; chapter: PlanChapter; volume: string; indented: boolean }
  | { kind: "new-chapter"; key: string; volume: string }
  | { kind: "new-volume"; key: string };

/** Reads an open volume's outlines into the table's map while the volume shows. */
function Outlines(props: { volume: string; into: (volume: string, outlines: ReadonlyArray<ChapterOutline>) => void }) {
  const outlines = watch((c) => c.WatchOutlines({ volume: props.volume }));
  effect(() => {
    const list = outlines();
    if (list !== undefined) untracked(() => props.into(props.volume, list));
  });
  return <></>;
}

/**
 * The table of contents, one virtualized list: volumes fold (the one being written open) and stay at the top while
 * their chapters scroll under them; with one volume there is no volume row, only its chapters. A chapter shows its
 * label and a line of its outline; one not yet written is fainter and says 未写. 新卷 closes it.
 */
export function Toc(props: TocProps) {
  const currentVolume = computed(() => props.plan.volumes.find((v) => v.chapters.some((c) => c.id === props.current))?.id);
  // Volumes the writer opened or closed by hand; the rest follow the chapter being written.
  const toggled = signal<ReadonlyMap<string, boolean>>(new Map());
  const isOpen = (id: string) => toggled().get(id) ?? id === currentVolume();
  const toggle = (id: string) => {
    animateLayout();
    toggled.update((m) => new Map(m).set(id, !isOpen(id)));
  };
  // One volume shows no header: the book is a list of chapters until it has a second volume.
  const headers = () => props.plan.volumes.length > 1 || props.naming !== undefined;
  const shown = (v: PlanVolume) => !headers() || isOpen(v.id) || props.naming === v.id;

  const outlines = signal<ReadonlyMap<string, ReadonlyMap<string, string>>>(new Map());
  const keep = (volume: string, list: ReadonlyArray<ChapterOutline>) =>
    outlines.update((m) => new Map(m).set(volume, new Map(list.map((o) => [o.id, o.outline]))));
  const outlineOf = (volume: string, chapter: string) => outlines().get(volume)?.get(chapter) ?? "";

  const rows = computed<Row[]>(() => {
    const out: Row[] = [];
    for (const volume of props.plan.volumes) {
      if (headers()) out.push(props.naming === volume.id ? { kind: "naming", key: `n:${volume.id}`, volume } : { kind: "volume", key: `v:${volume.id}`, volume });
      if (!shown(volume)) continue;
      for (const chapter of volume.chapters) out.push({ kind: "chapter", key: chapter.id, chapter, volume: volume.id, indented: headers() });
      out.push({ kind: "new-chapter", key: `+:${volume.id}`, volume: volume.id });
    }
    out.push({ kind: "new-volume", key: "new-volume" });
    return out;
  });
  const sticky = computed(() => rows().flatMap((r, i) => (r.kind === "volume" ? [i] : [])));

  const name = signal("");
  const finishNaming = (volume: string) => {
    props.onNamed(volume, name());
    name.set("");
  };

  // The chapter being written scrolls into the sidebar: to its middle on opening the book, and later only when a jump
  // lands on a row out of sight.
  let list: ListRef | undefined;
  const visible = new Set<string>();
  let placed = false;
  effect(() => {
    const id = props.current;
    const index = rows().findIndex((r) => r.key === id);
    if (id === undefined || index < 0 || list === undefined) return;
    if (placed && visible.has(id)) return;
    list.scrollToIndex({ index, viewPosition: 0.5, animated: false });
    placed = true;
  });

  const keys = treeKeys({
    rows: () =>
      rows().map((r) =>
        r.kind === "volume"
          ? { key: r.key, open: isOpen(r.volume.id) }
          : r.kind === "chapter" || r.kind === "new-chapter"
            ? { key: r.key, parent: headers() ? `v:${r.volume}` : undefined }
            : { key: r.key, skip: r.kind === "naming" },
      ),
    toggle: (key) => toggle(key.slice(2)),
    list: () => list,
    visible,
  });

  if (untracked(() => props.focusCurrent) && props.current !== undefined) {
    const current = props.current;
    queueMicrotask(() => keys.focusRow(current));
  }

  return (
    <>
      <Each of={props.plan.volumes.filter(shown).map((v) => v.id)} key={(id) => id}>
        {(id) => <Outlines volume={id()} into={keep} />}
      </Each>
      <List
        testID="toc"
        onKeyDown={keys.onKeyDown}
        each={rows()}
        keyExtractor={(r) => r.key}
        stickyHeaderIndices={sticky()}
        ref={(node: ListRef) => (list = node)}
        onViewableItemsChange={({ changed }) => {
          for (const t of changed) t.isViewable ? visible.add(t.key) : visible.delete(t.key);
        }}
        fadingEdgeLength={{ start: token("fade") }}
        class="flex-1"
        contentClass="px-2 pb-4"
      >
        {(row) => (
          // A recycled cell takes another row: build its content again for each row it shows, but keep it (and the
          // keyboard's focus in it) while the same row only changes.
          <Each of={[row()]} key={(r) => r.key}>
            {(r) => renderRow(r)}
          </Each>
        )}
      </List>
    </>
  );

  function renderRow(row: () => Row) {
    const kind = untracked(row).kind;
    if (kind === "volume") {
      const r = () => row() as Extract<Row, { kind: "volume" }>;
      return (
        <View class={`${sidebarGround()} pb-0.5`}>
          <ListItem
            testID={`volume-${r().volume.id}`}
            material
            tone="heading"
            icon={ChevronRight}
            label={volumeLabel(r().volume)}
            end={chapterRange(r().volume)}
            expanded={isOpen(r().volume.id)}
            onPress={() => toggle(r().volume.id)}
            onContextMenu={() => props.onVolumeMenu(r().volume)}
            ref={keys.ref(r().key)}
            onFocus={() => {
              keys.focus(r().key)();
              props.onFocusVolume(r().volume.id);
            }}
            onBlur={() => props.onFocusVolume(undefined)}
          />
        </View>
      );
    }
    if (kind === "naming") {
      const r = () => row() as Extract<Row, { kind: "naming" }>;
      return (
        <View class="mb-0.5 min-h-(--h-row) flex-row items-center gap-1 rounded-md px-3 py-2">
          <View class="w-4 items-center">
            <Icon icon={ChevronDown} size={14} tint={token("fg3")} />
          </View>
          <Text class={`${type.ui} font-semibold text-foreground`}>{volumeLabel({ ...r().volume, title: "" })} · </Text>
          <Input
            testID="volume-name"
            accessibilityLabel="卷名"
            autoFocus
            value={name()}
            onChange={(e) => name.set(e.value)}
            onSubmit={() => finishNaming(r().volume.id)}
            onBlur={() => finishNaming(r().volume.id)}
            class={`flex-1 border-0 bg-transparent p-0 ${type.ui} font-semibold text-foreground`}
          />
        </View>
      );
    }
    if (kind === "chapter") {
      const r = () => row() as Extract<Row, { kind: "chapter" }>;
      const todo = () => r().chapter.words === 0;
      return (
        <ListItem
          testID={`toc-${r().chapter.id}`}
          material
          class="mb-0.5"
          indent={r().indented ? 1 : 0}
          current={props.current === r().chapter.id}
          tone={todo() ? "quiet" : "default"}
          label={chapterLabel(r().chapter)}
          detail={outlineOf(r().volume, r().chapter.id) || undefined}
          end={todo() ? "未写" : undefined}
          accessibilityLabel={todo() ? `${chapterLabel(r().chapter)}，未写` : chapterLabel(r().chapter)}
          onPress={() => props.onOpen(r().chapter.id)}
          onContextMenu={() => props.onChapterMenu(r().chapter)}
          ref={keys.ref(r().key)}
          onFocus={keys.focus(r().key)}
        />
      );
    }
    if (kind === "new-chapter") {
      const r = () => row() as Extract<Row, { kind: "new-chapter" }>;
      return (
        <ListItem
          testID="new-chapter"
          material
          tone="quiet"
          icon={Plus}
          label="新建章节"
          onPress={() => props.onNewChapter(r().volume)}
          ref={keys.ref(r().key)}
          onFocus={keys.focus(r().key)}
        />
      );
    }
    const r = row;
    return (
      <ListItem testID="new-volume" material tone="quiet" icon={Plus} label="新建卷" onPress={props.onNewVolume} ref={keys.ref(r().key)} onFocus={keys.focus(r().key)} />
    );
  }
}
