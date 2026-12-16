// A checkbox: the look (`checkboxLook` and its companions) and the `Checkbox` that wears it.
// Derived from NSH examples/nsh-gallery-ui (Apache-2.0, © Longbridge); modified. See NOTICE.

import type { JSX, ViewProps, ViewRef, ViewStyle } from "nsh";
import { cleanup, context, reduceMotion, signal, split, View } from "nsh";
import { Checkbox as BaseCheckbox, type CheckboxProps as BaseCheckboxProps } from "nsh/base";

import { colors, feedback, motion, surface } from "../../lib/ui/theme";
import {
  CheckboxMark,
  type CheckboxMarkKind,
  type ChoiceOptions,
  choiceDims,
  choiceFaceStyle,
  choiceHitSlop,
  choiceLook,
  choiceScales,
  choiceSink,
  choiceTileLook,
  choiceWell,
  type ChoiceSize,
  type ChoiceVariant,
  choiceInvalidFocus,
} from "../../lib/ui/choice";
import { disabledStyle } from "../../lib/ui/feedback";
import { joinFieldState, useFieldControl } from "../../lib/ui/field-state";
import { selectionHaptic } from "../../lib/ui/haptics";
import { inkClass, joinClass, lookClasses, lookStateClass } from "../../lib/ui/look";
import { cssMotion } from "../../lib/ui/motion";
import { baseChange, createControllable, type ChangeDetails, type ChangeReport } from "../../lib/ui/state";
import { AsText, partTestID, read } from "../../lib/ui/utils";

/** Why a checkbox changed: a press on the box or on its label. */
export type CheckboxChangeReason = "itemPress";

/**
 * `nsh/base`'s Checkbox in the look of `checkboxLook` (or a choice card when `variant` is `tile`).
 * Every base prop passes through; the indicator props go over the look's. A string child is the
 * label; anything else is drawn as given.
 * A `FieldLabel` names its field's one control, and the field's description and error describe it.
 */
export type CheckboxProps = Omit<
  BaseCheckboxProps,
  "children" | "checked" | "defaultChecked" | "indeterminate" | "onChange"
> & {
  /** The id a `Label htmlFor` or a `FieldLabel` uses to activate this checkbox. */
  id?: string;
  /**
   * Checked, unchecked, or `"indeterminate"` (a "select all" over a partial selection, which a
   * press turns into checked). Leave it out and the checkbox keeps its own state, from
   * `defaultChecked`.
   * In a `CheckboxGroup`, a box with a `value` (or `parent`) takes its state from the group.
   */
  checked?: boolean | "indeterminate";
  /** Checked at first, while `checked` is not set.
   * @default false
   */
  defaultChecked?: boolean | "indeterminate";
  /**
   * Runs when the checkbox wants to change: a press, a label press, a form reset or a controller.
   * A mixed box asks for checked. `details.reason` is `"itemPress"` when its label is pressed, and
   * `"none"` when only `nsh/base` reported the change (the row's own press, a key, a controller).
   * In a `CheckboxGroup`, a box with a `value` (or `parent`) reports through the group's
   * `onValueChange` instead.
   * The box reports before it commits its own value, so `details.cancel()` keeps the old one while
   * `checked` is not set.
   */
  onCheckedChange?: (checked: boolean, details: ChangeDetails<CheckboxChangeReason>) => void;
  /** Its value in a `CheckboxGroup`: the box is checked while the group's value holds it, and a
   * press adds it to the group's value or takes it out. */
  value?: string;
  /** A `CheckboxGroup`'s "all of them": checked while the group's `allValues` are all chosen, a
   * dash while some are, and a press chooses all of them, or none. Without a group, or without
   * `allValues`, it is a plain checkbox. */
  parent?: boolean;
  /** Default `default`: a box beside the label. `tile`: the whole surface is the control, the box
   * at its end.
   * @default "default"
   */
  variant?: ChoiceVariant;
  /** `sm` (0.8), `default` (1) or `lg` (1.25) times the page's control size.
   * @default "default"
   */
  size?: ChoiceSize;
  /** A round box (a task's, as reminders draw it). */
  round?: boolean;
  /** A string is the label; anything else is drawn as given. A string label is also the
   * checkbox's name for screen readers, unless `accessibilityLabel` says otherwise. */
  children?: string | JSX.Element;
};

/**
 * A set of checkboxes choosing any of its values: a filter, the kinds of item to show, a list of
 * settings. It owns the chosen values; the boxes inside take theirs from it.
 */
export type CheckboxGroupProps = Omit<ViewProps, "children"> & {
  /** The chosen values (controlled). Leave it out and the group keeps them, from `defaultValue`. */
  value?: string[];
  /** The values chosen at first, while `value` is not set.
   * @default []
   */
  defaultValue?: string[];
  /** The user changed the selection: the new values. The group sets them when `value` is not set,
   * and reports before it does, so `details.cancel()` keeps the old ones.
   * `details.reason` is `"itemPress"` when a box's label is pressed, and `"none"` when only
   * `nsh/base` reported the change. */
  onValueChange?: (value: string[], details: ChangeDetails<CheckboxChangeReason>) => void;
  /** Every value a `parent` box chooses at once, in its order; disabled boxes keep their state. */
  allValues?: string[];
  /** Every box in the group takes no press, as a `disabled` box does. */
  disabled?: boolean;
  /** What screen readers call the set ("Kinds of item"); its boxes keep their own names. */
  accessibilityLabel?: string | null;
  /** The element whose text describes the set for screen readers (its error or help line). */
  accessibilityDescribedBy?: ViewRef | null;
  children?: JSX.Element;
};

/** What a `Checkbox` inside a group takes from it. */
interface CheckboxGroupValue {
  value: () => string[];
  allValues: () => string[];
  /** The `allValues` whose boxes are not disabled: a parent box ignores disabled children. */
  enabledValues: () => string[];
  disabled: () => boolean;
  /** Registers a box's value and its live disabled state for the group's `parent` box. */
  register: (value: string, disabled: () => boolean) => () => void;
  /** Asks for `checked` on `value`, or on every enabled `allValues` for the group's `parent` box. */
  change: (
    value: string,
    checked: boolean,
    parent: boolean,
    details: ChangeReport<CheckboxChangeReason>,
  ) => void;
}

const CheckboxGroupContext = context<CheckboxGroupValue | null>(null);

/**
 * A set of checkboxes as one field (`role="group"`): a `FieldLabel` names the set, and the boxes
 * inside it register with their own labels. A box with a `value` is checked while the group's
 * value holds it; a `parent` box stands for every `allValues` at once.
 */
export function CheckboxGroup(props: CheckboxGroupProps) {
  const [, rest] = split(props, [
    "value",
    "defaultValue",
    "onValueChange",
    "allValues",
    "disabled",
    "accessibilityLabel",
    "accessibilityDescribedBy",
    "children",
  ]);
  const state = createControllable<string[], CheckboxChangeReason>({
    get value() {
      return props.value;
    },
    defaultValue: props.defaultValue ?? [],
    get onValueChange() {
      return props.onValueChange;
    },
  });
  // The set is a field's one control: its label's text is the set's name, the boxes keep their own.
  const control = useFieldControl(props, {}, () => undefined);
  const allValues = () => props.allValues ?? [];
  const children = signal<{ value: string; disabled: () => boolean }[]>([]);
  const register: CheckboxGroupValue["register"] = (value, disabled) => {
    const entry = { value, disabled };
    children.update((list) => [...list, entry]);
    return () => children.update((list) => list.filter((item) => item !== entry));
  };
  const locked = (value: string) =>
    children().some((child) => child.value === value && child.disabled());
  const enabledValues: CheckboxGroupValue["enabledValues"] = () =>
    allValues().filter((value) => !locked(value));
  const change: CheckboxGroupValue["change"] = (value, checked, parent, details) => {
    const chosen = state.value();
    if (parent) {
      // A disabled child keeps its state; the parent chooses only the enabled ones.
      const kept = chosen.filter((v) => locked(v));
      const enabled = enabledValues();
      state.setValue(checked ? [...kept, ...enabled] : kept, details);
    } else
      state.setValue(
        checked ? [...chosen.filter((v) => v !== value), value] : chosen.filter((v) => v !== value),
        details,
      );
  };
  return (
    <CheckboxGroupContext.Provider
      value={{
        value: state.value,
        allValues,
        enabledValues,
        disabled: () => !!props.disabled,
        register,
        change,
      }}
    >
      <View
        {...rest}
        role="group"
        accessibilityLabel={control.label()}
        accessibilityDescribedBy={control.describedBy()}
      >
        {props.children}
      </View>
    </CheckboxGroupContext.Provider>
  );
}

/**
 * A checkbox. The row is the `group` the box sinks with while pressed. Alone (no children, not a
 * tile) it takes `choiceHitSlop`, so a finger gets the theme's hit target.
 */
export function Checkbox(props: CheckboxProps) {
  // children-lint: a string label and its kind; the text is re-read when it changes.
  const readKids = () => props.children;
  const kids = readKids();
  const [, rest] = split(props, [
    "id",
    "checked",
    "defaultChecked",
    "onCheckedChange",
    "value",
    "parent",
    "variant",
    "size",
    "round",
    "children",
    "class",
    "focusVisibleStyle",
    "disabledStyle",
    "indicatorClass",
    "indicatorStyle",
    "indicator",
    "hitSlop",
    "accessibilityLabel",
    "accessibilityDescribedBy",
  ]);
  const scale = () => choiceScales[props.size ?? "default"];
  // Read once, in the component body: a press reports outside any render, where a context read
  // finds nothing.
  const parentGroup = CheckboxGroupContext();
  /** The group around this box, when it is one of the group's members (`value`, `parent`). */
  const group = () =>
    parentGroup && (props.parent || props.value !== undefined) ? parentGroup : null;
  const state = createControllable<boolean | "indeterminate", CheckboxChangeReason>({
    get value() {
      return props.checked;
    },
    defaultValue: props.defaultChecked ?? false,
    // A change asks for checked or unchecked; a mixed box is only ever the app's value.
    get onValueChange() {
      return (next: boolean | "indeterminate", details: ChangeDetails<CheckboxChangeReason>) => {
        if (typeof next === "boolean") props.onCheckedChange?.(next, details);
      };
    },
  });
  const field = joinFieldState({
    invalid: () => !!props.invalid,
    disabled: () => !!props.disabled || !!group()?.disabled(),
  });
  // A box with a value registers it, and whether it is disabled, so the group's parent box can
  // leave disabled children alone.
  const owner = group();
  if (owner && props.value !== undefined) cleanup(owner.register(props.value, field.disabled));
  /** Checked, a dash, or off: the group's value when it is the group's, the box's own otherwise. */
  const checked = (): boolean | "indeterminate" => {
    const owner = group();
    if (!owner) return state.value();
    const chosen = owner.value();
    if (!props.parent) {
      return props.value === undefined ? state.value() : chosen.includes(props.value);
    }
    const enabled = owner.enabledValues();
    const count = enabled.filter((v) => chosen.includes(v)).length;
    return count === 0 ? false : count === enabled.length ? true : "indeterminate";
  };
  /** The dash over `checked` while the box is mixed. */
  const indeterminate = () => checked() === "indeterminate";
  /** Asks for `next`: the group's value when this box is one of the group's, else its own. */
  const ask = (next: boolean, details: ChangeReport<CheckboxChangeReason>) => {
    if (field.disabled()) return;
    selectionHaptic();
    const owner = group();
    if (owner) owner.change(props.value ?? "", next, !!props.parent, details);
    else state.setValue(next, details);
  };
  const change: NonNullable<BaseCheckboxProps["onChange"]> = (event) => {
    ask(event.checked, baseChange());
  };
  const control = useFieldControl(props, {
    press: () => {
      ask(!indeterminate() && checked() === true ? false : true, { reason: "itemPress" });
    },
  });
  const options: ChoiceOptions = {
    scale,
    round: () => Boolean(props.round),
    disabled: field.disabled,
    invalid: field.invalid,
    lit: () => markOf(checked()) !== null,
  };
  const look = checkboxLook(options);
  const tile = () => props.variant === "tile";
  const card = choiceTileLook(() => markOf(checked()) !== null, {
    disabled: field.disabled,
    invalid: field.invalid,
  });
  /** The focus ring as classes (`focus-visible:`), the rest as style. */
  const ring = () => choiceInvalidFocus(field.invalid(), feedback.focusRing());
  return (
    <BaseCheckbox
      {...rest}
      checked={checked() === true}
      indeterminate={indeterminate()}
      onChange={change}
      disabled={field.disabled()}
      invalid={field.invalid()}
      accessibilityLabel={control.label()}
      accessibilityDescribedBy={control.describedBy()}
      hitSlop={props.hitSlop ?? (kids == null && !tile() ? choiceHitSlop(scale()) : undefined)}
      class={joinClass(
        [
          "group",
          inkClass(colors.foreground),
          tile() ? card.class : lookClasses(ring(), "focus-visible").class,
          tile() ? null : lookClasses(disabledStyle(), "disabled").class,
        ]
          .filter(Boolean)
          .join(" "),
        props.class,
      )}
      style={[tile() ? card.style : null, tile() ? TILE_ROW : null, props.style ?? null]}
      hoverStyle={[tile() ? card.hoverStyle : null, props.hoverStyle ?? null]}
      activeStyle={[tile() ? card.activeStyle : null, props.activeStyle ?? null]}
      focusVisibleStyle={[
        tile() ? card.focusVisibleStyle : lookClasses(ring()).rest,
        props.focusVisibleStyle ?? null,
      ]}
      disabledStyle={props.disabledStyle ?? null}
      indicatorClass={joinClass(look.indicatorClass, props.indicatorClass)}
      indicatorStyle={[look.indicatorStyle, props.indicatorStyle ?? null]}
      indicator={
        props.indicator ?? (
          <CheckboxMark
            testID={partTestID(props.testID, "box")}
            // Read here, where the mark is made, so it follows a value the app changes.
            mark={markOf(checked())}
            scale={scale}
            round={() => Boolean(props.round)}
          />
        )
      }
    >
      {/* The page's ink, as a class on the row, so an app's `text-…` restyles it. */}
      <AsText>{typeof kids === "string" ? readKids() : kids}</AsText>
    </BaseCheckbox>
  );
}

// Private helpers

/** A tile card's row: the box at its end, the content from its start, the content taking the room. */
const TILE_ROW: ViewStyle = {
  flexDirection: "row-reverse",
  alignItems: "flex-start",
  justifyContent: "space-between",
  gap: 8,
};

/** The props `checkboxLook` gives a `Checkbox`'s indicator. */
interface CheckboxLook {
  readonly indicatorClass: string;
  readonly indicatorStyle: ViewStyle | undefined;
}

/**
 * A checkbox's box, as the props of `Checkbox`'s indicator (spread them:
 * `<Checkbox class="group" {...checkboxLook()} indicator={<CheckboxMark mark={..} />}>`):
 * the theme's choice slots (`choiceLook()`), its box `choice.box` (16 points
 * with a pointer, 20 on a touch screen, unless the theme states its own), its
 * corner the recipe's (`round`: a circle),
 * sinking by `press.compactScale` while its row (the `group`) is pressed. `CheckboxMark` fills it.
 */
function checkboxLook(o?: ChoiceOptions): CheckboxLook {
  /** The face a chosen box turns over to; the `primary` surface where the theme states none. */
  const face = (): ViewStyle => choiceLook().checkedStyle ?? surface("primary").style;
  const box = (): ViewStyle => {
    const scale = read(o?.scale);
    const { control: box, height } = choiceDims(scale);
    const look = choiceLook();
    const corner = Math.round(look.corner * (scale ?? 1));
    const glide = motion.indicatorGlide;
    const well = choiceWell({ look });
    // A chosen box wears the chosen face's shadow; its fill covers the empty box's, as the light did.
    const shadow = read(o?.lit) ? face().boxShadow : well.boxShadow;
    return {
      width: box,
      height,
      borderRadius: read(o?.round) ? box / 2 : corner,
      alignItems: "center",
      justifyContent: "center",
      borderWidth: look.edge.width,
      ...well,
      // A chosen face's image is a state class; the empty box's `bg-none` would clear it.
      ...(read(o?.lit) && well.backgroundImage === "none" ? { backgroundImage: undefined } : {}),
      boxShadow: shadow,
      ...(glide.spring && !reduceMotion()
        ? {
            transitionProperty: "background-color, border-color, box-shadow",
            ...cssMotion(glide.timing, glide.spring),
          }
        : {}),
    };
  };
  return {
    get indicatorClass(): string {
      const cls = [
        choiceSink(),
        lookClasses(box()).class,
        // Rejected, the box keeps the danger edge; chosen, the face's own edge covers it.
        lookStateClass({ borderColor: colors.destructive }, !!read(o?.invalid)),
        lookClasses(choiceFaceStyle(face()), "checked").class,
        // A mixed value is `indeterminate:`, not `checked:`, and wears the same face.
        lookClasses(choiceFaceStyle(face()), "indeterminate").class,
      ]
        .filter(Boolean)
        .join(" ");
      return cls;
    },
    get indicatorStyle(): ViewStyle | undefined {
      return lookClasses(box()).rest;
    },
  };
}

/** The mark a box shows: a dash while it is mixed, a check when it is checked. */
const markOf = (checked: boolean | "indeterminate"): CheckboxMarkKind =>
  checked === "indeterminate" ? "dash" : checked ? "check" : null;
