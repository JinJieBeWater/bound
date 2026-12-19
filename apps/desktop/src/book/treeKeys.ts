import type { KeyEvent, ListRef, ViewRef } from "nsh";

/** A row as the keys see it: a group's row says whether it is open; a row in a group names the group's row. */
export interface TreeRow {
  key: string;
  open?: boolean;
  parent?: string;
  /** Not a stop for the arrows (a title typed in place). */
  skip?: boolean;
}

/**
 * The keys of 目录 and 设定: ↑↓ go row by row, → opens a folded group, ← folds an open one or goes up to the group the
 * row is in. A virtualized `list` scrolls a row it has not drawn into sight, and the row takes the focus once drawn.
 */
export function treeKeys(o: {
  rows: () => ReadonlyArray<TreeRow>;
  toggle: (key: string) => void;
  list?: () => ListRef | undefined;
  visible?: ReadonlySet<string>;
}) {
  const refs = new Map<string, ViewRef>();
  let focused: string | undefined;
  let pending: string | undefined;
  const go = (index: number, down: boolean) => {
    const rows = o.rows();
    while (rows[index]?.skip) index += down ? 1 : -1;
    const row = rows[index];
    if (row === undefined) return;
    const list = o.list?.();
    if (list === undefined || o.visible?.has(row.key)) return refs.get(row.key)?.focus();
    pending = row.key;
    list.scrollToIndex({ index, viewPosition: down ? 1 : 0, animated: false });
  };
  return {
    /** Gives the row `key` the focus, scrolling it into sight first when it is not. */
    focusRow: (key: string) =>
      go(
        o.rows().findIndex((r) => r.key === key),
        true,
      ),
    /** The row's `ref`. */
    ref: (key: string) => (node: ViewRef) => {
      refs.set(key, node);
      if (pending !== key) return;
      pending = undefined;
      node.focus();
    },
    /** The row's `onFocus`. */
    focus: (key: string) => () => {
      focused = key;
    },
    /** The list's `onKeyDown`. */
    onKeyDown: (e: KeyEvent) => {
      const rows = o.rows();
      const at = rows.findIndex((r) => r.key === focused);
      const row = rows[at];
      if (row === undefined || e.modifiers.platform || e.modifiers.alt || e.modifiers.control)
        return;
      if (e.key === "ArrowDown") go(at + 1, true);
      else if (e.key === "ArrowUp") go(at - 1, false);
      else if (e.key === "ArrowRight" && row.open === false) o.toggle(row.key);
      else if (e.key === "ArrowLeft" && row.open === true) o.toggle(row.key);
      else if (e.key === "ArrowLeft" && row.parent !== undefined)
        go(
          rows.findIndex((r) => r.key === row.parent),
          false,
        );
    },
  };
}
