import type { LoreEntry } from "@bound/contracts";
import { computed, Scroll, signal, token } from "nsh";
import { ListItem } from "@/components/ui/list-item";
import { ChevronRight, Plus } from "@/components/icons";
import { animateLayout } from "../look.ts";
import { treeKeys } from "./treeKeys.ts";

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

type Row =
  | { kind: "category"; key: string; node: Category; depth: number; parent?: string }
  | { kind: "entry"; key: string; entry: LoreEntry; depth: number; parent?: string };

/** 设定: the lore by the writer's categories, each folding on its own, 新设定 last. */
export function LoreTab(props: LoreTabProps) {
  // Categories fold open by default; the writer folds what they do not need.
  const closed = signal<ReadonlySet<string>>(new Set());
  const toggle = (path: string) => {
    animateLayout();
    closed.update((set) => {
      const next = new Set(set);
      if (!next.delete(path)) next.add(path);
      return next;
    });
  };

  const rows = computed(() => {
    const out: Row[] = [];
    const walk = (node: Category, depth: number, parent: string | undefined) => {
      for (const entry of node.entries) out.push({ kind: "entry", key: entry.id, entry, depth, parent });
      for (const child of node.children) {
        const key = `c:${child.path}`;
        out.push({ kind: "category", key, node: child, depth, parent });
        if (!closed().has(child.path)) walk(child, depth + 1, key);
      }
    };
    walk(categoryTree(props.entries), 0, undefined);
    return out;
  });
  const keys = treeKeys({
    rows: () => [
      ...rows().map((r) => ({ key: r.key, parent: r.parent, open: r.kind === "category" ? !closed().has(r.node.path) : undefined })),
      { key: "new-lore" },
    ],
    toggle: (key) => toggle(key.slice(2)),
  });

  return (
    <Scroll class="flex-1" contentClass="px-2 pb-4" fadingEdgeLength={{ start: token("fade") }} onKeyDown={keys.onKeyDown}>
      {/* Keyed by the row, so a row keeps its view (and the keyboard's focus) when the rows around it change. */}
      <Each of={rows()} key={(r) => r.key}>
        {(row) => {
          const entry = () => (row() as Extract<Row, { kind: "entry" }>).entry;
          const node = () => (row() as Extract<Row, { kind: "category" }>).node;
          return row().kind === "entry" ? (
            <ListItem
              testID={`lore-${entry().name}`}
              material
              class="mb-0.5"
              indent={row().depth}
              current={props.current === entry().id}
              label={entry().name || "未命名"}
              end={entry().aliases[0]}
              onPress={() => props.onOpen(entry().id)}
              onContextMenu={() => props.onMenu(entry())}
              ref={keys.ref(row().key)}
              onFocus={keys.focus(row().key)}
            />
          ) : (
            <ListItem
              material
              class="mb-0.5"
              indent={row().depth}
              tone="heading"
              icon={ChevronRight}
              expanded={!closed().has(node().path)}
              label={node().name}
              onPress={() => toggle(node().path)}
              ref={keys.ref(row().key)}
              onFocus={keys.focus(row().key)}
            />
          );
        }}
      </Each>
      <ListItem testID="new-lore" material tone="quiet" icon={Plus} label="新建设定" onPress={props.onNew} ref={keys.ref("new-lore")} onFocus={keys.focus("new-lore")} />
    </Scroll>
  );
}
