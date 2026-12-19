import type { Plan, Trash } from "@bound/contracts";
import { computed, List, resource, signal, Text, token, View, type ViewRef } from "nsh";
import { call } from "../client.ts";
import { Button } from "@/components/ui/button";
import { ChevronLeft } from "@/components/icons";
import { column, columnWidth, type } from "../look.ts";
import { TopBar } from "./TopBar.tsx";
import { deletedLabel, volumeLabel } from "./format.ts";

function Row(props: {
  id: string;
  title: string;
  detail: string;
  onRestore: () => void;
  ref: (node: ViewRef) => void;
}) {
  return (
    <View
      class="flex-row items-center gap-4 py-2"
      accessibilityLabel={`${props.title || "未命名"}，${props.detail}`}
    >
      <View class="flex-1">
        <Text class={`${type.ui} text-foreground`}>{props.title || "未命名"}</Text>
        <Text class={`mt-0.5 ${type.meta} text-muted-foreground`}>{props.detail}</Text>
      </View>
      <Button
        variant="secondary"
        size="sm"
        testID={`restore-${props.title || props.id}`}
        onPress={props.onRestore}
        ref={props.ref}
      >
        恢复
      </Button>
    </View>
  );
}

export type Restored = { id: string; kind: "chapter" | "volume" | "lore"; name: string };

/**
 * 回收站 (T3 Code's archived list): what was deleted, by kind, each with where it was and when, and 恢复. What is
 * restored leaves the list at once.
 */
export function TrashPage(props: {
  plan: () => Plan;
  lore: () => unknown;
  onExit: () => void;
  onRestored: (restored: Restored) => void;
}) {
  // Read again on every change to the plan or the lore: a delete, or its 撤销, while the page is open.
  const trash = resource(
    () => [props.plan(), props.lore()],
    () => call((c) => c.ListTrash()),
    { initialValue: { volumes: [], chapters: [], lore: [] } as Trash },
  );
  const gone = signal<ReadonlySet<string>>(new Set());
  const left = () => {
    const t = trash();
    const kept = <T extends { id: string }>(items: ReadonlyArray<T>) =>
      items.filter((item) => !gone().has(item.id));
    return { chapters: kept(t.chapters), volumes: kept(t.volumes), lore: kept(t.lore) };
  };
  const now = new Date();
  const volumeName = (id: string) => {
    const live = props.plan().volumes.find((v) => v.id === id);
    if (live) return volumeLabel(live);
    return trash().volumes.find((v) => v.id === id)?.title || "已删除的卷";
  };
  // The keyboard goes on to the next row's 恢复 (the one before at the end), or to 回到正文 once the list is empty.
  const buttons = new Map<string, ViewRef>();
  let exit: ViewRef | undefined;
  const restore = (restored: Restored) => {
    const items = rows().filter((r) => !("section" in r));
    const at = items.findIndex((r) => r.key === restored.id);
    const next = items[at + 1] ?? items[at - 1];
    gone.update((set) => new Set(set).add(restored.id));
    queueMicrotask(() => (next ? buttons.get(next.key) : exit)?.focus());
    void call((c) => c.RestoreDeleted({ id: restored.id })).then(() => {
      trash.refetch();
      props.onRestored(restored);
    });
  };
  const empty = () => left().chapters.length + left().volumes.length + left().lore.length === 0;
  type Item =
    | { key: string; section: string }
    | { key: string; id: string; title: string; detail: string; restore: () => void };
  const rows = computed<Item[]>(() => {
    const l = left();
    const section = (title: string, items: Item[]): Item[] =>
      items.length > 0 ? [{ key: `s:${title}`, section: title }, ...items] : [];
    return [
      ...section(
        "章",
        l.chapters.map((c) => ({
          key: c.id,
          id: c.id,
          title: c.title,
          detail: `${volumeName(c.volume)} · ${deletedLabel(new Date(c.deletedAt), now)}`,
          restore: () => restore({ id: c.id, kind: "chapter", name: c.title }),
        })),
      ),
      ...section(
        "卷",
        l.volumes.map((v) => ({
          key: v.id,
          id: v.id,
          title: v.title,
          detail: deletedLabel(new Date(v.deletedAt), now),
          restore: () => restore({ id: v.id, kind: "volume", name: v.title }),
        })),
      ),
      ...section(
        "设定",
        l.lore.map((e) => ({
          key: e.id,
          id: e.id,
          title: e.name,
          detail: [e.category, deletedLabel(new Date(e.deletedAt), now)]
            .filter((s) => s !== "")
            .join(" · "),
          restore: () => restore({ id: e.id, kind: "lore", name: e.name }),
        })),
      ),
    ];
  });

  return (
    <View testID="trash" class="flex-1">
      <TopBar>
        <View class={`${columnWidth()} flex-1 flex-row items-center`}>
          <Button
            variant="ghost"
            size="sm"
            icon={ChevronLeft}
            onPress={props.onExit}
            testID="trash-exit"
            class="-ml-2"
            ref={(node: ViewRef) => (exit = node)}
          >
            返回正文
          </Button>
        </View>
      </TopBar>
      <List
        each={rows()}
        keyExtractor={(r) => r.key}
        fadingEdgeLength={{ start: token("fade") }}
        class="flex-1"
        contentClass="items-center px-6 pb-12"
        header={
          <View class={column()}>
            <Text role="header" class={`${type.title} text-foreground`}>
              回收站
            </Text>
            <If when={empty()}>
              <Text class={`mt-4 ${type.ui} text-muted-foreground`}>回收站为空</Text>
            </If>
          </View>
        }
      >
        {(row) => (
          <Each of={[row()]} key={(r) => r}>
            {(r) => {
              const item = r();
              return (
                <View class={`${columnWidth()}`}>
                  {"section" in item ? (
                    <Text role="header" class={`pb-1 pt-6 ${type.meta} text-muted-foreground`}>
                      {item.section}
                    </Text>
                  ) : (
                    <Row
                      id={item.id}
                      title={item.title}
                      detail={item.detail}
                      onRestore={item.restore}
                      ref={(node) => buttons.set(item.key, node)}
                    />
                  )}
                </View>
              );
            }}
          </Each>
        )}
      </List>
    </View>
  );
}
