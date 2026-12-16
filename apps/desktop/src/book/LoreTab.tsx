import type { LoreEntry } from "@bunsho/contracts";
import { Scroll, signal, token, View, type JSX } from "nsh";
import { ListItem } from "@/components/ui/list-item";
import { ChevronDown, ChevronRight, Plus } from "@/lib/ui/icons";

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

  const entry = (item: LoreEntry, depth: number): JSX.Element => (
    <ListItem
      testID={`lore-${item.name}`}
      material
      class="mb-0.5"
      indent={depth}
      current={props.current === item.id}
      label={item.name || "未命名"}
      end={item.aliases[0]}
      onPress={() => props.onOpen(item.id)}
      onContextMenu={() => props.onMenu(item)}
    />
  );
  const category = (node: Category, depth: number): JSX.Element => (
    <View>
      <ListItem
        material
        class="mb-0.5"
        indent={depth}
        tone="heading"
        icon={closed().has(node.path) ? ChevronRight : ChevronDown}
        expanded={!closed().has(node.path)}
        label={node.name}
        onPress={() => toggle(node.path)}
      />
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
    <Scroll class="flex-1" contentClass="px-2 pb-4" fadingEdgeLength={{ start: token("fade") }}>
      {contents(categoryTree(props.entries), 0)}
      <ListItem testID="new-lore" material tone="quiet" icon={Plus} label="新设定" onPress={props.onNew} />
    </Scroll>
  );
}
