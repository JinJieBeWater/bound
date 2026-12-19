import { createMotion, effect, keymap, Text, token, untracked, View, type InputRef } from "nsh";
import { IconButton } from "@/components/ui/button";
import { Separator } from "@/components/ui/separator";
import { Input } from "@/components/ui/input";
import { tooltipBubble } from "@/components/ui/tooltip";
import { ChevronDown, ChevronUp, X } from "@/components/icons";
import { popupSurface } from "@/lib/ui/popup";
import { motion } from "@/lib/ui/runtime/motion";
import { type } from "../look.ts";
import type { Find } from "./find.ts";

export interface FindBarProps {
  find: Find;
  /** The current hit's place among them (from 0, -1 when none is current) and how many there are. */
  at: number;
  total: number;
  /** Esc or ×: the keys go back to the text, before the bar has faded. */
  onClose: () => void;
}

/** The find bar: the word, where the current hit is among them, and 上一处 / 下一处 / 关闭. Return goes on, ⇧Return back. */
export function FindBar(props: FindBarProps) {
  const find = props.find;
  let input: InputRef | undefined;
  const fade = createMotion({
    enter: {
      keyframes: { opacity: [0, 1] },
      duration: motion.fast.duration,
      easing: motion.fast.timingFunction,
    },
  });
  let closing = false;
  const close = () => {
    if (closing) return;
    closing = true;
    const opened = find.opened();
    props.onClose();
    void fade
      .play({
        keyframes: { opacity: [1, 0] },
        duration: motion.instant.duration,
        easing: motion.instant.timingFunction,
      })
      .then(() => {
        if (find.opened() === opened) find.close();
      });
  };
  // ⌘F again while it is open (or while it fades): the bar comes back and takes the keys.
  let seen = untracked(find.opened);
  effect(() => {
    const opened = find.opened();
    if (opened === seen || opened === 0) return;
    seen = opened;
    if (closing) {
      closing = false;
      void fade.play({
        keyframes: { opacity: [0, 1] },
        duration: motion.fast.duration,
        easing: motion.fast.timingFunction,
      });
    }
    input?.focus();
  });
  keymap.bind("escape", close, { when: "always", overFocused: true });
  let unbindBack: (() => void) | undefined;

  const found = () => props.total > 0;
  const count = () =>
    props.at >= 0
      ? `${props.at + 1}/${props.total}`
      : found()
        ? `共 ${props.total} 处`
        : find.query() === ""
          ? ""
          : "无匹配结果";
  return (
    <View
      testID="find-bar"
      class="flex-row items-center gap-0.5"
      style={[popupSurface(), { padding: 4 }, fade.style]}
    >
      <View class="w-(--w-find) justify-center">
        <Input
          testID="find-input"
          ref={(node: InputRef) => (input = node)}
          variant="ghost"
          autoFocus
          selectTextOnFocus
          submitBehavior="submit"
          accessibilityLabel="查找"
          value={find.query()}
          onValueChange={(value) => find.query.set(value)}
          onSubmit={() => find.step(1)}
          onFocus={() =>
            (unbindBack = keymap.bind("shift+enter", () => find.step(-1), {
              when: "always",
              overFocused: true,
            }))
          }
          onBlur={() => unbindBack?.()}
          style={{ height: token("h-sm") }}
        />
        <Text
          testID="find-count"
          class={`pointer-events-none absolute right-2 ${type.meta} text-muted-foreground`}
        >
          {count()}
        </Text>
      </View>
      <Separator orientation="vertical" class="mx-1 h-4" />
      <IconButton
        testID="find-prev"
        size="sm"
        icon={ChevronUp}
        accessibilityLabel="上一处"
        tooltip={tooltipBubble("上一处", { shortcut: "⇧⌘G", side: "bottom" })}
        disabled={!found()}
        focusable={false}
        onPress={() => find.step(-1)}
      />
      <IconButton
        testID="find-next"
        size="sm"
        icon={ChevronDown}
        accessibilityLabel="下一处"
        tooltip={tooltipBubble("下一处", { shortcut: "⌘G", side: "bottom" })}
        disabled={!found()}
        focusable={false}
        onPress={() => find.step(1)}
      />
      <IconButton
        testID="find-close"
        size="sm"
        icon={X}
        accessibilityLabel="关闭查找"
        tooltip={tooltipBubble("关闭", { shortcut: "Esc", side: "bottom" })}
        focusable={false}
        onPress={close}
      />
    </View>
  );
}
