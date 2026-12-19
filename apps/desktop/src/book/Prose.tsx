import { cleanup, effect, signal, untracked } from "nsh";
import {
  baseKeymap,
  createRichEditor,
  history,
  redo,
  RichEditor,
  undo,
  type RichEditorSession,
} from "nsh/base";
import { paragraph, prose } from "../look.ts";
import type { useText } from "./ChapterEditor.tsx";
import { docOf, schema, textOf } from "./paragraphs.ts";

/**
 * A text written as prose, as tall as it is: Songti paragraphs, 8 apart, in a page that scrolls around it. A lore
 * entry's text and the book's synopsis and volume outlines; a chapter's text is the same, with more around it.
 */
export function Prose(props: {
  text: ReturnType<typeof useText>;
  testID?: string;
  placeholder?: string;
  label: string;
}) {
  let editor: RichEditorSession | undefined;
  let shown = "";
  const height = signal(34);
  const open = (initial: string) => {
    shown = initial;
    editor = createRichEditor({
      schema,
      doc: docOf(initial),
      plugins: [
        history(),
        baseKeymap(),
        { plugin: "keymap", bindings: { "Mod-z": undo(), "Shift-Mod-z": redo() } },
      ],
    });
    return editor;
  };
  cleanup(() => editor?.dispose());
  // A change from elsewhere (a merge, an accepted draft, a restore) replaces what the editor holds.
  effect(() => {
    const value = props.text.value();
    if (editor === undefined || value === undefined || value === shown) return;
    shown = value;
    editor.setContent(docOf(value));
  });
  return (
    <If when={props.text.value() !== undefined}>
      <RichEditor
        testID={props.testID}
        accessibilityLabel={props.label}
        editor={editor ?? open(untracked(() => props.text.value()) ?? "")}
        placeholder={props.placeholder}
        classes={{
          content: "p-0",
          caret: "bg-primary-ink",
          selection: "bg-sel",
          placeholder: "text-muted-foreground",
          nodes: { paragraph: `${prose()} ${paragraph} text-foreground` },
        }}
        onChange={() => {
          if (editor === undefined) return;
          shown = textOf(editor.doc);
          props.text.edit(shown);
        }}
        onContentSizeChange={(e) => height.set(Math.max(34, e.contentSize.height))}
        style={{ height: height() }}
      />
    </If>
  );
}
