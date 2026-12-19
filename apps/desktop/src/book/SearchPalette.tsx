import type { LoreEntry, Plan, SearchHit } from "@bound/contracts";
import {
  computed,
  effect,
  keymap,
  List,
  Overlay,
  signal,
  Text,
  token,
  View,
  type Motion,
} from "nsh";
import { type CommandItem } from "nsh/base";
import { Button } from "@/components/ui/button";
import { Command } from "@/components/ui/command";
import { Input } from "@/components/ui/input";
import { Kbd } from "@/components/ui/kbd";
import { Icon, type IconSource } from "@/lib/ui/icons";
import { call } from "../client.ts";
import { ListItem } from "@/components/ui/list-item";
import { surfaceShadow } from "@/lib/ui/theme";
import { type } from "../look.ts";
import { byChapterOrder, hitsByChapter, markHits, placeOf } from "./search.ts";

export interface PaletteCommand {
  id: string;
  label: string;
  shortcut?: string;
  icon: IconSource;
  run: () => void;
}

/** A snippet with the words that match `query` in the main grey, medium: no colour, blue is kept for four other uses. */
export function Marked(props: { text: string; query: string; class: string }) {
  return (
    <Text class={props.class}>
      {markHits(props.text, props.query).map((part) =>
        part.hit ? <Text class="font-semibold text-foreground">{part.text}</Text> : part.text,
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
  /** Goes to `hit`, selecting its `length` characters in a chapter's text. */
  onJump: (hit: SearchHit, length: number) => void;
  onListAll: (query: string, hits: ReadonlyArray<SearchHit>) => void;
  /** Its entrance and exit (`Presence`): the scrim takes the fade, the panel the scale. */
  motion: Motion;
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
    timer = setTimeout(
      () =>
        void call((c) => c.Search({ query: q })).then((found) => query() === q && hits.set(found)),
      150,
    );
  });
  // Each hit's place, worked out once per search, in the book's order: the rows are read for every row drawn.
  const placed = computed(() =>
    byChapterOrder(props.plan, hits()).map((hit) => ({
      hit,
      place: placeOf(props.plan, props.lore, hit.doc),
    })),
  );
  const textHits = computed(() =>
    placed()
      .filter(({ hit, place }) => hit.part === "text" && place.kind === "chapter")
      .map(({ hit }) => hit),
  );
  const listAll = () => {
    props.onListAll(query(), hits());
    props.onClose();
  };
  keymap.bind("shift+enter", () => listAll());

  // Rows by id: what each draws and what choosing it does.
  const rows = computed(() => {
    const out = new Map<
      string,
      {
        item: CommandItem;
        icon?: IconSource;
        detail?: string;
        meta?: string;
        quote?: boolean;
        run: () => void;
      }
    >();
    const q = query().trim();
    const jump = (hit: SearchHit) => () => props.onJump(hit, q.length);
    const seen = new Set<string>();
    const textCount = textHits().length;
    for (const { hit, place } of placed()) {
      if (hit.part !== "text" && place.kind === "chapter") {
        if (seen.has(hit.doc)) continue;
        seen.add(hit.doc);
        out.set(`ch:${hit.doc}`, {
          item: { id: `ch:${hit.doc}`, label: place.label, group: "章" },
          detail: hit.snippet,
          run: jump(hit),
        });
      } else if (place.kind === "chapter") {
        const id = `tx:${hit.doc}:${hit.line}:${hit.column}`;
        out.set(id, {
          item: { id, label: hit.snippet, group: `正文 · ${textCount} 处` },
          quote: true,
          meta: place.label,
          run: jump(hit),
        });
      } else {
        const id = `ot:${hit.doc}:${hit.part}:${hit.line}:${hit.column}`;
        out.set(id, {
          item: { id, label: hit.snippet, group: place.kind === "lore" ? "设定" : "卷与总纲" },
          quote: true,
          meta: place.label,
          run: jump(hit),
        });
      }
    }
    for (const command of props.commands) {
      if (q !== "" && !command.label.includes(q)) continue;
      out.set(`cmd:${command.id}`, {
        item: {
          id: `cmd:${command.id}`,
          label: command.label,
          group: "命令",
          shortcut: command.shortcut,
        },
        icon: command.icon,
        run: command.run,
      });
    }
    // The palette shows a group's items together: 章, 正文, 卷与总纲, 设定, then the commands.
    const order = ["章", "正文", "卷与总纲", "设定", "命令"];
    const rank = (group: string | null | undefined) =>
      order.findIndex((g) => (group ?? "").startsWith(g));
    const sorted = [...out].sort(([, a], [, b]) => rank(a.item.group) - rank(b.item.group));
    const all = new Map(sorted);
    if (textCount > 1) {
      all.set("list-all", {
        item: {
          id: "list-all",
          label: `在侧栏列出正文全部 ${textCount} 处`,
          group: "",
          shortcut: "shift+enter",
        },
        run: listAll,
      });
    }
    return all;
  });

  return (
    <Overlay
      onCancel={props.onClose}
      onPressOutside={props.onClose}
      class="absolute inset-0 items-center bg-scrim pt-[88px]"
      style={{ opacity: props.motion.opacity }}
    >
      {/* The scrim is not the title bar: the second press of a double click on 搜索全书 would zoom the window. */}
      <View desktop={{ windowDrag: false }} class="absolute inset-0" />
      <View
        testID="palette"
        class="w-[576px] rounded-lg"
        style={{ transform: props.motion.transform, boxShadow: surfaceShadow("overlay") }}
      >
        <Command
          autoFocus
          filterable={false}
          query={query()}
          onQueryChange={(e) => query.set(e.query)}
          placeholder="搜索章、正文、设定，或输入命令"
          searchPrefix={null}
          // The query, the group names and the rows' text share one left edge: 16 in from the frame, whose 12 corner is
          // its rows' 8 and its 4 padding.
          style={{ padding: 4, borderRadius: token("radius-lg") }}
          searchBarStyle={{ borderBottomWidth: 0, paddingHorizontal: 12 }}
          searchStyle={{ height: token("h-row") }}
          listClass="max-h-[440px]"
          listStyle={{ paddingHorizontal: 0, paddingVertical: 0 }}
          itemStyle={{
            borderRadius: token("radius-md"),
            minHeight: token("h-row"),
            paddingHorizontal: 12,
            paddingVertical: 8,
          }}
          groupClass="px-3 pb-1 pt-4"
          renderGroup={(group) => (
            <Text class={`${type.meta} text-muted-foreground`}>{group.heading}</Text>
          )}
          items={[...rows().values()].map((r) => r.item)}
          onSelect={(id) => {
            const row = rows().get(id);
            if (row === undefined) return;
            if (id !== "list-all") props.onClose();
            row.run();
          }}
          onCancel={props.onClose}
          renderItem={(entry) => {
            const row = rows().get(entry.id);
            return (
              <View
                testID={`palette-${entry.id}`}
                class={`flex-1 flex-row items-center gap-1.5 ${entry.id === "list-all" ? "mt-1" : ""}`}
              >
                <If when={row?.icon}>
                  {(icon) => <Icon icon={icon()} size={14} tint={token("muted-foreground")} />}
                </If>
                <View class="min-w-0 flex-1">
                  {row?.quote ? (
                    <Marked
                      text={entry.label}
                      query={query()}
                      class={`line-clamp-1 ${type.ui} text-muted-foreground`}
                    />
                  ) : row?.detail !== undefined ? (
                    <Marked
                      text={entry.label}
                      query={query()}
                      class={`line-clamp-1 ${type.ui} text-foreground`}
                    />
                  ) : (
                    <Text class={`line-clamp-1 ${type.ui} text-foreground`}>{entry.label}</Text>
                  )}
                  <If when={row?.detail}>
                    <Marked
                      text={row?.detail ?? ""}
                      query={query()}
                      class={`mt-0.5 line-clamp-1 ${type.ui} text-muted-foreground`}
                    />
                  </If>
                </View>
                <If when={row?.meta}>
                  <Text class={`${type.meta} text-muted-foreground`}>{row?.meta}</Text>
                </If>
                <If when={entry.shortcut}>
                  <Kbd>{shortcutLabel(entry.shortcut!)}</Kbd>
                </If>
              </View>
            );
          }}
          empty={
            <Text
              class={`px-3 py-4 ${type.ui} text-muted-foreground`}
            >{`未找到「${query().trim()}」`}</Text>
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
  /** Goes to `hit`, selecting its `length` characters in a chapter's text. */
  onJump: (hit: SearchHit, length: number) => void;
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
    timer = setTimeout(
      () =>
        void call((c) => c.Search({ query: q })).then((found) => query() === q && hits.set(found)),
      150,
    );
  };
  const groups = computed(() => hitsByChapter(props.plan, hits()));
  const total = () => groups().reduce((n, g) => n + g.hits.length, 0);
  const keyOf = (hit: SearchHit) => `${hit.doc}:${hit.line}:${hit.column}`;
  type Row = { key: string; group: string } | { key: string; hit: SearchHit };
  const rows = computed<Row[]>(() =>
    groups().flatMap((g) => [
      { key: `g:${g.label}`, group: g.label } as Row,
      ...g.hits.map((hit) => ({ key: keyOf(hit), hit })),
    ]),
  );
  return (
    <View testID="search-results" class="flex-1">
      <View class="px-2">
        <View class="min-h-(--h-row) flex-row items-center px-3">
          <Text role="header" class={`flex-1 ${type.ui} font-semibold text-foreground`}>
            搜索全书
          </Text>
          <Button
            variant="ghost"
            size="sm"
            onPress={props.onBack}
            testID="search-back"
            class="-mr-2"
          >
            <View class="flex-row items-center gap-1">
              <Text class={`${type.ui} text-muted-foreground`}>返回目录</Text>
              <Kbd>Esc</Kbd>
            </View>
          </Button>
        </View>
        <View class="mt-1 justify-center">
          <Input
            testID="search-query"
            accessibilityLabel="搜索全书"
            value={query()}
            onValueChange={search}
            class={total() > 0 ? "pr-14" : ""}
          />
          <If when={total() > 0}>
            <Text class={`absolute right-3 ${type.meta} text-muted-foreground`}>{total()} 处</Text>
          </If>
        </View>
        <If when={query().trim() !== "" && total() === 0}>
          <Text
            class={`px-3 py-4 ${type.ui} text-muted-foreground`}
          >{`未找到「${query().trim()}」`}</Text>
        </If>
      </View>
      <List
        each={rows()}
        keyExtractor={(r) => r.key}
        fadingEdgeLength={{ start: token("fade") }}
        class="flex-1"
        contentClass="px-2 pb-4"
      >
        {(row) => (
          <Each of={[row()]} key={(r) => r}>
            {(r) => {
              const item = r();
              if ("group" in item) {
                return (
                  <Text role="header" class={`px-3 pb-1 pt-4 ${type.meta} text-muted-foreground`}>
                    {item.group}
                  </Text>
                );
              }
              return (
                <ListItem
                  material
                  class="mb-0.5"
                  current={chosen() === item.key}
                  accessibilityLabel={item.hit.snippet}
                  label={
                    <Marked text={item.hit.snippet} query={query()} class="text-muted-foreground" />
                  }
                  onPress={() => {
                    chosen.set(item.key);
                    props.onJump(item.hit, query().trim().length);
                  }}
                />
              );
            }}
          </Each>
        )}
      </List>
    </View>
  );
}
