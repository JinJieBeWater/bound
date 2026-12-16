// An item: the look (`itemLook`) and the ten parts that wear it.

import type { TextProps, TextStyle, ViewProps, ViewStyle } from "nsh";
import { context, split, Text, View } from "nsh";

import {
  colors,
  control,
  controlHeight,
  font,
  metrics,
  rounded,
  shape,
  stroke,
  surface,
  terminal,
} from "../../lib/ui/theme";
import { fillInkClass } from "../../lib/ui/feedback";
import { joinClass, lookClasses, selectionClass } from "../../lib/ui/look";
import { controlSize, density } from "../../lib/ui/sizes";

/**
 * An item's surface: `default` (nothing around it, for a list of rows with a separator),
 * `outline` (the hairline edge of a surface, one row standing alone) or `muted` (the muted fill,
 * where a section's content sits).
 */
export type ItemVariant = "default" | "outline" | "muted";

/** A row's size: `sm`, one line tighter; `default`, room for a title, a description and a control;
 * `lg`, roomier with larger title and description. */
export type ItemSize = "sm" | "default" | "lg";

/** The size a row's parts take from the `Item` around them (default when drawn alone). */
const ItemSizeContext = context<() => ItemSize>(() => "default");

/**
 * What sits before an item's content: `default` (anything the app draws — an avatar, a status
 * dot), `icon` (the tile an icon goes in: a square well with an edge) or `image` (a square that
 * clips what it holds: a photograph, a thumbnail).
 */
export type ItemMediaVariant = "default" | "icon" | "image";

/**
 * A list of items: a column with `role="list"`, drawn as `ul` on the web (`web={{ element }}`
 * overrides it), its rows there `li`. A row only counts as one of its items when it is a direct
 * child of the group: a list that wraps its rows in something else keeps `role="list"` and reads
 * as a list on the screens that take it, but the web sees a `ul` of that other thing.
 */
export type ItemGroupProps = ViewProps;

/** A hairline between items. */
export type ItemSeparatorProps = ViewProps;

/**
 * One row: what sits before its content, the content, and the controls after it. Layout only:
 * no chosen state, role or press. Any `accessibilityState` or other view prop passes through
 * untouched; a chosen row is a `ListboxItem`, a pressable row wraps its parts in `Pressable`.
 */
export type ItemProps = ViewProps & {
  /** Default `default`: no surface. `outline` edges the row, `muted` puts it on the muted fill.
   * @default "default"
   */
  variant?: ItemVariant;
  /** Default `default`, room for a title and a description; `sm` is one line tighter; `lg` is
   * roomier with the next type roles up.
   * @default "default"
   */
  size?: ItemSize;
  /** The row's words — its title and its description — are selected and copied together (default
   * `true`), in the primary's tint; `false` leaves them to the platform, as a row that is itself
   * pressable needs (its drag is the press).
   * @default true
   */
  selectable?: boolean;
};

/** What sits before an item's content: an avatar, an icon's tile, a clipping frame. */
export type ItemMediaProps = ViewProps & {
  /** Default `default` (the app's own content); `icon` is a square tile, `image` a square that clips.
   * @default "default"
   */
  variant?: ItemMediaVariant;
};

/** An item's title and description, beside its media and its actions. */
export type ItemContentProps = ViewProps;

/**
 * An item's title. It is a row's label, not a section heading: a list of 200 rows would give a
 * reader 200 headings to jump through. Give it `role="header"` when a row is a section of its own.
 */
export type ItemTitleProps = TextProps;

/** A quieter line under an item's title, wrapping to two lines. */
export type ItemDescriptionProps = TextProps;

/** What sits at an item's end: buttons, a badge, a switch. */
export type ItemActionsProps = ViewProps;

/** A line across the whole row above its content (a title one side, a word the other). */
export type ItemHeaderProps = ViewProps;

/** A line across the whole row under its content. */
export type ItemFooterProps = ViewProps;

/** A list of items, a `ul` on the web. */
export function ItemGroup(props: ItemGroupProps) {
  const [own, rest] = split(props, ["web", "class", "classList", "style", "children"]);
  return (
    <View
      {...rest}
      role="list"
      web={{ element: "ul", ...own.web }}
      class={props.class}
      classList={props.classList}
      style={[itemLook.group, props.style ?? null]}
    >
      {props.children}
    </View>
  );
}

/**
 * A hairline between items. On the web it is a `li` with `role="none"`: a list's children are
 * `li`s, and a separator is none of its items.
 */
export function ItemSeparator(props: ItemSeparatorProps) {
  const [own, rest] = split(props, ["web", "class", "classList", "style"]);
  const look = () => lookClasses(itemLook.separator);
  return (
    <View
      {...rest}
      role="none"
      web={{ element: "li", ...own.web }}
      class={joinClass(look().class, props.class)}
      classList={props.classList}
      style={[look().rest, props.style ?? null]}
    />
  );
}

/**
 * One row, `variant="default"` and `size="default"` unless told otherwise; a `li` on the web.
 * It is layout only: no chosen state, role or press. A chosen row is a `ListboxItem` in a
 * `Listbox`; a pressable row wraps its parts in `Pressable`.
 */
export function Item(props: ItemProps) {
  const [own, rest] = split(props, [
    "variant",
    "size",
    "selectable",
    "web",
    "class",
    "classList",
    "style",
    "children",
  ]);
  const size = (): ItemSize => props.size ?? "default";
  // The row's surface, edge and corners are classes, so an app's `class` restyles them.
  const look = () => lookClasses(itemLook.item(props.variant ?? "default", size()));
  return (
    <View
      {...rest}
      selectable={props.selectable ?? true}
      web={{ element: "li", ...own.web }}
      class={joinClass(joinClass("group", joinClass(selectionClass, look().class)), props.class)}
      classList={props.classList}
      style={[look().rest, props.style ?? null]}
    >
      <ItemSizeContext.Provider value={size}>{props.children}</ItemSizeContext.Provider>
    </View>
  );
}

/** An item's media: plain, an icon's tile, or a frame that clips an image. */
export function ItemMedia(props: ItemMediaProps) {
  const [, rest] = split(props, ["variant", "class", "classList", "style", "children"]);
  const size = ItemSizeContext();
  // The tile's fill, edge and corners are classes, so an app's `class` restyles them.
  const look = () => lookClasses(itemLook.media(props.variant ?? "default", size()));
  return (
    <View
      {...rest}
      class={joinClass(look().class, props.class)}
      classList={props.classList}
      style={[look().rest, props.style ?? null]}
    >
      {props.children}
    </View>
  );
}

/** An item's title and description. */
export function ItemContent(props: ItemContentProps) {
  const [, rest] = split(props, ["class", "classList", "style", "children"]);
  return (
    <View
      {...rest}
      class={props.class}
      classList={props.classList}
      style={[itemLook.content, props.style ?? null]}
    >
      {props.children}
    </View>
  );
}

/** An item's title. */
export function ItemTitle(props: ItemTitleProps) {
  const [, rest] = split(props, ["class", "classList", "style", "children"]);
  const size = ItemSizeContext();
  const look = () => lookClasses(itemLook.title(size()));
  return (
    <Text
      {...rest}
      class={joinClass(
        joinClass(look().class, fillInkClass(control("list").selectedInk, "group-selected")),
        props.class,
      )}
      classList={props.classList}
      style={[look().rest, props.style ?? null]}
    >
      {props.children}
    </Text>
  );
}

/** A quieter line under an item's title. */
export function ItemDescription(props: ItemDescriptionProps) {
  const [, rest] = split(props, ["class", "classList", "style", "children"]);
  const size = ItemSizeContext();
  const look = () => lookClasses(itemLook.description(size()));
  return (
    <Text
      {...rest}
      class={joinClass(look().class, props.class)}
      classList={props.classList}
      style={[look().rest, props.style ?? null]}
    >
      {props.children}
    </Text>
  );
}

/** What sits at an item's end. */
export function ItemActions(props: ItemActionsProps) {
  const [, rest] = split(props, ["class", "classList", "style", "children"]);
  return (
    <View
      {...rest}
      class={props.class}
      classList={props.classList}
      style={[itemLook.actions, props.style ?? null]}
    >
      {props.children}
    </View>
  );
}

/** A line across the row above its content. */
export function ItemHeader(props: ItemHeaderProps) {
  const [, rest] = split(props, ["class", "classList", "style", "children"]);
  return (
    <View
      {...rest}
      class={props.class}
      classList={props.classList}
      style={[itemLook.full, props.style ?? null]}
    >
      {props.children}
    </View>
  );
}

/** A line across the row under its content. */
export function ItemFooter(props: ItemFooterProps) {
  const [, rest] = split(props, ["class", "classList", "style", "children"]);
  return (
    <View
      {...rest}
      class={props.class}
      classList={props.classList}
      style={[itemLook.full, props.style ?? null]}
    >
      {props.children}
    </View>
  );
}

// Private item look

/** An item's parts as the styles they wear: spread each one. */
interface ItemLook {
  /** A list of items: a column, its rows `density.gap` apart. */
  readonly group: ViewStyle;
  /** A hairline between items, room above and below it. */
  readonly separator: ViewStyle;
  /** A row: `variant` picks its surface, `size` its padding and gaps. */
  item(variant: ItemVariant, size: ItemSize): ViewStyle;
  /** What sits before the content: the icon's tile or the image's frame, out of the row's
   * selection (art and an icon say nothing a copy needs). */
  media(variant: ItemMediaVariant, size: ItemSize): ViewStyle;
  /** The title and its description: a column that takes the room the row leaves. */
  readonly content: ViewStyle;
  title(size: ItemSize): TextStyle;
  description(size: ItemSize): TextStyle;
  /** The controls at the row's end: a button or a menu, out of the row's selection. */
  readonly actions: ViewStyle;
  /** A line across the row before its content (a title and a trailing word). */
  readonly full: ViewStyle;
}

/**
 * An item family's look, after shadcn/ui's secondary `Item`, written from the
 * theme's roles: a row with the page's density in its padding and its gaps
 * (`density.pad`, 14 or 16), corners of the theme's control tier (`shape.control`),
 * the title in the text colour at the labels' size and medium weight, the
 * description a step quieter and muted, wrapping to two lines. `default`
 * draws no surface, `outline` the hairline edge of a surface, and `muted` the
 * muted fill (`colors.muted`, shadcn's `bg-muted`): a well that reads on a
 * card and on the page, in either appearance. An icon's tile is a control's box
 * plus 12, on the well with a hairline edge; an image's frame is a square that
 * clips. The terminal draws rows one row high, with no surface and no tile.
 */
const itemLook: ItemLook = {
  get group(): ViewStyle {
    return terminal ? terminalGroup() : pointerGroup();
  },
  get separator(): ViewStyle {
    return terminal ? terminalSeparator() : pointerSeparator();
  },
  item: (variant: ItemVariant, size: ItemSize): ViewStyle =>
    terminal ? terminalItem() : pointerItem(variant, size),
  media: (variant: ItemMediaVariant, size: ItemSize): ViewStyle => {
    if (terminal || variant === "default") return plainMedia();
    // A control's box plus 12; `lg` takes the next icon role and height step (no larger theme
    // value exists above the default tile). Read here so a theme switch redraws the tile.
    const lift = size === "lg" ? controlHeight.lg - controlHeight.md : 0;
    const iconTile = (size === "lg" ? metrics.icon.lg : controlSize.control) + 12;
    // A row's own least height less 8.
    const imageTile = controlSize.row - 8 + lift;
    return variant === "icon" ? iconMedia(iconTile) : imageMedia(imageTile);
  },
  get content(): ViewStyle {
    return {
      flexGrow: 1,
      flexShrink: 1,
      // A row that wraps (`flexWrap`, for its header and its footer) breaks the line by the
      // items' base sizes before it shrinks any of them: a base of 0 is what lets the content
      // take the room left of the controls and wrap its text inside it.
      flexBasis: 0,
      flexDirection: "column",
      gap: 2,
    };
  },
  title: (size: ItemSize): TextStyle => ({
    alignSelf: "flex-start",
    // `lg` steps from the label role to the title role; the terminal keeps its grid size.
    fontSize: size === "lg" && !terminal ? font.size("title") : controlSize.label,
    fontWeight: font.weight("label"),
    color: colors.foreground,
  }),
  description: (size: ItemSize): TextStyle => ({
    // `lg` steps from detail to body; the terminal keeps its grid size.
    fontSize: size === "lg" && !terminal ? font.size("body") : controlSize.detail,
    color: colors.mutedForeground,
    // Two lines, as shadcn's `line-clamp-2`: a third is cut with an ellipsis.
    numberOfLines: 2,
  }),
  get actions(): ViewStyle {
    // A row of controls: they take presses, not part of a copy of the row.
    return {
      flexShrink: 0,
      flexDirection: "row",
      alignItems: "center",
      gap: 8,
      userSelect: "none",
    };
  },
  get full(): ViewStyle {
    return {
      flexBasis: "100%",
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "space-between",
      gap: 8,
    };
  },
};

// Private helpers & looks

/** A row's padding and gaps: `sm` takes four points off, `lg` adds four; no larger density step
 * exists, so `lg` continues the sm/default difference symmetrically. */
const rowBox = (size: ItemSize) =>
  size === "sm"
    ? { paddingVertical: density.pad - 4, paddingHorizontal: density.pad, gap: 10 }
    : size === "lg"
      ? { paddingVertical: density.pad + 4, paddingHorizontal: density.pad, gap: density.gap + 6 }
      : { paddingVertical: density.pad, paddingHorizontal: density.pad, gap: density.gap + 2 };

/** A list of items with a pointer or a touch screen: a column, `density.gap` apart. */
function pointerGroup(): ViewStyle {
  return {
    flexDirection: "column",
    gap: density.gap,
    width: "100%",
  };
}

/** A hairline between items, 4 points above and below. */
function pointerSeparator(): ViewStyle {
  return {
    height: stroke.hairline,
    backgroundColor: colors.line,
    marginVertical: 4,
  };
}

/** A row with a pointer or a touch screen: its surface, its padding, wrapping for a header and a footer. */
function pointerItem(variant: ItemVariant, size: ItemSize): ViewStyle {
  return {
    ...rowBox(size),
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "center",
    minHeight: controlSize.row,
    ...rounded(shape.control),
    borderWidth: stroke.hairline,
    borderColor: variant === "outline" ? colors.border : "transparent",
    backgroundColor: variant === "muted" ? colors.muted : "transparent",
  };
}

/** Media with no tile: the app's own avatar or dot, never shrunk. */
function plainMedia(): ViewStyle {
  return { flexShrink: 0, alignItems: "center", justifyContent: "center", userSelect: "none" };
}

/** An icon's tile: a square well with a hairline edge. */
function iconMedia(side: number): ViewStyle {
  return {
    flexShrink: 0,
    width: side,
    height: side,
    alignItems: "center",
    justifyContent: "center",
    ...rounded(shape.control),
    borderWidth: stroke.hairline,
    borderColor: colors.border,
    backgroundColor: surface("inset").style.backgroundColor,
    userSelect: "none",
  };
}

/** An image's frame: a square that clips. */
function imageMedia(side: number): ViewStyle {
  return {
    flexShrink: 0,
    width: side,
    height: side,
    alignItems: "center",
    justifyContent: "center",
    overflow: "hidden",
    ...rounded(shape.control),
    backgroundColor: surface("inset").style.backgroundColor,
    userSelect: "none",
  };
}

// Terminal

/** A list of items in the terminal: a column with no gap (the rows are the gap). */
function terminalGroup(): ViewStyle {
  return {
    flexDirection: "column",
    gap: 0,
    width: "100%",
  };
}

/** A hairline between items, with no room around it. */
function terminalSeparator(): ViewStyle {
  return {
    height: stroke.hairline,
    backgroundColor: colors.line,
    marginVertical: 0,
  };
}

/** A row in the terminal: one row high, one column between its parts, no surface and no tile. */
function terminalItem(): ViewStyle {
  return {
    flexDirection: "row",
    alignItems: "center",
    gap: metrics.control.gap,
    minHeight: controlSize.row,
  };
}
