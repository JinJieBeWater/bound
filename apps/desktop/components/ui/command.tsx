// Command: the palette's parts (`CommandRow`, `CommandHeading`, `CommandEmpty`) and the `Command`
// that wears its look.
// Derived from NSH examples/nsh-gallery-ui (Apache-2.0, © Longbridge); modified. See NOTICE.

import type { InputStyle, StyleProp, TextStyle, ViewStyle } from "nsh";
import { computed, platform, signal, split, Text, View } from "nsh";
import {
  Command as BaseCommand,
  type CommandEntry,
  type CommandGroup,
  type CommandItem,
  type CommandProps as BaseCommandProps,
  type CommandRef,
} from "nsh/base";
import { t } from "nsh/i18n";

import { colors, control, rounded, stroke, terminal, font } from "../../lib/ui/theme";
import { Kbd } from "./kbd";
import { disabledClass, fillInkClass, pressedClass } from "../../lib/ui/feedback";
import { Check, Icon, Search, type IconSource } from "../../lib/ui/icons";
import { hairlineSize, joinClass, lookClasses, strokeWidthClass } from "../../lib/ui/look";
import { motionClass } from "../../lib/ui/motion";
import { itemRadius, itemSpacing, listPadding, popupSurface, rowVerticalPad } from "../../lib/ui/popup";
import { controlSize } from "../../lib/ui/sizes";
import { baseChange, type ChangeDetails } from "../../lib/ui/state";
import { typeClass } from "../../lib/ui/typography";

/** Every prop of `nsh/base` Command, its row choice in the standard's form. */
export type CommandProps = Omit<BaseCommandProps, "onSelect"> & {
  /** The row the user chose: its id; `details` says how (`reason: "none"`: `nsh/base` carries no
   * reason for a choice). */
  onSelect?: (id: string, details: ChangeDetails) => void;
};

/** A command of the palette (`items`), from `nsh/base`. */
export type { CommandItem };

/** A row as `renderItem` draws it: what it is, never its state, from `nsh/base`. */
export type { CommandEntry };

/** A section's header as `renderGroup` draws it, from `nsh/base`. */
export type { CommandGroup };

/** The palette's ref (`focus`, `highlight`, `matchedCount`), from `nsh/base`. */
export type { CommandRef };

/** A shortcut's keys, as hints show them here (`entry.shortcutLabel`): the library's one keycap, `kbd`'s. */
function CommandKeys(props: {
  label: string;
  /** Tailwind classes on the key, after `Kbd`. */
  class?: string;
  /** Tailwind classes toggled on the key. */
  classList?: Record<string, boolean | null | undefined>;
  /** Over the key. */
  style?: StyleProp<ViewStyle>;
}) {
  return (
    <Kbd class={props.class} classList={props.classList} style={props.style}>
      {props.label}
    </Kbd>
  );
}

/** A section's heading: small capitals in the muted text color. */
export function CommandHeading(props: {
  group: CommandGroup;
  /** Tailwind classes on the heading. The look is style, so these stand alone. */
  class?: string;
  /** Tailwind classes toggled on the heading. */
  classList?: Record<string, boolean | null | undefined>;
  /** Over the heading. */
  style?: StyleProp<TextStyle>;
}) {
  return (
    // Small capitals: a caption header, tracked out a little to read as a label.
    <Text
      class={joinClass("text-muted-foreground", props.class)}
      classList={props.classList}
      style={[
        {
          fontSize: font.size("caption"),
          fontWeight: font.weight("title"),
          letterSpacing: 0.6,
        },
        props.style ?? null,
      ]}
    >
      {props.group.heading.toLocaleUpperCase()}
    </Text>
  );
}

/**
 * A row's content: an icon, the label (and a `detail` under it), a `note`
 * at the end, the shortcut's keys with a pointer, and a check for the
 * item in effect. The icon and label take the accent ink while
 * highlighted (`group-focus:`).
 */
export function CommandRow(props: {
  entry: CommandEntry;
  /** The row's icon: a lucide `IconNode`, or an image source, such as a set's SVG `data:` URI. */
  icon?: IconSource;
  detail?: string;
  note?: string;
  /** Tailwind classes on the row, after its layout. */
  class?: string;
  /** Tailwind classes toggled on the row. */
  classList?: Record<string, boolean | null | undefined>;
  /** Over the row. */
  style?: StyleProp<ViewStyle>;
}) {
  return (
    <View
      class={props.class}
      classList={props.classList}
      style={[
        {
          // A second line of text takes the row past its least height, so the row asks for density's height.
          minHeight: props.detail ? size.row : size.rowSm,
          paddingVertical: rowVerticalPad(),
          flexDirection: "row",
          alignItems: "center",
          gap: 10,
          paddingHorizontal: itemSpacing.pad,
        },
        props.style ?? null,
      ]}
    >
      {props.icon ? <Icon icon={props.icon} size={16} tint={colors.mutedForeground} /> : null}
      <View style={{ flex: 1, minWidth: 0, gap: 1 }}>
        <Text style={{ fontSize: font.size("body"), numberOfLines: 1 }}>{props.entry.label}</Text>
        {props.detail ? (
          <Text class="text-muted-foreground" style={{ fontSize: size.detail, numberOfLines: 1 }}>
            {props.detail}
          </Text>
        ) : null}
      </View>
      {props.note ? (
        <Text
          class="text-muted-foreground"
          style={{ fontSize: size.detail, fontVariant: ["tabular-nums"] }}
        >
          {props.note}
        </Text>
      ) : null}
      {desktop && props.entry.shortcutLabel ? (
        <CommandKeys label={props.entry.shortcutLabel} />
      ) : null}
      {props.entry.checked ? <Icon icon={Check} size={14} tint={colors.primaryInk} /> : null}
    </View>
  );
}

/** What a palette shows while nothing matches. */
export function CommandEmpty(props: {
  label: string;
  /** Tailwind classes on the note. The look is style, so these stand alone. */
  class?: string;
  /** Tailwind classes toggled on the note. */
  classList?: Record<string, boolean | null | undefined>;
  /** Over the note. */
  style?: StyleProp<TextStyle>;
}) {
  return (
    <Text
      class={joinClass("text-muted-foreground", props.class)}
      classList={props.classList}
      style={[
        {
          paddingVertical: 24,
          textAlign: "center",
          fontSize: font.size("body"),
        },
        props.style ?? null,
      ]}
    >
      {props.label}
    </Text>
  );
}

/** A command palette: search field over virtualized, natively filtered rows. */
export function Command(props: CommandProps) {
  const cmd = signal<CommandRef | null>(null);
  const [, rest] = split(props, [
    "ref",
    "onSelect",
    "class",
    "classList",
    "searchBarClass",
    "searchBarStyle",
    "searchClass",
    "searchStyle",
    "listClass",
    "listStyle",
    "itemClass",
    "itemStyle",
    "groupClass",
    "groupStyle",
    "separatorClass",
    "separatorStyle",
    "renderItem",
    "renderGroup",
    "empty",
    "placeholder",
    "searchPrefix",
    "style",
  ]);
  // The overlay's look, read where it is applied: fill, edge, corner and ink are classes, the
  // shadow and the material's blur stay style.
  const material = computed(() => popupSurface({ elevation: false }));
  const overlay = () => {
    const { padding: _padding, ...body } = material();
    return lookClasses(body);
  };
  return (
    <BaseCommand
      {...rest}
      ref={(r) => {
        cmd.set(r);
        if (typeof props.ref === "function") props.ref(r);
      }}
      onSelect={(event) => {
        cmd()?.highlight(event.id);
        props.onSelect?.(event.id, baseChange());
      }}
      class={joinClass(joinClass(commandClasses.root, overlay().class), props.class)}
      classList={props.classList}
      searchBarClass={joinClass(commandClasses.searchBar, props.searchBarClass)}
      searchBarStyle={over(commandSearchBarStyle(), props.searchBarStyle)}
      searchClass={joinClass(commandClasses.search, props.searchClass)}
      searchStyle={over(commandSearchStyle(), props.searchStyle)}
      listClass={props.listClass}
      listStyle={over(commandStyles.list, props.listStyle)}
      itemClass={joinClass(commandClasses.item, props.itemClass)}
      itemStyle={over(commandStyles.item, props.itemStyle)}
      groupClass={joinClass(commandClasses.group, props.groupClass)}
      groupStyle={over(commandStyles.group, props.groupStyle)}
      separatorClass={joinClass(commandClasses.separator, props.separatorClass)}
      separatorStyle={over(commandStyles.separator, props.separatorStyle)}
      placeholder={props.placeholder ?? t("ui.command.placeholder")}
      searchPrefix={
        props.searchPrefix === undefined ? (
          <Icon icon={Search} size={16} tint={colors.mutedForeground} />
        ) : (
          props.searchPrefix
        )
      }
      renderItem={
        props.renderItem === undefined ? (entry) => <CommandRow entry={entry} /> : props.renderItem
      }
      renderGroup={
        props.renderGroup === undefined
          ? (group) => <CommandHeading group={group} />
          : props.renderGroup
      }
      empty={props.empty === undefined ? <CommandEmpty label={t("ui.noResults")} /> : props.empty}
      style={over(overlay().rest ?? {}, props.style)}
    />
  );
}

// Private helpers & looks

const desktop = platform.desktop;

/**
 * The classes of a palette's parts. The highlight is a tint inside the row:
 * the rows fill the list's width, whose scroll view clips what reaches past
 * its sides.
 */
const commandClasses = {
  /**
   * The palette's frame: the overlay surface's fill, edge, corner and material, with no second
   * card and no elevation of its own. The dialog or popover that floats a palette draws the
   * overlay's shadow.
   */
  get root(): string {
    return "overflow-hidden";
  },
  /**
   * The row of the search icon, the field and the spinner. A terminal's
   * field is a raised band: the band spans the row, as the rows' do, and
   * its own padding sets its text where theirs starts.
   */
  searchBar: `flex-row flex-nowrap items-center gap-2 ${strokeWidthClass("bottom", stroke.hairline)} border-line ${terminal ? "" : "px-3"}`,
  /**
   * The search field: shadcn/ui's `h-11` with a pointer (44) and NSH Gallery's taller `h-12` (48)
   * on a touch screen; its text is the `label` role, 14 with a pointer and 15 on touch.
   */
  get search(): string {
    return `min-w-0 flex-1 ${terminal ? "px-2 " : ""}${desktop ? "h-11" : "h-12"} ${typeClass("label", "body")} text-popover-foreground placeholder:text-muted-foreground`;
  },
  /** A section's header: its sides are the group's padding. */
  group: "pt-2.5 pb-1",
  /** Between two sections: its sides are the separator's margin. */
  separator: `my-1 ${hairlineSize(stroke.hairline)} bg-line`,
  /** A row, drawn as a Select or Combobox option is: a transparent edge at rest; while highlighted
   * (`focus:`, the keys or the pointer on it) the official `list.option.highlight` wash and the
   * theme's `list.option.edge`; dimmed while disabled; its corners are the item's radius. */
  get item(): string {
    const option = control("list").option;
    return (
      `group ${strokeWidthClass("all", stroke.hairline)} border-transparent text-popover-foreground ${motionClass("colors")} ` +
      `${option.highlightClass(true)} ${fillInkClass(option.highlightInk, "focus")} ${pressedClass()} ${disabledClass()} ` +
      lookClasses(rounded(itemRadius())).class
    );
  },
};

// Private helpers & looks

/**
 * A palette row's sizes: the theme's tallest control height, and the theme's detail type size. Read
 * where the row is drawn, so a theme switch redraws them.
 */
const size = {
  get row() {
    return controlSize.row;
  },
  get rowSm() {
    // density: NSH Gallery's palette row, 32 with a pointer and the theme's tallest height on
    // touch; `controlHeight.lg` is not 32/48 in every theme (Material 40/56, WinUI 40/48), so the
    // pointer value stays a literal.
    return desktop ? 32 : controlSize.row;
  },
  get detail() {
    return controlSize.detail;
  },
};

/**
 * The theme's list spacing on a palette's parts (`itemSpacing`): the rows' scroll view padded by
 * `listPadding`, a row's corners concentric with the frame (`itemRadius`), a section's header
 * set where the rows' text starts, a separator spanning the list. A terminal's rows span the frame,
 * their text one Cell in.
 */
const commandStyles = {
  get list(): ViewStyle {
    return listPadding();
  },
  get item(): ViewStyle {
    // The radius is the row's class; the curve a class cannot say stays here.
    return lookClasses(rounded(itemRadius())).rest ?? {};
  },
  get group(): ViewStyle {
    return { paddingHorizontal: itemSpacing.pad };
  },
  get separator(): ViewStyle {
    return { marginHorizontal: -itemSpacing.inset };
  },
};

/**
 * The search bar's row, inline. `commandClasses.searchBar` already says `flex-row`, but the bar
 * is built only while `searchable` is on (`nsh/base` wraps it in `when`), and a bar created
 * after mount can miss that class and stack the icon over the field. The inline row does not.
 */
function commandSearchBarStyle(): ViewStyle {
  return {
    flexDirection: "row",
    alignItems: "center",
    flexWrap: "nowrap",
    gap: 8,
  };
}

/**
 * The search field beside the icon: it takes the room left in the row, and its text and
 * placeholder read in the theme's foreground and muted foreground. A class's
 * `placeholder:` does not set `placeholderColor`, so without this the macOS field draws the
 * placeholder at half the text color — near black on a dark card when the text color has not
 * landed either.
 */
function commandSearchStyle(): InputStyle {
  return {
    flexGrow: 1,
    flexShrink: 1,
    flexBasis: 0,
    minWidth: 0,
  };
}

/** The caller's style over the shell's, or the shell's alone when the caller passes nothing. */
function over<T>(under: T, top: StyleProp<T> | undefined): StyleProp<T> {
  return top == null ? under : [under, top];
}
