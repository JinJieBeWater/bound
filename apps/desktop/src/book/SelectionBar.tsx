import type { LoreEntry } from "@bunsho/contracts";
import { Clipboard, Overlay, signal, Text, View, type Bounds } from "nsh";
import { Button } from "../ui/button.tsx";
import { Icon } from "../ui/icon.tsx";
import { useText } from "./ChapterEditor.tsx";

/** The lore entry `selected` names exactly (its name or one of its other names). */
export const loreNamed = (entries: ReadonlyArray<LoreEntry>, selected: string) => {
  const name = selected.trim();
  return name === "" ? undefined : entries.find((e) => e.name === name || e.aliases.includes(name));
};

function LoreCard(props: { entry: LoreEntry; anchor: Bounds; onOpen: () => void }) {
  const text = useText(props.entry.id, "text");
  const paragraphs = () => (text.value() ?? "").split("\n").filter((p) => p.trim() !== "").slice(0, 3);
  const meta = () => [props.entry.category, props.entry.aliases.length > 0 ? `外号 ${props.entry.aliases.join("、")}` : ""].filter((s) => s !== "").join(" · ");
  return (
    <Overlay anchor={props.anchor} placement="bottom" align="start" offset={12}>
      <View testID="lore-card" class="w-[340px] gap-2 rounded-xl border border-border bg-popover p-4 shadow-lg">
        <View class="flex-row items-baseline gap-2">
          <Text class="text-sm font-semibold text-popover-foreground">{props.entry.name}</Text>
          <Text class="text-xs text-muted-foreground">{meta()}</Text>
        </View>
        {paragraphs().map((p, i) => (
          <Text class={`text-[13px] leading-5 ${i === 0 ? "text-popover-foreground" : "text-muted-foreground"}`}>{p}</Text>
        ))}
        <View class="flex-row justify-end">
          <Button variant="ghost" size="xs" onPress={props.onOpen} testID="lore-card-open">
            在侧栏打开
          </Button>
        </View>
      </View>
    </Overlay>
  );
}

export interface SelectionBarProps {
  /** What is selected, and where the caret ending it is on the page. */
  selected: string;
  anchor: Bounds;
  lore: ReadonlyArray<LoreEntry>;
  onSearch: (text: string) => void;
  onOpenLore: (entry: string) => void;
  onClose: () => void;
}

/** The bar over a selection: 复制, 搜索全书, and first the lore entry the selection names, whose card opens under it. */
export function SelectionBar(props: SelectionBarProps) {
  const card = signal(false);
  const entry = () => loreNamed(props.lore, props.selected);
  return (
    <>
      <Overlay anchor={props.anchor} placement="top" align="start" offset={10} onCancel={props.onClose}>
        <View testID="selection-bar" class="flex-row items-center gap-0.5 rounded-lg border border-border bg-popover p-1 shadow-md">
          <If when={entry()}>
            {(e) => (
              <>
                <Button variant="ghost" size="xs" testID="selection-lore" class={card() ? "bg-accent" : ""} onPress={() => card.update((on) => !on)}>
                  <View class="flex-row items-center gap-1">
                    <Text class="text-sm font-medium text-foreground">{e().name}</Text>
                    <If when={e().category}>
                      <Text class="text-xs text-muted-foreground">· {e().category.split("/")[0]}</Text>
                    </If>
                  </View>
                </Button>
                <View class="mx-0.5 h-4 w-px bg-border" />
              </>
            )}
          </If>
          <Button variant="ghost" size="xs" testID="selection-copy" onPress={() => void Clipboard.writeText(props.selected).then(props.onClose)}>
            <View class="flex-row items-center gap-1">
              <Icon name="copy" size={14} />
              <Text class="text-sm text-foreground">复制</Text>
            </View>
          </Button>
          <Button variant="ghost" size="xs" testID="selection-search" onPress={() => {
              props.onClose();
              props.onSearch(props.selected);
            }}>
            <View class="flex-row items-center gap-1">
              <Icon name="search" size={14} />
              <Text class="text-sm text-foreground">搜索全书</Text>
            </View>
          </Button>
        </View>
      </Overlay>
      <If when={card() ? entry() : undefined}>
        {(e) => <LoreCard entry={e()} anchor={props.anchor} onOpen={() => props.onOpenLore(e().id)} />}
      </If>
    </>
  );
}
