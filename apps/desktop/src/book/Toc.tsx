import type { ChapterOutline, Plan, PlanChapter, PlanVolume } from "@bunsho/contracts";
import { computed, effect, List, type ListRef, signal, Text, token, untracked, View } from "nsh";
import { Input } from "nsh/base";
import { watch } from "../client.ts";
import { ListItem } from "@/components/ui/list-item";
import { ChevronDown, ChevronRight, Icon, Plus } from "@/lib/ui/icons";
import { type } from "../look.ts";
import { chapterLabel, chapterRange, volumeLabel } from "./format.ts";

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
  const toggle = (id: string) => toggled.update((m) => new Map(m).set(id, !isOpen(id)));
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
      if (headers()) out.push({ kind: props.naming === volume.id ? "naming" : "volume", key: `v:${volume.id}`, volume });
      if (!shown(volume)) continue;
      for (const chapter of volume.chapters) out.push({ kind: "chapter", key: chapter.id, chapter, volume: volume.id, indented: headers() });
      out.push({ kind: "new-chapter", key: `n:${volume.id}`, volume: volume.id });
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

  return (
    <>
      <Each of={props.plan.volumes.filter(shown).map((v) => v.id)} key={(id) => id}>
        {(id) => <Outlines volume={id()} into={keep} />}
      </Each>
      <List
        testID="toc"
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
          // A recycled cell takes another row: build its content again for each row it shows.
          <Each of={[row()]} key={(r) => r}>
            {(r) => renderRow(r())}
          </Each>
        )}
      </List>
    </>
  );

  function renderRow(r: Row) {
    if (r.kind === "volume") {
      return (
        <View class="bg-sidebar pb-0.5">
          <ListItem
            testID={`volume-${r.volume.id}`}
            material
            tone="heading"
            icon={isOpen(r.volume.id) ? ChevronDown : ChevronRight}
            label={volumeLabel(r.volume)}
            end={chapterRange(r.volume)}
            expanded={isOpen(r.volume.id)}
            onPress={() => toggle(r.volume.id)}
            onContextMenu={() => props.onVolumeMenu(r.volume)}
            onFocus={() => props.onFocusVolume(r.volume.id)}
            onBlur={() => props.onFocusVolume(undefined)}
          />
        </View>
      );
    }
    if (r.kind === "naming") {
      return (
        <View class="mb-0.5 min-h-(--h-row) flex-row items-center gap-1 rounded-md px-3 py-2">
          <View class="w-4 items-center">
            <Icon icon={ChevronDown} size={14} tint={token("fg3")} />
          </View>
          <Text class={`${type.ui} font-semibold text-foreground`}>{volumeLabel({ ...r.volume, title: "" })} · </Text>
          <Input
            testID="volume-name"
            accessibilityLabel="卷名"
            autoFocus
            value={name()}
            onChange={(e) => name.set(e.value)}
            onSubmit={() => finishNaming(r.volume.id)}
            onBlur={() => finishNaming(r.volume.id)}
            class={`flex-1 border-0 bg-transparent p-0 ${type.ui} font-semibold text-foreground`}
          />
        </View>
      );
    }
    if (r.kind === "chapter") {
      const todo = r.chapter.words === 0;
      return (
        <ListItem
          testID={`toc-${r.chapter.id}`}
          material
          class="mb-0.5"
          indent={r.indented ? 1 : 0}
          current={props.current === r.chapter.id}
          tone={todo ? "quiet" : "default"}
          label={chapterLabel(r.chapter)}
          detail={outlineOf(r.volume, r.chapter.id) || undefined}
          end={todo ? "未写" : undefined}
          accessibilityLabel={todo ? `${chapterLabel(r.chapter)}，未写` : chapterLabel(r.chapter)}
          onPress={() => props.onOpen(r.chapter.id)}
          onContextMenu={() => props.onChapterMenu(r.chapter)}
        />
      );
    }
    if (r.kind === "new-chapter") {
      return <ListItem testID="new-chapter" material tone="quiet" icon={Plus} label="新章" onPress={() => props.onNewChapter(r.volume)} />;
    }
    return <ListItem testID="new-volume" material tone="quiet" icon={Plus} label="新卷" onPress={props.onNewVolume} />;
  }
}
