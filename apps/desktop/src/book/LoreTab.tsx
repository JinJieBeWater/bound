import type { LoreEntry } from "@bunsho/contracts";
import { signal, Text, View, type JSX } from "nsh";
import { Button as Press } from "nsh/base";
import { ChevronDown, ChevronRight, Icon, Plus } from "@/lib/ui/icons";
import { colors } from "@/lib/ui/theme";

interface Category {
  readonly name: string;
  readonly path: string;
  readonly children: Category[];
  readonly entries: LoreEntry[];
}

/** The writer's category paths (人物/主角) as a tree; entries without a category sit at the top. */
export function categoryTree(entries: ReadonlyArray<LoreEntry>): Category {
  const root: Category = { name: "", path: "", children: [], entries: [] };
  for (const entry of entries) {
    let node = root;
    for (const name of entry.category.split("/").filter((part) => part !== "")) {
      const path = node.path === "" ? name : `${node.path}/${name}`;
      let child = node.children.find((c) => c.name === name);
      if (child === undefined) {
        child = { name, path, children: [], entries: [] };
        node.children.push(child);
      }
      node = child;
    }
    node.entries.push(entry);
  }
  return root;
}

export interface LoreTabProps {
  entries: ReadonlyArray<LoreEntry>;
  current: string | undefined;
  onOpen: (entry: string) => void;
  onNew: () => void;
  onMenu: (entry: LoreEntry) => void;
}

/** 设定: the lore by the writer's categories, each folding on its own, 新设定 last. */
export function LoreTab(props: LoreTabProps) {
  // Categories fold open by default; the writer folds what they do not need.
  const closed = signal<ReadonlySet<string>>(new Set());
  const toggle = (path: string) =>
    closed.update((set) => {
      const next = new Set(set);
      if (!next.delete(path)) next.add(path);
      return next;
    });

  const entry = (item: LoreEntry): JSX.Element => (
    <Press
      testID={`lore-${item.name}`}
      onPress={() => props.onOpen(item.id)}
      onContextMenu={() => props.onMenu(item)}
      class={`h-8 flex-row items-center gap-2 rounded-md px-2.5 hover:bg-sidebar-accent/60 ${props.current === item.id ? "bg-sidebar-accent" : ""}`}
    >
      <Text class="text-[13px] text-sidebar-foreground">{item.name || "未命名"}</Text>
      <If when={item.aliases[0]}>
        <Text class="text-xs text-muted-foreground">{item.aliases[0]}</Text>
      </If>
    </Press>
  );
  const category = (node: Category): JSX.Element => (
    <View>
      <Press onPress={() => toggle(node.path)} class="h-8 flex-row items-center gap-1 rounded-md px-1.5 hover:bg-sidebar-accent/60">
        <Icon icon={closed().has(node.path) ? ChevronRight : ChevronDown} size={14} tint={colors.mutedForeground} />
        <Text class="text-[13px] font-medium text-sidebar-foreground">{node.name}</Text>
      </Press>
      <If when={!closed().has(node.path)}>
        <View class="pl-3">{contents(node)}</View>
      </If>
    </View>
  );
  const contents = (node: Category): JSX.Element => (
    <>
      {node.entries.map(entry)}
      {node.children.map(category)}
    </>
  );

  return (
    <View class="px-2">
      {contents(categoryTree(props.entries))}
      <Press testID="new-lore" onPress={props.onNew} class="h-8 flex-row items-center gap-1.5 rounded-md px-2.5 hover:bg-sidebar-accent/60">
        <Icon icon={Plus} size={14} tint={colors.mutedForeground} />
        <Text class="text-[13px] text-muted-foreground">新设定</Text>
      </Press>
    </View>
  );
}
