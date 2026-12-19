import { signal } from "nsh";
import type { ToastApi } from "@/components/ui/toast";

/** A delete, move or restore a toast can take back: `what` names it in the menu (撤销删除章). */
export interface Undo {
  what: string;
  run: () => void;
}

/** How long a toast stays: hovered or holding the keyboard focus, it waits. */
export const TOAST_DURATION = 6000;

// The one toast with 撤销 still showing, in any window: ⌘Z and 编辑 › 撤销… take it back while it shows.
const live = signal<{ what: string; take: () => void } | undefined>(undefined);

// A toast shown with the same id replaces the one before without telling it: what that one left open settles here.
const settling = new WeakMap<ToastApi, () => void>();
const replace = (toast: ToastApi) => {
  settling.get(toast)?.();
  settling.delete(toast);
};

// What the toasts still showing left open, finished at once by `settleUndos`.
const open = new Set<() => unknown>();

/** Finishes what every toast with 撤销 still showing left open (a book's move to the Trash): before the app quits. */
export async function settleUndos(): Promise<void> {
  await Promise.all([...open].map((settle) => settle()));
}

/** What ⌘Z takes back now, before the text's own undo: the last toast's operation while that toast shows. */
export const pendingUndo = () => live();

/**
 * Shows `text` with 撤销 in `toast`'s toaster. 撤销 or ⌘Z runs `undo` once and takes the toast away. `gone` runs when
 * the toast leaves without being taken back, to finish what the operation left open.
 */
export function toastUndo(toast: ToastApi, text: string, undo: Undo, gone?: () => unknown) {
  replace(toast);
  let done = false;
  const end = () => {
    if (live() === entry) live.set(undefined);
    if (settling.get(toast) === settle) settling.delete(toast);
    open.delete(settle);
    if (done) return false;
    done = true;
    return true;
  };
  const settle = () => end() && gone?.();
  const take = () => {
    if (!end()) return;
    toast.dismiss("toast");
    undo.run();
  };
  const entry = { what: undo.what, take };
  live.set(entry);
  settling.set(toast, settle);
  open.add(settle);
  void toast(text, {
    id: "toast",
    testID: "toast",
    duration: TOAST_DURATION,
    action: { label: "撤销", onPress: take },
    onDismiss: settle,
  });
}

/** A toast without 撤销 (at most one other action, such as 打开): it also ends what ⌘Z could take back. */
export function toastPlain(
  toast: ToastApi,
  text: string,
  action?: { label: string; run: () => void },
) {
  replace(toast);
  live.set(undefined);
  void toast(text, {
    id: "toast",
    testID: "toast",
    duration: TOAST_DURATION,
    action: action && { label: action.label, onPress: action.run },
  });
}
