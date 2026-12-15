import type { Plan, Trash } from "@bunsho/contracts";
import { resource, Scroll, Text, View, type JSX } from "nsh";
import { call } from "../client.ts";
import { Button } from "@/components/ui/button";
import { deletedLabel, volumeLabel } from "./format.ts";

function Row(props: { id: string; title: string; detail: string; onRestore: () => void }) {
  return (
    <View class="flex-row items-center gap-8 border-b border-border/50 px-4 py-3 last:border-b-0">
      <View class="flex-1">
        <Text class="text-sm font-medium text-foreground">{props.title || "未命名"}</Text>
        <Text class="mt-1 text-xs text-muted-foreground">{props.detail}</Text>
      </View>
      <Button variant="outline" size="sm" testID={`restore-${props.title || props.id}`} onPress={props.onRestore}>
        恢复
      </Button>
    </View>
  );
}

function Section(props: { title: string; children: JSX.Element }) {
  return (
    <View class="mb-6">
      <Text class="mb-2 px-4 text-sm font-semibold text-foreground">{props.title}</Text>
      <View class="overflow-hidden rounded-xl border border-border/60 bg-card/40 shadow-xs">{props.children}</View>
    </View>
  );
}

/** 回收站 (T3 Code's archived list): what was deleted, by kind, each with when and where it was, and 恢复. */
export function TrashPage(props: { plan: () => Plan; lore: () => unknown; onRestored: (id: string, kind: "chapter" | "volume" | "lore") => void }) {
  // Read again on every change to the plan or the lore: a delete, or its 撤销, while the page is open.
  const trash = resource(() => [props.plan(), props.lore()], () => call((c) => c.ListTrash()), { initialValue: { volumes: [], chapters: [], lore: [] } as Trash });
  const now = new Date();
  const volumeName = (id: string) => {
    const live = props.plan().volumes.find((v) => v.id === id);
    if (live) return volumeLabel(live);
    return trash().volumes.find((v) => v.id === id)?.title || "已删除的卷";
  };
  const restore = (id: string, kind: "chapter" | "volume" | "lore") =>
    void call((c) => c.RestoreDeleted({ id })).then(() => {
      trash.refetch();
      props.onRestored(id, kind);
    });
  const empty = () => trash().chapters.length + trash().volumes.length + trash().lore.length === 0;

  return (
    <View testID="trash" class="flex-1">
      <View desktop={{ windowDrag: true }} class="h-11" />
      <Scroll class="flex-1" contentClass="items-center">
        <View class="w-[640px] pb-12 pt-3">
          <Text class="mb-5 px-4 text-base font-semibold text-foreground">回收站</Text>
          <If when={empty()}>
            <Text class="px-4 text-sm text-muted-foreground">没有删掉的东西。</Text>
          </If>
          <If when={trash().chapters.length > 0}>
            <Section title="章">
              {trash().chapters.map((c) => (
                <Row
                  id={c.id}
                  title={c.title}
                  detail={`${volumeName(c.volume)} · ${deletedLabel(new Date(c.deletedAt), now)}`}
                  onRestore={() => restore(c.id, "chapter")}
                />
              ))}
            </Section>
          </If>
          <If when={trash().volumes.length > 0}>
            <Section title="卷">
              {trash().volumes.map((v) => (
                <Row id={v.id} title={v.title} detail={deletedLabel(new Date(v.deletedAt), now)} onRestore={() => restore(v.id, "volume")} />
              ))}
            </Section>
          </If>
          <If when={trash().lore.length > 0}>
            <Section title="设定">
              {trash().lore.map((l) => (
                <Row
                  id={l.id}
                  title={l.name}
                  detail={[l.category, deletedLabel(new Date(l.deletedAt), now)].filter((s) => s !== "").join(" · ")}
                  onRestore={() => restore(l.id, "lore")}
                />
              ))}
            </Section>
          </If>
        </View>
      </Scroll>
    </View>
  );
}
