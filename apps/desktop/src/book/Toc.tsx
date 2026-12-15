import type { Plan, PlanChapter, PlanVolume } from "@bunsho/contracts";
import { computed, effect, signal, Text, View, type ViewRef } from "nsh";
import { Button as Press, Input } from "nsh/base";
import { watch } from "../client.ts";
import { ChevronDown, ChevronRight, Icon, Plus } from "@/lib/ui/icons";
import { colors } from "@/lib/ui/theme";
import { chapterLabel, chapterRange, volumeLabel } from "./format.ts";

export interface TocProps {
  plan: Plan;
  current: string | undefined;
  onOpen: (chapter: string) => void;
  onNewChapter: (volume: string) => void;
  onNewVolume: () => void;
  onChapterMenu: (chapter: PlanChapter) => void;
  onVolumeMenu: (volume: PlanVolume) => void;
  /** The volume just made, whose title is typed in place. */
  naming: string | undefined;
  onNamed: (volume: string, title: string) => void;
}

/** A row that adds something: + 新章, + 新卷. */
function AddRow(props: { label: string; testID: string; onPress: () => void }) {
  return (
    <Press testID={props.testID} onPress={props.onPress} class="h-8 flex-row items-center gap-1.5 rounded-md px-2.5 hover:bg-sidebar-accent/60">
      <Icon icon={Plus} size={14} tint={colors.mutedForeground} />
      <Text class="text-[13px] text-muted-foreground">{props.label}</Text>
    </Press>
  );
}

/** One volume's chapters: each its label and two grey lines of its outline; a chapter without text is grey. */
function Chapters(props: { volume: PlanVolume; current: string | undefined; onOpen: (chapter: string) => void; onMenu: (chapter: PlanChapter) => void; onNew: () => void }) {
  const outlines = watch((c) => c.WatchOutlines({ volume: props.volume.id }));
  const byId = computed(() => new Map(outlines()?.map((o) => [o.id, o.outline])));
  const outlineOf = (id: string) => byId().get(id) ?? "";
  // The chapter being written scrolls into the sidebar: on opening the book, on a jump from search, and again once
  // the outlines arrive and make the rows above it taller.
  // Opening the book puts it mid-sidebar, the chapters to come below it; a click or a jump later moves the list only
  // as far as it must.
  const rows = new Map<string, ViewRef>();
  let shown: string | undefined;
  effect(() => {
    byId();
    const id = props.current;
    if (id === undefined) return;
    rows.get(id)?.reveal({ vertical: shown === undefined || shown === id ? "center" : "nearest", animated: false });
    shown = id;
  });
  return (
    <>
    <Each of={props.volume.chapters} key={(c) => c.id}>
      {(chapter) => (
        <Press
          testID={`toc-${chapter().id}`}
          ref={(node: ViewRef) => rows.set(chapter().id, node)}
          accessibilityLabel={chapterLabel(chapter())}
          onPress={() => props.onOpen(chapter().id)}
          onContextMenu={() => props.onMenu(chapter())}
          class={`mb-0.5 rounded-md px-2.5 py-2 hover:bg-sidebar-accent/60 ${props.current === chapter().id ? "bg-sidebar-accent" : ""}`}
        >
          <Text class={`text-[13px] font-medium ${chapter().words === 0 ? "text-muted-foreground" : "text-sidebar-foreground"}`}>
            {chapterLabel(chapter())}
          </Text>
          <If when={outlineOf(chapter().id)}>
            <Text class="mt-0.5 line-clamp-2 text-xs leading-[18px] text-muted-foreground">{outlineOf(chapter().id)}</Text>
          </If>
        </Press>
      )}
    </Each>
    <AddRow label="新章" testID="new-chapter" onPress={props.onNew} />
    </>
  );
}

/**
 * The table of contents: volumes fold, the one being written open; with one volume there is no volume header, only
 * its chapters.
 */
export function Toc(props: TocProps) {
  const currentVolume = computed(() => props.plan.volumes.find((v) => v.chapters.some((c) => c.id === props.current))?.id);
  // Volumes the writer opened or closed by hand; the rest follow the chapter being written.
  const toggled = signal<ReadonlyMap<string, boolean>>(new Map());
  const isOpen = (id: string) => toggled().get(id) ?? id === currentVolume();
  const toggle = (id: string) => toggled.update((m) => new Map(m).set(id, !isOpen(id)));
  // One volume shows no header: the book is a list of chapters until it has a second volume.
  const headers = () => props.plan.volumes.length > 1 || props.naming !== undefined;
  const name = signal("");
  const finishNaming = (volume: string) => {
    props.onNamed(volume, name());
    name.set("");
  };

  return (
    <View class="px-2">
      <Each of={props.plan.volumes} key={(v) => v.id}>
        {(volume) => (
          <View>
            <If when={headers()}>
              <If
                when={props.naming === volume().id}
                else={
                  <Press
                    testID={`volume-${volume().id}`}
                    onPress={() => toggle(volume().id)}
                    onContextMenu={() => props.onVolumeMenu(volume())}
                    class="h-8 flex-row items-center gap-1 rounded-md px-1.5 hover:bg-sidebar-accent/60"
                  >
                    <Icon icon={isOpen(volume().id) ? ChevronDown : ChevronRight} size={14} tint={colors.mutedForeground} />
                    <Text class={`flex-1 text-[13px] ${volume().chapters.length === 0 ? "text-muted-foreground" : "font-medium text-sidebar-foreground"}`}>
                      {volumeLabel(volume())}
                    </Text>
                    <Text class="text-xs tabular-nums text-muted-foreground">{chapterRange(volume())}</Text>
                  </Press>
                }
              >
                <View class="h-8 flex-row items-center gap-1 px-1.5">
                  <Icon icon={ChevronDown} size={14} tint={colors.mutedForeground} />
                  <Text class="text-[13px] font-medium text-sidebar-foreground">{volumeLabel({ ...volume(), title: "" })} · </Text>
                  <Input
                    testID="volume-name"
                    autoFocus
                    value={name()}
                    onChange={(e) => name.set(e.value)}
                    onSubmit={() => finishNaming(volume().id)}
                    onBlur={() => finishNaming(volume().id)}
                    class="flex-1 border-0 bg-transparent p-0 text-[13px] font-medium text-sidebar-foreground"
                  />
                </View>
              </If>
            </If>
            <If when={!headers() || isOpen(volume().id) || props.naming === volume().id}>
              <View class={headers() ? "pl-3" : ""}>
                <Chapters
                  volume={volume()}
                  current={props.current}
                  onOpen={props.onOpen}
                  onMenu={props.onChapterMenu}
                  onNew={() => props.onNewChapter(volume().id)}
                />
              </View>
            </If>
          </View>
        )}
      </Each>
      <AddRow label="新卷" testID="new-volume" onPress={props.onNewVolume} />
    </View>
  );
}
