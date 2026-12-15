import type { LoreEntry, Plan, SearchHit } from "@bunsho/contracts";
import { computed, effect, keymap, Overlay, signal, Text, View } from "nsh";
import { Button as Press, Command, Input, type CommandItem } from "nsh/base";
import { call } from "../client.ts";
import { Icon, type IconName } from "../ui/icon.tsx";
import { Kbd } from "../ui/kbd.tsx";
import { hitsByChapter, markHits, placeOf } from "./search.ts";

export interface PaletteCommand {
  id: string;
  label: string;
  shortcut?: string;
  icon: IconName;
  run: () => void;
}

/** A snippet with the words that match `query` marked (T3 Code's `mark`: the primary color, faint). */
export function Marked(props: { text: string; query: string; class: string }) {
  return (
    <Text class={props.class}>
      {markHits(props.text, props.query).map((part) =>
        part.hit ? <Text class="rounded-sm bg-primary/18 text-foreground">{part.text}</Text> : part.text,
      )}
    </Text>
  );
}

/** How T3 Code's `CommandShortcut` writes a key: ⇧Enter, not ⇧↩. */
const shortcutLabel = (keys: string) => keymap.label(keys).replace("↩", "Enter");

export interface SearchPaletteProps {
  plan: Plan;
  lore: ReadonlyArray<LoreEntry>;
  query: string;
  commands: ReadonlyArray<PaletteCommand>;
  onClose: () => void;
  onJump: (hit: SearchHit) => void;
  onListAll: (query: string, hits: ReadonlyArray<SearchHit>) => void;
}

/** ⌘K (T3 Code's CommandDialog): the whole book searched as the writer types, and the app's commands. */
export function SearchPalette(props: SearchPaletteProps) {
  const query = signal(props.query);
  const hits = signal<ReadonlyArray<SearchHit>>([]);
  let timer: number | undefined;
  effect(() => {
    const q = query();
    clearTimeout(timer);
    if (q.trim() === "") return hits.set([]);
    timer = setTimeout(() => void call((c) => c.Search({ query: q })).then((found) => query() === q && hits.set(found)), 150);
  });
  // Each hit's place, worked out once per search: the rows are read for every row drawn.
  const placed = computed(() => hits().map((hit) => ({ hit, place: placeOf(props.plan, props.lore, hit.doc) })));
  const textHits = computed(() => placed().filter(({ hit, place }) => hit.part === "text" && place.kind === "chapter").map(({ hit }) => hit));
  const listAll = () => {
    props.onListAll(query(), hits());
    props.onClose();
  };
  keymap.bind("shift+enter", () => listAll());

  // Rows by id: what each draws and what choosing it does.
  const rows = computed(() => {
    const out = new Map<string, { item: CommandItem; icon: IconName; marked?: boolean; detail?: string; meta?: string; run: () => void }>();
    const q = query().trim();
    for (const command of props.commands) {
      if (q !== "" && !command.label.includes(q)) continue;
      out.set(`cmd:${command.id}`, { item: { id: `cmd:${command.id}`, label: command.label, group: "命令", shortcut: command.shortcut }, icon: command.icon, run: command.run });
    }
    const seen = new Set<string>();
    const textCount = textHits().length;
    for (const { hit, place } of placed()) {
      if (hit.part !== "text" && place.kind === "chapter") {
        if (seen.has(hit.doc)) continue;
        seen.add(hit.doc);
        out.set(`ch:${hit.doc}`, { item: { id: `ch:${hit.doc}`, label: place.label, group: "章节" }, icon: "file-text", detail: hit.snippet, run: () => props.onJump(hit) });
      } else if (place.kind === "chapter") {
        const id = `tx:${hit.doc}:${hit.line}:${hit.column}`;
        out.set(id, { item: { id, label: hit.snippet, group: `正文 · ${textCount} 处` }, icon: "text-quote", marked: true, meta: place.label, run: () => props.onJump(hit) });
      } else {
        const id = `ot:${hit.doc}:${hit.part}:${hit.line}:${hit.column}`;
        out.set(id, { item: { id, label: hit.snippet, group: place.kind === "lore" ? "设定" : "卷与总纲" }, icon: "text-quote", marked: true, meta: place.label, run: () => props.onJump(hit) });
      }
    }
    // The palette shows a group's items together: order them 章节, 正文, 卷与总纲, 设定, then the commands.
    const order = ["章节", "正文", "卷与总纲", "设定", "命令", ""];
    const rank = (group: string | null | undefined) => order.findIndex((g) => (group ?? "").startsWith(g) && (g !== "" || group === ""));
    const sorted = new Map([...out].sort(([, a], [, b]) => rank(a.item.group) - rank(b.item.group)));
    out.clear();
    for (const [id, row] of sorted) out.set(id, row);
    if (textCount > 1) {
      out.set("list-all", { item: { id: "list-all", label: `在侧栏列出全部 ${textCount} 处`, group: "", shortcut: "shift+enter" }, icon: "list", run: listAll });
    }
    return out;
  });

  return (
    <Overlay onCancel={props.onClose} onPressOutside={props.onClose} class="absolute inset-0 items-center bg-black/32 pt-24">
      <View testID="palette" class="w-[560px] overflow-hidden rounded-2xl border border-border bg-popover shadow-lg">
        <Command
          autoFocus
          filterable={false}
          query={query()}
          onQueryChange={(e) => query.set(e.query)}
          placeholder="搜索章节、正文、设定，或输入命令"
          items={[...rows().values()].map((r) => r.item)}
          onSelect={(e) => {
            const row = rows().get(e.id);
            if (row === undefined) return;
            if (e.id !== "list-all") props.onClose();
            row.run();
          }}
          onCancel={props.onClose}
          searchPrefix={<Icon name="search" size={16} />}
          searchBarClass="h-12 flex-row items-center gap-2 border-b border-border px-4"
          searchClass="flex-1 border-0 bg-transparent text-[15px] text-foreground"
          listClass="max-h-[420px] p-1.5"
          groupClass="px-2 pb-1 pt-2 text-xs font-medium text-muted-foreground"
          itemClass="min-h-9 flex-row items-center gap-2 rounded-lg px-2 py-1.5 focus:bg-accent"
          renderItem={(entry) => {
            const row = rows().get(entry.id);
            return (
              <View testID={`palette-${entry.id}`} class="flex-1 flex-row items-center gap-2">
                <Icon name={row?.icon ?? "search"} size={16} />
                <View class="flex-1">
                  {row?.marked ? (
                    <Marked text={entry.label} query={query()} class="line-clamp-1 text-sm text-foreground" />
                  ) : (
                    <Text class="line-clamp-1 text-sm text-foreground">{entry.label}</Text>
                  )}
                  <If when={row?.detail}>
                    <Marked text={row?.detail ?? ""} query={query()} class="line-clamp-1 text-xs text-muted-foreground" />
                  </If>
                </View>
                <If when={row?.meta}>
                  <Text class="text-xs text-muted-foreground">{row?.meta}</Text>
                </If>
                <If when={entry.shortcut}>
                  <Text class="text-xs text-muted-foreground">{shortcutLabel(entry.shortcut!)}</Text>
                </If>
              </View>
            );
          }}
          empty={
            <Text class="px-4 py-6 text-center text-sm text-muted-foreground">{query().trim() === "" ? "输入要找的字" : "没有找到"}</Text>
          }
          footer={
            <View class="h-10 flex-row items-center gap-4 border-t border-border px-4">
              <View class="flex-row items-center gap-1">
                <Kbd>↑</Kbd>
                <Kbd>↓</Kbd>
                <Text class="text-xs text-muted-foreground">选择</Text>
              </View>
              <View class="flex-row items-center gap-1">
                <Kbd>Enter</Kbd>
                <Text class="text-xs text-muted-foreground">打开</Text>
              </View>
              <View class="flex-row items-center gap-1">
                <Kbd>Esc</Kbd>
                <Text class="text-xs text-muted-foreground">关闭</Text>
              </View>
            </View>
          }
        />
      </View>
    </Overlay>
  );
}

/**
 * Every hit in the chapters' text, by chapter, in the sidebar: the query stays editable and the hits follow it;
 * pressing one goes there and marks it. Esc goes back to 目录.
 */
export function SearchResults(props: {
  plan: Plan;
  query: string;
  hits: ReadonlyArray<SearchHit>;
  onJump: (hit: SearchHit) => void;
  onBack: () => void;
}) {
  // Esc from the query box too, which would otherwise keep the key.
  keymap.bind("escape", () => props.onBack(), { overFocused: true, when: "always" });
  const query = signal(props.query);
  const hits = signal(props.hits);
  const chosen = signal<string | undefined>(undefined);
  let timer: number | undefined;
  const search = (q: string) => {
    query.set(q);
    clearTimeout(timer);
    if (q.trim() === "") return hits.set([]);
    timer = setTimeout(() => void call((c) => c.Search({ query: q })).then((found) => query() === q && hits.set(found)), 150);
  };
  const groups = computed(() => hitsByChapter(props.plan, hits()));
  const total = () => groups().reduce((n, g) => n + g.hits.length, 0);
  const keyOf = (hit: SearchHit) => `${hit.doc}:${hit.line}:${hit.column}`;
  return (
    <View testID="search-results" class="px-2">
      <View class="flex-row items-center justify-between px-2 pb-2">
        <Text class="text-[15px] font-semibold text-sidebar-foreground">搜索全书</Text>
        <View class="flex-row items-center gap-1.5">
          <Kbd>Esc</Kbd>
          <Text class="text-xs text-muted-foreground">回到目录</Text>
        </View>
      </View>
      <View class="mx-1 mb-1.5 h-8 flex-row items-center gap-2 rounded-lg border border-input bg-popover px-2.5 shadow-xs">
        <Icon name="search" size={16} />
        <Input
          testID="search-query"
          value={query()}
          onChange={(e) => search(e.value)}
          class="flex-1 border-0 bg-transparent p-0 text-sm text-foreground"
        />
        <Text class="text-xs tabular-nums text-muted-foreground">{total()} 处</Text>
      </View>
      {groups().map((group) => (
        <View>
          <View class="flex-row items-center justify-between px-2.5 pb-1 pt-3">
            <Text class="text-xs text-muted-foreground">{group.label}</Text>
            <Text class="text-xs tabular-nums text-muted-foreground">{group.hits.length}</Text>
          </View>
          {group.hits.map((hit) => (
            <Press
              onPress={() => {
                chosen.set(keyOf(hit));
                props.onJump(hit);
              }}
              class={`mb-px rounded-md px-2.5 py-[7px] hover:bg-sidebar-accent/60 ${chosen() === keyOf(hit) ? "bg-sidebar-accent" : ""}`}
            >
              <Marked text={hit.snippet} query={query()} class="line-clamp-2 text-[13px] leading-5 text-sidebar-foreground" />
            </Press>
          ))}
        </View>
      ))}
    </View>
  );
}
