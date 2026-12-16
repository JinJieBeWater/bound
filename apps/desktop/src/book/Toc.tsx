import type { Plan, PlanChapter, PlanVolume } from "@bunsho/contracts";
import { computed, effect, signal, Text, token, View, type ViewRef } from "nsh";
import { Button as Press, Input } from "nsh/base";
import { watch } from "../client.ts";
import { ChevronDown, ChevronRight, Icon, Plus } from "@/lib/ui/icons";
import { row, type } from "../look.ts";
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
    <Press testID={props.testID} onPress={props.onPress} class={row()}>
      <Icon icon={Plus} size={14} tint={token("fg3")} />
      <Text class={`${type.ui} text-fg3`}>{props.label}</Text>
    </Press>
  );
}

/**
 * One volume's chapters: each its label and a line of its outline, cut short; a chapter without text a shade fainter.
 * Under a volume header the text lines up with the volume's name.
 */
function Chapters(props: {
  volume: PlanVolume;
  current: string | undefined;
  indented: boolean;
  onOpen: (chapter: string) => void;
  onMenu: (chapter: PlanChapter) => void;
  onNew: () => void;
}) {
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
        {(chapter) => {
          const current = () => props.current === chapter().id;
          const todo = () => chapter().words === 0;
          return (
            <Press
              testID={`toc-${chapter().id}`}
              ref={(node: ViewRef) => rows.set(chapter().id, node)}
              accessibilityLabel={chapterLabel(chapter())}
              onPress={() => props.onOpen(chapter().id)}
              onContextMenu={() => props.onMenu(chapter())}
              class={`mb-0.5 justify-center rounded-md py-2 pr-3 ${props.indented ? "pl-8" : "pl-3"} ${current() ? "bg-accent" : "hover:bg-hover"}`}
            >
              <Text class={`line-clamp-1 ${type.ui} ${todo() ? "text-muted-foreground" : "text-foreground"}`}>{chapterLabel(chapter())}</Text>
              <If when={outlineOf(chapter().id)}>
                <Text class={`line-clamp-1 ${type.ui} ${todo() ? "text-fg3" : "text-muted-foreground"}`}>{outlineOf(chapter().id)}</Text>
              </If>
            </Press>
          );
        }}
      </Each>
      <AddRow label="新章" testID="new-chapter" onPress={props.onNew} />
    </>
  );
}

/**
 * The table of contents: volumes fold, the one being written open; with one volume there is no volume header, only
 * its chapters. 新卷 closes it.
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
    <View>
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
                    class={`${row()} mb-0.5`}
                  >
                    <Icon icon={isOpen(volume().id) ? ChevronDown : ChevronRight} size={14} tint={token("fg3")} />
                    <Text class={`line-clamp-1 min-w-0 flex-1 ${type.ui} font-semibold text-foreground`}>{volumeLabel(volume())}</Text>
                    <Text class={`${type.meta} text-fg3`}>{chapterRange(volume())}</Text>
                  </Press>
                }
              >
                <View class={`${row()} mb-0.5`}>
                  <Icon icon={ChevronDown} size={14} tint={token("fg3")} />
                  <Text class={`${type.ui} font-semibold text-foreground`}>{volumeLabel({ ...volume(), title: "" })} · </Text>
                  <Input
                    testID="volume-name"
                    autoFocus
                    value={name()}
                    onChange={(e) => name.set(e.value)}
                    onSubmit={() => finishNaming(volume().id)}
                    onBlur={() => finishNaming(volume().id)}
                    class={`flex-1 border-0 bg-transparent p-0 ${type.ui} font-semibold text-foreground`}
                  />
                </View>
              </If>
            </If>
            <If when={!headers() || isOpen(volume().id) || props.naming === volume().id}>
              <Chapters
                volume={volume()}
                current={props.current}
                indented={headers()}
                onOpen={props.onOpen}
                onMenu={props.onChapterMenu}
                onNew={() => props.onNewChapter(volume().id)}
              />
            </If>
          </View>
        )}
      </Each>
      <AddRow label="新卷" testID="new-volume" onPress={props.onNewVolume} />
    </View>
  );
}
