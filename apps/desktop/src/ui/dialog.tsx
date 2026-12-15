import { Overlay, Text, View, type JSX } from "nsh";

export interface DialogProps {
  open: boolean;
  title: string;
  description?: string;
  /** Closing without a choice: Escape or a press outside. */
  onClose: () => void;
  children?: JSX.Element;
  /** The buttons, right-aligned; `footerStart` sits at the left. */
  footer?: JSX.Element;
  footerStart?: JSX.Element;
}

/** T3 Code's `Dialog`: a centered panel over a dimmed window. */
export function Dialog(props: DialogProps) {
  return (
    <If when={props.open}>
      <Overlay onCancel={props.onClose} onPressOutside={props.onClose} class="absolute inset-0 items-center justify-center bg-black/32">
        <View class="w-[440px] rounded-2xl border border-border bg-popover shadow-lg">
          <View class="gap-1.5 p-6 pb-4">
            <Text class="text-lg font-semibold text-foreground">{props.title}</Text>
            <If when={props.description}>
              <Text class="text-sm text-muted-foreground">{props.description}</Text>
            </If>
          </View>
          <If when={props.children !== undefined}>
            <View class="px-6 pb-6">{props.children}</View>
          </If>
          <View class="flex-row items-center gap-2 rounded-b-2xl border-t border-border bg-muted/72 px-6 py-4">
            {props.footerStart}
            <View class="flex-1" />
            {props.footer}
          </View>
        </View>
      </Overlay>
    </If>
  );
}
