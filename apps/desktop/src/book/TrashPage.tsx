import type { Plan, Trash } from "@bunsho/contracts";
import { resource, Scroll, signal, Text, View, type JSX } from "nsh";
import { call } from "../client.ts";
import { Button } from "@/components/ui/button";
import { ChevronLeft } from "@/lib/ui/icons";
import { column, type } from "../look.ts";
import { deletedLabel, volumeLabel } from "./format.ts";

function Row(props: { id: string; title: string; detail: string; onRestore: () => void }) {
  return (
    <View class="-mx-3 flex-row items-center gap-4 rounded-md px-3 py-2 hover:bg-hover">
      <View class="flex-1">
        <Text class={`${type.ui} text-foreground`}>{props.title || "未命名"}</Text>
        <Text class={`mt-0.5 ${type.meta} text-fg3`}>{props.detail}</Text>
      </View>
      <Button variant="outline" size="sm" testID={`restore-${props.title || props.id}`} onPress={props.onRestore}>
        恢复
      </Button>
    </View>
  );
}

function Section(props: { title: string; children: JSX.Element }) {
  return (
    <View>
      <Text class={`pb-1 pt-6 ${type.meta} text-fg3`}>{props.title}</Text>
      {props.children}
    </View>
  );
}

export type Restored = { id: string; kind: "chapter" | "volume" | "lore"; name: string };

/**
 * 回收站 (T3 Code's archived list): what was deleted, by kind, each with where it was and when, and 恢复. What is
 * restored leaves the list at once.
 */
export function TrashPage(props: { plan: () => Plan; lore: () => unknown; onExit: () => void; onRestored: (restored: Restored) => void }) {
  // Read again on every change to the plan or the lore: a delete, or its 撤销, while the page is open.
  const trash = resource(() => [props.plan(), props.lore()], () => call((c) => c.ListTrash()), { initialValue: { volumes: [], chapters: [], lore: [] } as Trash });
  const gone = signal<ReadonlySet<string>>(new Set());
  const left = () => {
    const t = trash();
    const kept = <T extends { id: string }>(items: ReadonlyArray<T>) => items.filter((item) => !gone().has(item.id));
    return { chapters: kept(t.chapters), volumes: kept(t.volumes), lore: kept(t.lore) };
  };
  const now = new Date();
  const volumeName = (id: string) => {
    const live = props.plan().volumes.find((v) => v.id === id);
    if (live) return volumeLabel(live);
    return trash().volumes.find((v) => v.id === id)?.title || "已删除的卷";
  };
  const restore = (restored: Restored) => {
    gone.update((set) => new Set(set).add(restored.id));
    void call((c) => c.RestoreDeleted({ id: restored.id })).then(() => {
      trash.refetch();
      props.onRestored(restored);
    });
  };
  const empty = () => left().chapters.length + left().volumes.length + left().lore.length === 0;

  return (
    <View testID="trash" class="flex-1">
      <View desktop={{ windowDrag: true }} class="h-(--h-bar) items-center px-6">
        <View class="w-full max-w-(--w-col) flex-1 flex-row items-center">
          <Button variant="ghost" size="sm" icon={ChevronLeft} onPress={props.onExit} testID="trash-exit" class="-ml-2">
            回到正文
          </Button>
        </View>
      </View>
      <Scroll class="flex-1" contentClass="items-center px-6">
        <View class={`${column} pb-12`}>
          <Text class={`${type.title} text-foreground`}>回收站</Text>
          <If when={empty()}>
            <Text class={`mt-4 ${type.ui} text-muted-foreground`}>回收站是空的</Text>
          </If>
          <If when={left().chapters.length > 0}>
            <Section title="章">
              {left().chapters.map((c) => (
                <Row
                  id={c.id}
                  title={c.title}
                  detail={`${volumeName(c.volume)} · ${deletedLabel(new Date(c.deletedAt), now)}`}
                  onRestore={() => restore({ id: c.id, kind: "chapter", name: c.title })}
                />
              ))}
            </Section>
          </If>
          <If when={left().volumes.length > 0}>
            <Section title="卷">
              {left().volumes.map((v) => (
                <Row id={v.id} title={v.title} detail={deletedLabel(new Date(v.deletedAt), now)} onRestore={() => restore({ id: v.id, kind: "volume", name: v.title })} />
              ))}
            </Section>
          </If>
          <If when={left().lore.length > 0}>
            <Section title="设定">
              {left().lore.map((l) => (
                <Row
                  id={l.id}
                  title={l.name}
                  detail={[l.category, deletedLabel(new Date(l.deletedAt), now)].filter((s) => s !== "").join(" · ")}
                  onRestore={() => restore({ id: l.id, kind: "lore", name: l.name })}
                />
              ))}
            </Section>
          </If>
        </View>
      </Scroll>
    </View>
  );
}
