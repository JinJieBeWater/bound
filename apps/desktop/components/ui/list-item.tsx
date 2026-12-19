// bound: our own row, not a registry item. Every list in the app (目录, 设定, search results, ⌘K, 历史, 回收站) draws
// its rows with it, so hover, press, current, the keyboard's ring and disabled look the same everywhere.
import type { JSX, ViewRef } from "nsh";
import { Text, token, View } from "nsh";
import { Button as Press } from "nsh/base";
import { Icon, type IconSource } from "../../lib/ui/icons";
import { motionClass } from "../../lib/ui/motion";
import { feedback, motion } from "../../lib/ui/theme";

export interface ListItemProps {
  /** The row's name, one line, cut short. */
  label: string | JSX.Element;
  /** A second line under the name (a chapter's outline), in the second grey: the row grows to 56. */
  detail?: string;
  /** The row's end: a number, a time, 未写; 12 in the second grey. */
  end?: string;
  /** An icon in the row's 16 slot, so every row's text starts at the same place. */
  icon?: IconSource;
  /** Keep the slot without an icon (a row under one that has one). */
  slot?: boolean;
  /** The current row: the `accent` ground, and no hover over it. */
  current?: boolean;
  /** On the window's material (the sidebar, history's versions): the lighter washes. */
  material?: boolean;
  /** `heading`: a group's own row (a volume, a category), 600. `quiet`: a row that adds something, or a chapter not yet
   * written, in the second grey. */
  tone?: "default" | "heading" | "quiet";
  /** Groups deep (a chapter under its volume, an entry under its category): each level the width of the icon's slot
   * and its gap, so the text lines up with the group's name. */
  indent?: number;
  disabled?: boolean;
  /** A volume's or a category's: whether its rows show. With it the row's icon is a chevron pointing right, turned
   * down while open. */
  expanded?: boolean;
  testID?: string;
  accessibilityLabel?: string;
  ref?: (node: ViewRef) => void;
  onPress?: () => void;
  onContextMenu?: () => void;
  onFocus?: () => void;
  onBlur?: () => void;
  /** Layout only (a margin). */
  class?: string;
  /** Content after the label, before `end` (a button). */
  children?: JSX.Element;
  /** Trailing action after `end` (such as a volume's quick add button). */
  action?: JSX.Element;
}

export function ListItem(props: ListItemProps) {
  const ground = () =>
    props.current
      ? props.material
        ? "bg-sidebar-accent"
        : "bg-accent"
      : props.material
        ? "hover:bg-sidebar-hover active:bg-sidebar-press"
        : "hover:bg-hover active:bg-press";
  const ink = () =>
    props.tone === "quiet" ? "text-muted-foreground" : props.tone === "heading" ? "font-semibold text-foreground" : "text-foreground";
  return (
    <Press
      testID={props.testID}
      ref={props.ref}
      accessibilityLabel={props.accessibilityLabel ?? (typeof props.label === "string" ? props.label : undefined)}
      selected={props.current}
      expanded={props.expanded ?? null}
      disabled={props.disabled}
      onPress={props.onPress}
      onContextMenu={props.onContextMenu}
      onFocusIn={props.onFocus}
      onFocusOut={props.onBlur}
      focusVisibleStyle={feedback.focusRing()}
      style={{ paddingLeft: 12 + 20 * (props.indent ?? 0) }}
      class={`flex-row items-center gap-1 rounded-md py-2 pr-3 ${ground()} ${motionClass("colors")} disabled:opacity-50 ${props.detail ? "min-h-(--h-chapter)" : "min-h-(--h-row)"} ${props.class ?? ""}`}
    >
      <If when={props.icon || props.slot}>
        <View class="w-4 items-center">
          <If when={props.icon}>
            {(icon) => (
              <View
                class={motionClass("transform", motion.base)}
                style={props.expanded === undefined ? undefined : { transform: [{ rotate: props.expanded ? "90deg" : "0deg" }] }}
              >
                <Icon icon={icon()} size={14} tint={token("muted-foreground")} />
              </View>
            )}
          </If>
        </View>
      </If>
      <View class="min-w-0 flex-1">
        <Text class={`line-clamp-1 text-ui antialiased ${ink()}`}>{props.label}</Text>
        <If when={props.detail}>
          <Text class={`line-clamp-1 text-ui antialiased ${props.tone === "quiet" ? "text-muted-foreground" : "text-muted-foreground"}`}>{props.detail}</Text>
        </If>
      </View>
      {props.children}
      <If when={props.end}>
        <Text class="shrink-0 pl-2 text-meta tabular-nums text-muted-foreground antialiased">{props.end}</Text>
      </If>
      {props.action}
    </Press>
  );
}
