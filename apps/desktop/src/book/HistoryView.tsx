import type { DiffSegment, PlanChapter, Version } from "@bunsho/contracts";
import { effect, keymap, resource, Scroll, signal, Text, View } from "nsh";
import { Button as Press } from "nsh/base";
import { call, watch } from "../client.ts";
import { Button } from "../ui/button.tsx";
import { Icon } from "../ui/icon.tsx";
import type { ToastMessage } from "../ui/toast.tsx";
import { chapterLabel, chineseNumber, dayLabel, deltaLabel, timeLabel } from "./format.ts";

export interface HistoryViewProps {
  chapter: PlanChapter;
  onExit: () => void;
  toast: (message: ToastMessage) => void;
}

/** A version's place in the list: its day and time, who changed it (not the writer) and the words it added. */
function VersionRow(props: { version: Version; current: boolean; selected: boolean; onSelect: () => void }) {
  const by = () =>
    [props.current ? "当前" : "", props.version.author ?? "", deltaLabel(props.version.delta)].filter((s) => s !== "").join(" · ");
  return (
    <Press
      testID={`version-${props.version.id}`}
      onPress={props.onSelect}
      class={`mx-2 mb-px flex-row items-baseline gap-2.5 rounded-md px-2.5 py-[7px] hover:bg-accent/60 ${props.selected ? "bg-accent" : ""}`}
    >
      <Text class={`text-[13px] tabular-nums ${props.current && !props.selected ? "text-muted-foreground" : "text-foreground"} ${props.selected ? "font-medium" : ""}`}>
        {timeLabel(new Date(props.version.at))}
      </Text>
      <View class="flex-1" />
      <Text class="text-xs text-muted-foreground">{by()}</Text>
    </Press>
  );
}

/** The text of a version with what it changed marked: what it added on a tint, what it took out struck through. */
function Marked(props: { segments: ReadonlyArray<DiffSegment> }) {
  return (
    <Text class="text-base leading-[30px] text-foreground">
      {props.segments.map((s) =>
        s.kind === "same" ? (
          <Text>{s.text}</Text>
        ) : s.kind === "added" ? (
          <Text class="rounded-sm bg-primary/10">{s.text}</Text>
        ) : (
          <Text class="text-muted-foreground line-through">{s.text}</Text>
        ),
      )}
    </Text>
  );
}

/**
 * The chapter's history in place of its text: a version, read-only, with what it changed marked, and the list of
 * versions by day. 恢复这一版 puts it back (with 撤销); 回到正文 or Esc leaves.
 */
export function HistoryView(props: HistoryViewProps) {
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
          ? call((c) => c.TextAt({ doc, part: "text", version: id })).then((text): DiffSegment[] => [{ kind: "added", text }])
          : call((c) => c.Compare({ doc, part: "text", from: before, to: id })),
      ]);
      return { title, outline, marks };
    },
  );
  keymap.bind("escape", () => props.onExit());
  effect(() => {
    if (versions()?.length === 0) props.onExit();
  });

  const restore = () => {
    const version = selected();
    const current = versions()?.[0];
    if (version === undefined || current === undefined) return;
    const when = `${dayLabel(new Date(version.at), new Date())} ${timeLabel(new Date(version.at))}`;
    void call((c) => c.RestoreVersion({ doc, version: version.id })).then(() => {
      props.onExit();
      props.toast({
        text: `已恢复到${when}的版本`,
        action: { label: "撤销", run: () => void call((c) => c.RestoreVersion({ doc, version: current.id })) },
      });
    });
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

  return (
    <View testID="history" class="flex-1 flex-row">
      <View class="flex-1">
        <View desktop={{ windowDrag: true }} class="h-11 flex-row items-center gap-2 px-4">
          <Button variant="ghost" size="sm" onPress={props.onExit} testID="history-exit">
            <View class="flex-row items-center gap-1">
              <Icon name="chevron-left" size={16} />
              <Text class="text-sm text-muted-foreground">回到正文</Text>
            </View>
          </Button>
          <View class="flex-1" />
          <If when={selected()}>
            {(v) => (
              <Text class="text-xs text-muted-foreground">
                {dayLabel(new Date(v().at), new Date())} {timeLabel(new Date(v().at))} · 只读
              </Text>
            )}
          </If>
          <Button size="sm" testID="history-restore" disabled={selected() === undefined || selected()?.id === versions()?.[0]?.id} onPress={restore}>
            恢复这一版
          </Button>
        </View>
        <Scroll class="flex-1" contentClass="items-center">
          <View class="w-[600px] pb-24 pt-1">
            <If when={shown()}>
              {(v) => (
                <>
                  <Text class="mb-2 text-2xl font-semibold text-foreground">
                    {chapterLabel({ number: props.chapter.number, title: v().title })}
                  </Text>
                  <If when={v().outline}>
                    <Text class="mb-8 text-[13px] leading-5 text-muted-foreground">{v().outline}</Text>
                  </If>
                  <Marked segments={v().marks} />
                </>
              )}
            </If>
          </View>
        </Scroll>
      </View>
      <View class="w-[260px] border-l border-border bg-sidebar">
        <View desktop={{ windowDrag: true }} class="h-11 justify-center px-4">
          <Text class="text-[13px] font-semibold text-sidebar-foreground">
            {props.chapter.number === null ? "番外" : `第${chineseNumber(props.chapter.number)}章`} 的历史
          </Text>
        </View>
        <Scroll class="flex-1">
          {days().map((group) => (
            <View>
              <Text class="px-[18px] pb-1.5 pt-3.5 text-xs text-muted-foreground">{group.day}</Text>
              {group.versions.map((version) => (
                <VersionRow
                  version={version}
                  current={version.id === versions()?.[0]?.id}
                  selected={version.id === selected()?.id}
                  onSelect={() => chosen.set(version.id)}
                />
              ))}
            </View>
          ))}
        </Scroll>
      </View>
    </View>
  );
}
