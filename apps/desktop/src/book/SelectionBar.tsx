import type { LoreEntry } from "@bound/contracts";
import {
  Clipboard,
  effect,
  Overlay,
  signal,
  Text,
  untracked,
  View,
  type Bounds,
  type Motion,
  type ViewRef,
} from "nsh";
import { Button } from "@/components/ui/button";
import { Separator } from "@/components/ui/separator";
import { Toggle } from "@/components/ui/toggle";
import { Copy, PanelLeft, Search } from "@/components/icons";
import { popupSurface } from "@/lib/ui/popup";
import { motion as themeMotion } from "@/lib/ui/theme";
import { animateLayout, type } from "../look.ts";
import { useText } from "./ChapterEditor.tsx";

/** The lore entry `selected` names exactly (its name or one of its other names). */
export const loreNamed = (entries: ReadonlyArray<LoreEntry>, selected: string) => {
  const name = selected.trim();
  return name === "" ? undefined : entries.find((e) => e.name === name || e.aliases.includes(name));
};

/** The entry the selection names: its name, category and other names, and the first four lines of its text. */
function LoreCard(props: { entry: LoreEntry; keyboard: boolean; onOpen: () => void }) {
  const text = useText(props.entry.id, "text");
  const meta = () =>
    [
      props.entry.category,
      props.entry.aliases.length > 0 ? `外号 ${props.entry.aliases.join("、")}` : "",
    ]
      .filter((s) => s !== "")
      .join(" · ");
  return (
    <View testID="lore-card" class="w-[344px] px-3 pb-2 pt-3">
      <View class="flex-row items-center gap-2">
        <Text class={`${type.title} text-foreground`}>{props.entry.name}</Text>
        <Text class={`line-clamp-1 min-w-0 flex-1 ${type.meta} text-muted-foreground`}>
          {meta()}
        </Text>
        <Button
          variant="ghost"
          size="sm"
          icon={PanelLeft}
          onPress={props.onOpen}
          focusable={props.keyboard}
          ref={(node: ViewRef) => props.keyboard && queueMicrotask(() => node.focus())}
          testID="lore-card-open"
          class="-my-2 -mr-2"
        >
          在侧栏打开
        </Button>
      </View>
      <If when={(text.value() ?? "").trim()}>
        {(body) => (
          <Text class={`mt-2 line-clamp-4 ${type.ui} text-muted-foreground`}>
            {body().replace(/\n+/g, "")}
          </Text>
        )}
      </If>
    </View>
  );
}

export interface SelectionBarProps {
  /** What is selected, and the box from its first character to its last line on the page. */
  selected: string;
  anchor: Bounds;
  lore: ReadonlyArray<LoreEntry>;
  onSearch: (text: string) => void;
  onOpenLore: (entry: string) => void;
  /** 查看设定 (⌘I) asked for the card: it opens with the focus on 在侧栏打开, and Esc folds it and calls `onReturn`. */
  keyCard: boolean;
  onReturn: () => void;
  onClose: () => void;
  /** Its entrance and exit (`Presence`). */
  motion: Motion;
}

/**
 * The bar over a selection, 8 above it and lined up with its first character (under it when there is no room):
 * 复制, 搜索全书, and first the lore entry the selection names. Pressing the entry grows its card out of the bar,
 * away from the selection, so the bar's row stays put and the card never covers what is selected. The keys stay
 * with the text, so its buttons take no focus: the window would show a focus ring on the first one.
 */
export function SelectionBar(props: SelectionBarProps) {
  const card = signal(false);
  // The card grows away from the selection over base and folds over fast.
  const growCard = (on: boolean) => {
    animateLayout(on ? themeMotion.base : themeMotion.fast);
    card.set(on);
  };
  effect(() => {
    if (props.keyCard && entry() !== undefined) untracked(() => growCard(true));
  });
  const below = signal(false);
  const entry = () => loreNamed(props.lore, props.selected);
  const shown = () => (card() ? entry() : undefined);
  return (
    <Overlay
      anchor={props.anchor}
      placement="top"
      align="start"
      offset={8}
      onCancel={() => {
        if (!props.keyCard) return props.onClose();
        growCard(false);
        props.onReturn();
      }}
      onPosition={(e) => below.set(e.placement === "bottom")}
    >
      {/* One card, moved by the order alone: built again on each side, it would shrink while its text loads and flip back. */}
      <View
        testID="selection-bar"
        class={below() ? "flex-col" : "flex-col-reverse"}
        style={[popupSurface(), { padding: 4 }, props.motion.style]}
      >
        <View class="flex-row items-center gap-0.5">
          <If when={entry()}>
            {(e) => (
              <>
                <Toggle
                  size="sm"
                  text
                  pressed={card()}
                  focusable={false}
                  testID="selection-lore"
                  accessibilityLabel={`${e().name}，设定卡片`}
                  onPressedChange={growCard}
                >
                  <View class="flex-row items-baseline gap-1">
                    <Text class={`${type.ui} font-semibold text-foreground`}>{e().name}</Text>
                    <If when={e().category}>
                      <Text class={`${type.ui} text-muted-foreground`}>
                        · {e().category.split("/")[0]}
                      </Text>
                    </If>
                  </View>
                </Toggle>
                <Separator orientation="vertical" class="mx-1 h-4" />
              </>
            )}
          </If>
          <Button
            variant="ghost"
            size="sm"
            icon={Copy}
            focusable={false}
            testID="selection-copy"
            onPress={() => void Clipboard.writeText(props.selected).then(props.onClose)}
          >
            复制
          </Button>
          <Button
            variant="ghost"
            size="sm"
            icon={Search}
            focusable={false}
            testID="selection-search"
            onPress={() => {
              props.onClose();
              props.onSearch(props.selected);
            }}
          >
            搜索全书
          </Button>
        </View>
        <If when={shown()}>
          {(e) => (
            <LoreCard
              entry={e()}
              keyboard={props.keyCard}
              onOpen={() => props.onOpenLore(e().id)}
            />
          )}
        </If>
      </View>
    </Overlay>
  );
}
