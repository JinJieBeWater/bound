import type { Plan, PlanVolume } from "@bunsho/contracts";
import { computed, signal, Text, View } from "nsh";
import { Button as Press } from "nsh/base";
import { watch } from "../client.ts";
import { Icon } from "../ui/icon.tsx";
import { chapterLabel, chapterRange, volumeLabel } from "./format.ts";

export interface TocProps {
  plan: Plan;
  current: string | undefined;
  onOpen: (chapter: string) => void;
}

/** One volume's chapters: each its label and two grey lines of its outline; a chapter without text is grey. */
function Chapters(props: { volume: PlanVolume; current: string | undefined; onOpen: (chapter: string) => void }) {
  const outlines = watch((c) => c.WatchOutlines({ volume: props.volume.id }));
  const outlineOf = (id: string) => outlines()?.find((o) => o.id === id)?.outline ?? "";
  return (
    <Each of={props.volume.chapters} key={(c) => c.id}>
      {(chapter) => (
        <Press
          testID={`toc-${chapter().id}`}
          onPress={() => props.onOpen(chapter().id)}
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

  return (
    <View class="px-2">
      <If when={props.plan.volumes.length === 1} else={null}>
        <Chapters volume={props.plan.volumes[0]!} current={props.current} onOpen={props.onOpen} />
      </If>
      <If when={props.plan.volumes.length > 1}>
        <Each of={props.plan.volumes} key={(v) => v.id}>
          {(volume) => (
            <View>
              <Press testID={`volume-${volume().id}`} onPress={() => toggle(volume().id)} class="h-8 flex-row items-center gap-1 rounded-md px-1.5 hover:bg-sidebar-accent/60">
                <Icon name={isOpen(volume().id) ? "chevron-down" : "chevron-right"} size={14} />
                <Text class={`flex-1 text-[13px] ${volume().chapters.length === 0 ? "text-muted-foreground" : "font-medium text-sidebar-foreground"}`}>
                  {volumeLabel(volume())}
                </Text>
                <Text class="text-xs tabular-nums text-muted-foreground">{chapterRange(volume())}</Text>
              </Press>
              <If when={isOpen(volume().id)}>
                <View class="pl-3">
                  <Chapters volume={volume()} current={props.current} onOpen={props.onOpen} />
                </View>
              </If>
            </View>
          )}
        </Each>
      </If>
    </View>
  );
}
