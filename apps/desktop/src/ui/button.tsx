import { Text, type JSX } from "nsh";
import { Button as BaseButton } from "nsh/base";

// T3 Code's `components/ui/button.tsx`, desktop sizes, in the classes NSH resolves.
const variants = {
  default: "border border-primary bg-primary hover:bg-primary/90",
  outline: "border border-input bg-popover hover:bg-accent/50",
  ghost: "border border-transparent hover:bg-accent",
  destructive: "border border-destructive bg-destructive hover:bg-destructive/90",
} as const;

const labels = {
  default: "text-primary-foreground",
  outline: "text-foreground",
  ghost: "text-foreground",
  destructive: "text-white",
} as const;

const sizes = {
  default: "h-8 px-[11px] gap-2",
  sm: "h-7 px-[9px] gap-1.5",
  xs: "h-6 px-[7px] gap-1",
  "icon-sm": "size-7",
} as const;

export interface ButtonProps {
  variant?: keyof typeof variants;
  size?: keyof typeof sizes;
  disabled?: boolean;
  /** Layout classes from the parent (width, flex, margin). */
  class?: string;
  testID?: string;
  onPress?: () => void;
  /** A label, or icons and text the caller lays out. */
  children?: JSX.Element;
}

export function Button(props: ButtonProps) {
  const variant = () => props.variant ?? "default";
  // Text among the children (beside an icon too) takes the variant's label color.
  const label = (child: JSX.Element) =>
    typeof child === "string" ? <Text class={`text-sm font-medium ${labels[variant()]}`}>{child}</Text> : child;
  return (
    <BaseButton
      testID={props.testID}
      disabled={props.disabled}
      onPress={props.onPress}
      class={`flex-row items-center justify-center rounded-lg disabled:opacity-60 ${variants[variant()]} ${sizes[props.size ?? "default"]} ${props.class ?? ""}`}
    >
      {Array.isArray(props.children) ? props.children.map(label) : label(props.children)}
    </BaseButton>
  );
}
