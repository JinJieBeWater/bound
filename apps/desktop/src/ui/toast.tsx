import { Overlay, signal, Text, View } from "nsh";
import { Button } from "./button.tsx";

export interface ToastMessage {
  text: string;
  /** A button after the text, such as 撤销. */
  action?: { label: string; run: () => void };
}

/** A window's toasts (T3 Code's sonner toast): `show` puts a message at the bottom for a few seconds; render `Toaster` last in the window. */
export function createToaster() {
  const current = signal<ToastMessage | undefined>(undefined);
  let timer: number | undefined;
  const dismiss = () => {
    clearTimeout(timer);
    current.set(undefined);
  };
  const show = (message: ToastMessage) => {
    clearTimeout(timer);
    current.set(message);
    timer = setTimeout(dismiss, 6000);
  };
  const Toaster = () => (
    <If when={current()}>
      {(message) => (
        <Overlay class="absolute bottom-6 left-0 right-0 items-center">
          <View testID="toast" class="flex-row items-center gap-3 rounded-xl border border-border bg-popover py-2 pl-4 pr-2 shadow-lg">
            <Text class="text-sm text-popover-foreground">{message().text}</Text>
            <If when={message().action}>
              {(action) => (
                <Button
                  variant="outline"
                  size="xs"
                  testID="toast-action"
                  onPress={() => {
                    // Read before dismissing: the accessor empties once the toast is gone.
                    const run = action().run;
                    dismiss();
                    run();
                  }}
                >
                  {action().label}
                </Button>
              )}
            </If>
          </View>
        </Overlay>
      )}
    </If>
  );
  return { show, Toaster };
}
