import type { LoreEntry } from "@bunsho/contracts";
import { signal, Text, token, View, type JSX } from "nsh";
import { Button as Press } from "nsh/base";
import { ChevronDown, ChevronRight, Icon, Plus } from "@/lib/ui/icons";
import { row, type } from "../look.ts";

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

/** A row's text inset at `depth` categories deep: an entry under a category lines up with the category's name. */
const inset = (depth: number) => `pl-[${12 + 20 * depth}px]`;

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

  const entry = (item: LoreEntry, depth: number): JSX.Element => (
    <Press
      testID={`lore-${item.name}`}
      onPress={() => props.onOpen(item.id)}
      onContextMenu={() => props.onMenu(item)}
      class={`${row(props.current === item.id)} mb-0.5 ${inset(depth)}`}
    >
      <Text class={`line-clamp-1 min-w-0 flex-1 ${type.ui} text-fg ${props.current === item.id ? "font-medium" : ""}`}>{item.name || "未命名"}</Text>
      <If when={item.aliases[0]}>
        <Text class={`${type.meta} text-fg3`}>{item.aliases[0]}</Text>
      </If>
    </Press>
  );
  const category = (node: Category, depth: number): JSX.Element => (
    <View>
      <Press onPress={() => toggle(node.path)} class={`${row()} mb-0.5 ${inset(depth)}`}>
        <Icon icon={closed().has(node.path) ? ChevronRight : ChevronDown} size={14} tint={token("fg3")} />
        <Text class={`line-clamp-1 min-w-0 flex-1 ${type.ui} font-medium text-fg`}>{node.name}</Text>
      </Press>
      <If when={!closed().has(node.path)}>{contents(node, depth + 1)}</If>
    </View>
  );
  const contents = (node: Category, depth: number): JSX.Element => (
    <>
      {node.entries.map((e) => entry(e, depth))}
      {node.children.map((c) => category(c, depth))}
    </>
  );

  return (
    <View>
      {contents(categoryTree(props.entries), 0)}
      <Press testID="new-lore" onPress={props.onNew} class={row()}>
        <Icon icon={Plus} size={14} tint={token("fg3")} />
        <Text class={`${type.ui} text-fg3`}>新设定</Text>
      </Press>
    </View>
  );
}
