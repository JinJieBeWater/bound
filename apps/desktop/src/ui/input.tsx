import { Input as BaseInput } from "nsh/base";

export interface InputProps {
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  autoFocus?: boolean;
  testID?: string;
  onSubmit?: () => void;
  class?: string;
}

/** T3 Code's `Input`: one line, desktop height. */
export function Input(props: InputProps) {
  return (
    <BaseInput
      testID={props.testID}
      value={props.value}
      placeholder={props.placeholder}
      autoFocus={props.autoFocus}
      onChange={(e) => props.onChange(e.value)}
      onSubmit={() => props.onSubmit?.()}
      class={`h-8 rounded-lg border border-input bg-background px-[11px] text-sm text-foreground focus:border-ring ${props.class ?? ""}`}
    />
  );
}
