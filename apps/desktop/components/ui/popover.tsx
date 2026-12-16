// A popover: the parts first. Its panel's surface is `popoverSurface` in `lib/popup`, shared with
// a hover card and a color picker.
// Derived from NSH examples/nsh-gallery-ui (Apache-2.0, © Longbridge); modified. See NOTICE.

import type { JSX, StyleProp, TextProps, ViewProps, ViewRef, ViewStyle } from "nsh";
import { context, split, View } from "nsh";
import {
  Popover as BasePopover,
  type OpenChangeReason,
  type PopoverProps as BasePopoverProps,
} from "nsh/base";

import { type ButtonProps, type ButtonSize, popupTriggerButton } from "./button";
import { joinClass, lookClasses } from "../../lib/ui/look";
import { PopIn, popoverSurface, type PopupPositioning } from "../../lib/ui/popup";
import {
  createOpenState,
  createSlot,
  type OpenState,
  inputSource,
  type Slot,
  type ChangeDetails,
} from "../../lib/ui/state";
import { AsText } from "../../lib/ui/utils";

/** Why a popover closed (`onOpenChange`'s `details.reason`): `nsh/base`'s `OpenChangeReason`, under this part's name. */
export type PopoverOpenChangeReason = OpenChangeReason;

/** The root: it owns whether the popover is open, and the trigger slot. */
export type PopoverProps = {
  /** Controlled; leave it out and the root keeps the state (`defaultOpen`). */
  open?: boolean | null;
  defaultOpen?: boolean;
  children?: JSX.Element;
  onOpenChange?: (open: boolean, details: ChangeDetails<PopoverOpenChangeReason>) => void;
  onOpen?: () => void;
  onClose?: () => void;
  /** The user tried to close it (Escape, a press outside). */
  onCancel?: () => void;
};

/**
 * The panel. Every prop of `nsh/base`'s Popover passes through but the ones the root owns;
 * `popoverSurface` is the surface of the `PopIn` it comes in with, and `class` and `style` go
 * over it (shadcn's `className` on the content). `testID` names that painted surface. `side`
 * (default `bottom`), `align`, `sideOffset` and `collisionPadding` place it as `nsh/base`'s
 * `placement`, `align`, `offset` and `margin` do. `closeOnEscape` and `closeOnPressOutside` are
 * base's.
 */
export type PopoverContentProps = Omit<
  BasePopoverProps,
  | "trigger"
  | "open"
  | "defaultOpen"
  | "onOpenChange"
  | "onOpen"
  | "onClose"
  | "onCancel"
  | "children"
  | "placement"
  | "offset"
  | "margin"
> &
  PopupPositioning & {
    /** The element the panel hangs on, when it is not the trigger (a toolbar button, a search
     * field, any view with a ref); same root, mounted while open. */
    anchor?: ViewRef | null;
    /** A line or two: 12 points of padding and 4 between rows. */
    compact?: boolean;
    /** The panel's width; unset, as wide as its content. */
    width?: number;
    /** Classes of the panel's surface, over `popoverSurface`. */
    class?: string;
    /** Tailwind classes toggled on the panel's surface. */
    classList?: Record<string, boolean | null | undefined>;
    /** The panel's surface, over `popoverSurface` (`{ padding: 0 }` for content that brings its own). */
    style?: StyleProp<ViewStyle>;
    children?: JSX.Element;
  };

/**
 * What opens the popover: a button drawn by the trigger (a string is its label, and an `icon`
 * with no children a square icon button), or any other single element as the trigger itself (its
 * press, focus, hover and open state land on it, no view in between). An element child keeps its
 * own look and press, so the button props (`variant`, `size`, `icon`, `pending`, `disabled`,
 * `expanded`) do not reach it; `class`, `classList`, `style`, `testID` and the accessibility
 * props stay on it as given.
 */
export type PopoverTriggerProps = Omit<ButtonProps, "children" | "size"> & {
  /** The button's size, for its string child or its icon-only square (`sm` … `lg` match
   * `IconButton`'s heights). Default `default`.
   * @default "default"
   */
  size?: ButtonSize;
  /** A string is the button's label (or, for an icon with no children, `accessibilityLabel`
   * names it); any other single element is the trigger itself. */
  children?: string | JSX.Element;
};

/** The header block of a panel (not an `nsh/base` part): the app's layout and type. */
export type PopoverHeaderProps = Omit<ViewProps, "children"> & {
  children?: JSX.Element;
};

/** A panel's title: a string is text, anything else is drawn as given (so the text props do not reach it). */
export type PopoverTitleProps = Omit<TextProps, "children"> & {
  children?: string | JSX.Element;
};

/** A panel's quieter text under the title: as `PopoverTitle`. */
export type PopoverDescriptionProps = PopoverTitleProps;

/** The root of a popover's parts. */
export function Popover(props: PopoverProps) {
  const state = createOpenState<OpenChangeReason>({
    get open() {
      return props.open;
    },
    defaultOpen: props.defaultOpen,
    onOpenChange: props.onOpenChange,
  });
  const trigger = createSlot<JSX.Element>();
  // The trigger registers whether it is disabled; the content reads it when it would open.
  const disabledTrigger = { read: () => false };
  return (
    <PopoverContext.Provider
      value={{
        ...state,
        trigger,
        disabled: () => disabledTrigger.read(),
        setDisabled: (read) => {
          disabledTrigger.read = read;
        },
        // Read when the content is placed: a callback the app changes follows without a new root.
        get onOpen() {
          return props.onOpen;
        },
        get onClose() {
          return props.onClose;
        },
        get onCancel() {
          return props.onCancel;
        },
      }}
    >
      {props.children}
    </PopoverContext.Provider>
  );
}

/** Opens the popover: a button the trigger draws, or the element itself for any other element. */
export function PopoverTrigger(props: PopoverTriggerProps) {
  const ctx = usePopover();
  ctx.setDisabled(() => Boolean(props.disabled));
  // The trigger is the element `popupTriggerButton` builds: a button of its own, or the child itself.
  ctx.trigger.set(popupTriggerButton(props, () => ctx.open()));
  return null;
}

/** The panel, over `popoverSurface`. */
export function PopoverContent(props: PopoverContentProps) {
  const ctx = usePopover();
  const [, rest] = split(props, [
    "children",
    "compact",
    "width",
    "class",
    "classList",
    "style",
    "side",
    "align",
    "sideOffset",
    "collisionPadding",
    "closeOnEscape",
    "closeOnPressOutside",
    "testID",
  ]);
  const side = () => props.side ?? "bottom";
  // The panel's look as classes, read where it is drawn (a theme switch re-reads it); the width,
  // the padding, the shadow and the material stay in the style.
  const look = () => lookClasses(popoverSurface({ compact: props.compact, width: props.width }));
  const panel = () => (
    <PopIn
      side={side()}
      testID={props.testID}
      class={joinClass(look().class, props.class)}
      classList={props.classList}
      style={[look().rest, props.style ?? null]}
    >
      {/* children-lint: the panel's contents, built when it opens, not before. */}
      {props.children}
    </PopIn>
  );
  // One panel builder: the content draws it and the base control places it.
  return (
    <BasePopover
      {...rest}
      open={ctx.disabled() ? false : ctx.open()}
      trigger={ctx.trigger.get() ?? <View />}
      placement={side()}
      align={props.align}
      offset={props.sideOffset}
      margin={props.collisionPadding}
      closeOnEscape={props.closeOnEscape}
      closeOnPressOutside={props.closeOnPressOutside}
      onOpenChange={({ open, reason }) => {
        if (ctx.disabled()) return;
        ctx.setOpen(open, { reason, source: inputSource() });
      }}
      onOpen={ctx.onOpen}
      onClose={ctx.onClose}
      onCancel={ctx.onCancel}
    >
      {panel}
    </BasePopover>
  );
}

/** The block around a panel's title and its description. */
export function PopoverHeader(props: PopoverHeaderProps) {
  const [, rest] = split(props, ["children", "class", "classList", "style"]);
  return (
    <View
      {...rest}
      class={joinClass(undefined, props.class)}
      classList={props.classList}
      style={props.style}
    >
      {props.children}
    </View>
  );
}

/** A panel's title; a string child is `Text` (give it the app's type with `style`). */
export function PopoverTitle(props: PopoverTitleProps) {
  const [, rest] = split(props, ["children", "class", "classList", "style"]);
  return (
    <AsText
      {...rest}
      class={joinClass(undefined, props.class)}
      classList={props.classList}
      style={props.style}
    >
      {props.children}
    </AsText>
  );
}

/** A panel's text under the title; as `PopoverTitle`. */
export function PopoverDescription(props: PopoverDescriptionProps) {
  const [, rest] = split(props, ["children", "class", "classList", "style"]);
  return (
    <AsText
      {...rest}
      class={joinClass(undefined, props.class)}
      classList={props.classList}
      style={props.style}
    >
      {props.children}
    </AsText>
  );
}

// Private helpers

type PopoverContextValue = OpenState<OpenChangeReason> & {
  trigger: Slot<JSX.Element>;
  /** The trigger is disabled: the popover stays closed. Reads the trigger's latest value. */
  disabled: () => boolean;
  setDisabled: (read: () => boolean) => void;
  onOpen?: () => void;
  onClose?: () => void;
  onCancel?: () => void;
};

const PopoverContext = context<PopoverContextValue | null>(null);

function usePopover() {
  const ctx = PopoverContext();
  if (!ctx) throw new Error("Popover parts must be used within <Popover>");
  return ctx;
}
