// A toggle: the `Toggle` and its look (`toggleLook`, `toggleSizes`), the label and glyph
// helpers it shares with apps (`toggleLabel`, `toggleGlyph`), and `ToggleGroup`, a row or column of
// them on the inset track (`toolbarTrack` in `lib/surface.tsx`).
// Derived from NSH examples/nsh-gallery-ui (Apache-2.0, © Longbridge); modified. See NOTICE.

import type { JSX, TextStyle, ViewStyle } from "nsh";
import { context, split, Text } from "nsh";
import {
  Toggle as BaseToggle,
  ToggleGroup as BaseToggleGroup,
  type ToggleGroupProps as BaseToggleGroupProps,
  type ToggleProps as BaseToggleProps,
} from "nsh/base";

import {
  buttonCorner,
  colors,
  control,
  controlHeight,
  feedback,
  font,
  iconSize,
  rounded,
  stroke,
  terminal,
} from "../../lib/ui/theme";
import { disabledFadeClass, enabledStateClass } from "../../lib/ui/feedback";
import { joinFieldState } from "../../lib/ui/field-state";
import { selectionHaptic } from "../../lib/ui/haptics";
import { Icon, type IconSource } from "../../lib/ui/icons";
import { inkClass, joinClass, lookClasses, weightClass } from "../../lib/ui/look";
import { buttonStateTransition, pressSink } from "../../lib/ui/motion";
import {
  PressStretchContent,
  pressStretch,
  pressStretchControl,
  pressStretchOwnsPress,
  withoutPressTransform,
} from "../../lib/ui/press-stretch";
import { baseChange, createControllable, type ChangeDetails } from "../../lib/ui/state";
import { toolbarTrack } from "../../lib/ui/surface";
import { type Live, pointer, read } from "../../lib/ui/utils";

/** A toggle's size: the theme's three heights, `default` the middle (`sm` and `lg` the steps under
 * and over it). */
export type ToggleSize = "sm" | "default" | "lg";

/** A toggle's variants: `default` bare while off, `outline` on a field's edge while off, `tint` a
 * field's edge while off and a wash of the theme's chosen tint while on (a reaction chip). */
export type ToggleVariant = "default" | "outline" | "tint";

/** Options of `toggleLook`, `toggleLabel` and `toggleGlyph` (the same object for all three). */
export interface ToggleLookOptions {
  /** Default `default`. */
  size?: Live<ToggleSize | undefined>;
  /** `default`: bare while off, a toolbar's tool. `outline`: on a field's
   * edge while off, a toggle standing on its own among buttons. `tint`: on
   * that edge while off, a wash of the theme's tint (`button.tint`) while
   * on, its label's ink the same in both states. */
  variant?: ToggleVariant;
  /** It carries a text label (beside its icon or alone): padded at its
   * sides rather than a square. */
  text?: boolean;
  /** For a `Button` or a popup's trigger that shows as on (what it opens
   * is open, a mode it starts is running): the on fill and its ink as
   * classes, no hover. A `Toggle` needs none of it: its `pressed` state
   * follows its `pressed`. */
  on?: Live<boolean | undefined>;
  /** No hover and no press feedback; the theme's disabled face, or dimmed
   * by the theme's disabled content opacity (`disabledFadeClass`). */
  disabled?: Live<boolean | undefined>;
  /** Its icon draws filled (in the glyph's ink) while pressed, stroked while
   * off (`Toggle`'s `iconFill`). */
  fill?: Live<boolean | undefined>;
  /** More style (a flex, a width, a margin), over the look's. */
  style?: Live<ViewStyle | undefined>;
}

/** The sizes of a size: the side (the height, and the width of an icon-only toggle), the icon's and the label's size, the padding of a toggle with text. */
export interface ToggleDimensions {
  side: number;
  icon: number;
  text: number;
  pad: number;
}

/**
 * `nsh/base`'s Toggle in the look of `toggleLook`. Every base prop passes through; the style
 * props go over the look's. A string child is the label; anything else is drawn as given.
 */
export type ToggleProps = Omit<BaseToggleProps, "children" | "onChange"> & {
  /** Pressed at first, while `pressed` is not set (uncontrolled).
   * @default false
   */
  defaultPressed?: boolean;
  /** Default `default`: bare while off. `outline`: on a field's edge while off.
   * `tint`: on that edge while off, a wash of the theme's tint while on.
   * @default "default"
   */
  variant?: ToggleVariant;
  /** Default `default`.
   * @default "default"
   */
  size?: ToggleSize;
  /**
   * It carries a text label, beside its icon or alone: padded at its sides rather than a
   * square (`toggleLook`'s `text`). A string child says so; an icon and a label drawn as
   * children say it here.
   */
  text?: boolean;
  /** An icon before the label (or alone): a lucide `IconNode`, or an image source, such as a set's
   * SVG `data:` URI. Drawn in `toggleGlyph`'s size and ink, the label's color while on. The
   * terminal draws no icon: a toggle with no label there shows its `accessibilityLabel` instead,
   * or nothing. */
  icon?: IconSource;
  /**
   * The `icon` draws filled while pressed, stroked while off (`Icon`'s `fill`, in the glyph's own
   * ink): a star that fills when chosen. An image source fills through its alpha; a lucide node
   * fills its paths. Every variant takes it.
   * @default false
   */
  iconFill?: boolean;
  /** A string is the label, in `toggleLabel`'s type; anything else is drawn as given. A string
   * label is also the toggle's name for screen readers, unless `accessibilityLabel` says otherwise.
   * A label that changes with a signal is a `Text` of `toggleLabel()` child, with `text` set. */
  children?: string | JSX.Element;
  /**
   * Runs when the toggle wants to change: a press or a controller. `details.reason` is `"none"`
   * when only `nsh/base` reported it. A toggle inside a `ToggleGroup` with a `value` changes its
   * group instead: the group's `onValueChange` reports it.
   */
  onPressedChange?: (pressed: boolean, details: ChangeDetails) => void;
  /**
   * The toggle's value among a `ToggleGroup`'s: whether it is pressed is the group's `value`
   * holding it. Without one it is a toggle of its own, pressed by its `pressed`.
   */
  value?: string;
};

/** Why a `ToggleGroup`'s value changed: a press of one of its toggles. */
export type ToggleGroupChangeReason = "itemPress";

/**
 * `nsh/base`'s ToggleGroup, holding which of its toggles are pressed. Every base prop passes
 * through except `axis`, which `orientation` names; `style` goes over the look's.
 *
 * The group owns the selection: pressing a toggle asks it, and the toggles' own `pressed` do not
 * apply inside. One at a time by default; `multiple` for any number; `deselectable={false}` keeps
 * one pressed. Default `inset` wears `toolbarTrack`; set `inset={false}` inside a `Toolbar` that
 * already has the track.
 */
export type ToggleGroupProps = Omit<BaseToggleGroupProps, "axis"> & {
  /** The values of the pressed toggles (the app's). */
  value?: string[];
  /** The values pressed at first, until the group's own value changes (uncontrolled).
   * @default []
   */
  defaultValue?: string[];
  /** Runs when the pressed toggles change: `details.reason` is `"itemPress"`. */
  onValueChange?: (value: string[], details: ChangeDetails<ToggleGroupChangeReason>) => void;
  /** Any number pressed at once (a set of text marks). Default false: pressing one unpresses the
   * others (an alignment).
   * @default false
   */
  multiple?: boolean;
  /** Pressing a pressed toggle unpresses it. Default true; false keeps one pressed.
   * @default true
   */
  deselectable?: boolean;
  /** The direction the toggles run.
   * @default "horizontal"
   */
  orientation?: "horizontal" | "vertical";
  /** Default true: the inset track. False inside a Toolbar that already has the track.
   * @default true
   */
  inset?: boolean;
};

/** What a toggle inside a group asks for the toggle's value: is it pressed, and to press it. */
type ToggleGroupContextValue = {
  value: () => string[];
  press: (value: string, pressed: boolean) => void;
};

const ToggleGroupContext = context<ToggleGroupContextValue | null>(null);

/** A toggle of a `variant` and a `size`. `pressed` (a base prop) shows it as on, or the `value` it
 * has among its `ToggleGroup`'s. */
export function Toggle(props: ToggleProps) {
  const [, rest] = split(props, [
    "variant",
    "size",
    "text",
    "icon",
    "iconFill",
    "children",
    "style",
    "hoverStyle",
    "activeStyle",
    "focusVisibleStyle",
    "pressedStyle",
    "disabledStyle",
    "hitSlop",
    "onPressDown",
    "onPressUp",
    "pressed",
    "defaultPressed",
    "value",
    "onPressedChange",
  ]);
  // The pressed state of a toggle in a group is the group's to say; a toggle of its own keeps its
  // `pressed` when given, or its own from `defaultPressed`. Read where it is used, so it follows
  // the group's value.
  const group = ToggleGroupContext();
  const value = props.value;
  const state = createControllable<boolean>({
    get value() {
      return props.pressed;
    },
    defaultValue: props.defaultPressed ?? false,
    onValueChange: (next, details) => props.onPressedChange?.(next, details),
  });
  const pressed = () => (group && value != null ? group.value().includes(value) : state.value());
  const change: NonNullable<BaseToggleProps["onChange"]> = (event) => {
    if (group && value != null) {
      group.press(value, event.pressed);
      return;
    }
    if (!props.disabled && pressed() !== event.pressed) selectionHaptic();
    state.setValue(event.pressed, baseChange());
  };
  // children-lint: a string label and its kind; padding and drawn text are re-read when it changes.
  const readKids = () => props.children;
  const options: ToggleLookOptions = {
    size: () => props.size,
    variant: props.variant,
    get text() {
      return props.text ?? typeof readKids() === "string";
    },
    on: pressed,
    disabled: () => props.disabled,
    fill: () => props.iconFill,
  };
  const look = toggleLook(options);
  const stretch = pressStretch({ compact: true });
  return (
    <BaseToggle
      {...rest}
      {...pressStretchControl(stretch, props, look)}
      class={joinClass(look.class, props.class)}
      pressed={pressed()}
      onChange={change}
      pressedStyle={[look.pressedStyle, props.pressedStyle ?? null]}
    >
      <PressStretchContent
        stretch={stretch}
        layout={TOGGLE_CONTENT}
        host={[look.style, props.style ?? null]}
        hostClass={props.class}
      >
        {toggleContent(props, options)}
      </PressStretchContent>
    </BaseToggle>
  );
}

/**
 * The state of the toggles in a row (or column): which are pressed, and the track's look. The look
 * is read where the style is applied, not held in a variable: `toolbarTrack` reads the theme's
 * colors and radius there (tokens are values, so a look built once in the body would keep the
 * build-time ones when the app switches theme).
 */
export function ToggleGroup(props: ToggleGroupProps) {
  const [, rest] = split(props, [
    "value",
    "defaultValue",
    "onValueChange",
    "multiple",
    "deselectable",
    "disabled",
    "style",
    "orientation",
    "inset",
  ]);
  const vertical = () => props.orientation === "vertical";
  // A wrapping field's `disabled` disables the group, and every toggle in it.
  const field = joinFieldState({ disabled: () => !!props.disabled });
  const selection = createControllable<string[], ToggleGroupChangeReason>({
    // Read the app's `value` where the selection is read: the group follows it on every render.
    get value() {
      return props.value;
    },
    defaultValue: props.defaultValue ?? [],
    onValueChange: props.onValueChange,
  });
  const multiple = () => !!props.multiple;
  const deselectable = () => props.deselectable !== false;
  // A press asks the group: add it (one at a time, or any number), or take it out unless that
  // would leave the group with none pressed.
  const press = (item: string, pressed: boolean) => {
    const before = selection.value();
    const next = pressed
      ? multiple()
        ? before.includes(item)
          ? before
          : [...before, item]
        : [item]
      : deselectable() || before.length > 1
        ? before.filter((value) => value !== item)
        : before;
    // A press the group refuses (the last one, kept) is no change: nothing reported, no haptic.
    if (next.length === before.length && next.every((value, i) => value === before[i])) return;
    selectionHaptic();
    selection.setValue(next, { reason: "itemPress" });
  };
  // The track's look as the class an app's `class` restyles and the style a class cannot say (a
  // shadow). Read where it is applied: `toolbarTrack` reads the theme's colors and radius.
  const track = () =>
    lookClasses(
      props.inset === false ? groupChrome(vertical()) : toolbarTrack({ vertical: vertical() }),
    );
  return (
    <ToggleGroupContext.Provider value={{ value: selection.value, press }}>
      <BaseToggleGroup
        {...rest}
        axis={vertical() ? "vertical" : "horizontal"}
        class={joinClass(track().class, props.class)}
        disabled={field.disabled()}
        style={[track().rest, props.style ?? null]}
      />
    </ToggleGroupContext.Provider>
  );
}

/**
 * What a toggle draws: its icon (`toggleGlyph`), its string label (`toggleLabel`) or both, in the
 * row `TOGGLE_CONTENT` lays out. Custom children are drawn as given, after the icon; a string
 * child follows its signal, and an element label that needs the label's padding sets `text`.
 *
 * The terminal draws no icons: an icon-only toggle shows its `accessibilityLabel` there, in the
 * label's type, or nothing when it has no name.
 */
function toggleContent(props: ToggleProps, options: ToggleLookOptions) {
  // Called from the toggle's reactive child, so the string is re-read when it changes.
  const kids = props.children;
  const icon = props.icon;
  if (terminal && icon && typeof kids !== "string") {
    return props.accessibilityLabel ? (
      <Text style={toggleLabel(options)}>{props.accessibilityLabel}</Text>
    ) : null;
  }
  const glyph = icon ? (
    <Icon icon={icon} {...toggleGlyph(() => !!read(options.on), options)} />
  ) : null;
  if (typeof kids === "string") {
    return (
      <>
        {glyph}
        <Text style={toggleLabel(options)}>{kids}</Text>
      </>
    );
  }
  return (
    <>
      {glyph}
      {kids}
    </>
  );
}

/** The row a toggle's icon and label sit in: the look's own layout, and the stretch's counter-scale's. */
const TOGGLE_CONTENT: ViewStyle = {
  flexDirection: "row",
  alignItems: "center",
  justifyContent: "center",
  gap: 6,
};

/**
 * A toggle's sides, icon and label sizes and paddings, by size: compact with a pointer, roomier on
 * a touch screen. The side is the theme's `size.height`, the icon its `icon.size` and the label a
 * type role, all read where they are used so they follow `selectTheme`; the padding is the
 * toggle's own (no scale has a step for it).
 *
 * density: the padding is the toggle's own 8 / 10 / 12 with a pointer and 10 / 12 / 14 on touch;
 * no `metrics.control.padding` step has a second tier (`8/8`, and 6/8 in WinUI) and no
 * `metrics.density.pad` one is 8/10.
 *
 * Exported for a container that measures its tools itself (`Toolbar` budgets its folding by the
 * default side); a view that only sizes itself to a toggle reads the theme's roles instead, so it follows
 * `selectTheme`.
 */
export const toggleSizes: Record<ToggleSize, ToggleDimensions> = {
  sm: {
    get side() {
      return controlHeight.sm;
    },
    get icon() {
      return iconSize.sm;
    },
    get text() {
      return font.size("detail");
    },
    pad: pointer ? 8 : 10,
  },
  default: {
    get side() {
      return controlHeight.md;
    },
    get icon() {
      return iconSize.md;
    },
    get text() {
      return font.size("body");
    },
    pad: pointer ? 10 : 12,
  },
  lg: {
    get side() {
      return controlHeight.lg;
    },
    get icon() {
      return iconSize.lg;
    },
    get text() {
      return font.size("label");
    },
    pad: pointer ? 12 : 14,
  },
};

/**
 * A toggle's props: its classes and its states. A square the theme's middle height across (`sm`
 * and `lg` its steps under and over), padded at its sides when it carries text, its corners a
 * quarter of its side; a hit slop makes a touch target 44 points. Off, a default toggle is bare
 * and an `outline` or a `tint` sits on a field's edge; on (`aria-pressed:`), a default toggle
 * takes the chosen ground (`control("button").pressed.style`, the accent unless a theme says
 * otherwise) and its ink (`control("button").pressed.ink`), a fill that stands off its surface in both appearances,
 * further than the hover's whisper of the text color. A `tint` instead takes a wash of the
 * theme's tint (`control("button").tint.style`, the `primary` at two alpha shares) and keeps
 * the text's ink in both states, so a colour emoji in its label stays a picture; its glyph takes
 * the `primary` while on. Pressed it sinks by `press.compactScale`
 * (none with reduced motion). Keyboard focus: `feedback.focusRing()`. Disabled: the
 * theme's face where it replaces one, dimmed otherwise, no hover or press. The ground and the
 * label's ink and weight are classes on the toggle (`aria-pressed:` while on), so a label or an
 * icon drawn inside inherits them and an app's `class` overrides them.
 */
function toggleLook(o?: ToggleLookOptions) {
  const outline = o?.variant === "outline";
  const tint = o?.variant === "tint";
  // The hover and press looks, split in `class` and `rest` where the toggle reads them.
  const hover = (): ViewStyle | undefined => {
    if (read(o?.disabled)) return undefined;
    // A tint's wash is the state itself: nothing hovers it while it is on.
    if (tint) return read(o?.on) ? undefined : feedback.hoverStyle();
    if (feedback.hoverOverlay > 0) {
      return read(o?.on) ? feedback.hoverStyle("primary-foreground") : feedback.hoverStyle();
    }
    return read(o?.on) ? undefined : feedback.hoverStyle();
  };
  const active = (): ViewStyle | undefined => {
    if (read(o?.disabled)) return undefined;
    const on = !!read(o?.on);
    const pressed =
      feedback.pressOverlay > 0
        ? feedback.press(on ? "primary" : "surface", {
            // The chosen ink, which a tint keeps at the text's in both states.
            compact: true,
            ink: on && !tint ? "primary-foreground" : "foreground",
          }).activeStyle
        : pressSink({ compact: true }).activeStyle;
    return pressStretchOwnsPress() ? withoutPressTransform(pressed) : pressed;
  };
  return {
    get class(): string {
      const on = !!read(o?.on);
      const disabled = !!read(o?.disabled);
      // A theme that replaces the face of a disabled control paints its own: it wins over the
      // on fill, so the on states are left out.
      const split = disabled && feedback.disabled.replaceFace;
      const face: ViewStyle = {
        ...rounded(buttonCorner(read(o?.size) ?? "default")),
        borderWidth: stroke.control,
        ...(outline || tint
          ? { borderColor: control("button").outlineEdge, backgroundColor: "transparent" }
          : { borderColor: "transparent" }),
      };
      const classes: (string | undefined)[] = [lookClasses(face).class];
      if (!split) classes.push(lookClasses(onFill(o), "aria-pressed").class);
      // The off ink at rest, the on ink under `aria-pressed:`: an app's own `aria-pressed:text-…`,
      // written after it, restyles the label and the glyph's container while on (a tint is not
      // inherited, so `toggleGlyph` is told the colour too). One ink while disabled, where a
      // `disabled:` class does not order against the press or the selected one.
      if (disabled) {
        classes.push(inkClass(feedback.disabled.ink));
      } else if (tint) {
        // One ink in both states: a text colour that changes with the state is painted as a
        // SourceIn, which turns a colour emoji in the label into a silhouette.
        classes.push(inkClass(colors.foreground));
      } else {
        classes.push(inkClass(colors.mutedForeground), inkClass(onInk(), "aria-pressed"));
      }
      classes.push(weightClass(font.weight("label")));
      if (split) {
        // The theme's disabled face: an on toggle takes it whole, a bare one stays bare and an
        // outline or tint keeps the theme's edge, as the material path does.
        const off = feedback.disabled.style;
        const replaced = on
          ? off
          : outline || tint
            ? {
                backgroundColor: "transparent",
                borderColor: typeof off.borderColor === "string" ? off.borderColor : colors.border,
                boxShadow: "none",
              }
            : { backgroundColor: "transparent", borderColor: "transparent", boxShadow: "none" };
        classes.push(lookClasses(replaced, "disabled").class);
      }
      classes.push(
        enabledStateClass(disabled, hover(), "hover") ?? "",
        enabledStateClass(disabled, active(), "active") ?? "",
      );
      classes.push(disabledFadeClass());
      return classes.filter(Boolean).join(" ");
    },
    get style(): ViewStyle {
      const dims = dimensions(o);
      return {
        // The terminal sizes it to its label, which it never breaks: a
        // track too narrow for its tools wraps them instead.
        minWidth: terminal ? undefined : dims.side,
        height: terminal ? undefined : dims.side,
        flexShrink: terminal ? 0 : undefined,
        paddingHorizontal: o?.text ? dims.pad : 0,
        ...TOGGLE_CONTENT,
        ...buttonStateTransition(),
        ...read(o?.style),
      };
    },
    get pressedStyle(): ViewStyle {
      // Only the chosen ground's depth: its fill and edge are the `aria-pressed:` classes below,
      // and a style prop would beat an app's own state class. A shadow is the one part no class draws.
      // A tint's wash is flat: it takes no chosen surface's shadow under it.
      return {
        boxShadow:
          o?.variant === "tint" ? "none" : (control("button").pressed.style.boxShadow ?? "none"),
      };
    },
    get hoverStyle(): ViewStyle | undefined {
      return lookClasses(hover()).rest;
    },
    get activeStyle(): ViewStyle | undefined {
      return lookClasses(active()).rest;
    },
    get focusVisibleStyle(): ViewStyle {
      return feedback.focusRing();
    },
    get hitSlop(): number | undefined {
      return feedback.touchSlop(dimensions(o).side);
    },
  };
}

/**
 * The label of a `toggleLook` of the same options: the theme's `body` type role (`sm` `detail`,
 * `lg` `label`). Its ink and its weight are the toggle's classes, which the label inherits (muted
 * while off, the chosen ink while on, the text's ink in both states on a `tint`); a view that
 * draws its own toggle's label leaves `color` and `fontWeight` unset so it follows.
 */
export function toggleLabel(o?: ToggleLookOptions): TextStyle {
  return {
    get fontSize() {
      return dimensions(o).text;
    },
  };
}

/** An icon in a `toggleLook` (`<Icon {...toggleGlyph(pressed)} />`): the theme's `icon.size` step of the size, muted while off, the chosen ink while on (a tint's `primary`), filled while pressed when the look's `fill` is set. */
export function toggleGlyph(pressed: Live<boolean | undefined>, o?: ToggleLookOptions) {
  return {
    get size() {
      return dimensions(o).icon;
    },
    get tint() {
      return ink(pressed, o);
    },
    get fill() {
      return read(o?.fill) === true && read(pressed) === true;
    },
  };
}

// Private helpers

/** The ground a toggle wears while on: the chosen ground (`button.pressed.face`), or a tint's wash (`button.tint`) with its edge, as the style that paints it. */
function onFill(o?: ToggleLookOptions): ViewStyle {
  if (o?.variant === "tint") return { ...control("button").tint.style };
  return { borderColor: "transparent", ...control("button").pressed.style };
}

/** The ink of a toggle's content while on: the selected color, or the text's when the theme names none. */
const onInk = () => control("button").pressed.ink || colors.foreground;

const dimensions = (o?: ToggleLookOptions) => toggleSizes[read(o?.size) ?? "default"];

/** The ink of a toggle's glyph: the chosen ink while on (a tint's `primary`), muted while off, disabled ink when disabled apart. */
const ink = (pressed: Live<boolean | undefined>, o?: ToggleLookOptions) => {
  if (read(o?.disabled)) return feedback.disabled.ink;
  if (!read(pressed)) return colors.mutedForeground;
  return o?.variant === "tint" ? colors.primaryInk : onInk();
};

/** Tools in a row (or column), matching `toolbarTrack`'s gap when not inset. */
function groupChrome(column?: boolean): ViewStyle {
  return {
    flexDirection: column ? "column" : "row",
    alignItems: "center",
    gap: 2,
  };
}
