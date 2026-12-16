import type { LoreEntry } from "@bunsho/contracts";
import { Scroll, signal, Text, View, token } from "nsh";
import { Input } from "nsh/base";
import { call } from "../client.ts";
import { useText } from "./ChapterEditor.tsx";
import { debounced } from "./textSync.ts";
import { column, type } from "../look.ts";
import { Prose } from "./Prose.tsx";

/** A one-line input as wide as what it shows: a hidden copy of the text sizes it, so the row reads as one line. */
function FitInput(props: { testID: string; value: string; placeholder: string; onChange: (value: string) => void }) {
  return (
    <View>
      <Text class={`pr-1 ${type.ui} opacity-0`}>{props.value || props.placeholder}</Text>
      <Input
        testID={props.testID}
        accessibilityLabel={props.placeholder}
        value={props.value}
        placeholder={props.placeholder}
        onChange={(e) => props.onChange(e.value)}
        class={`absolute inset-0 border-0 bg-transparent p-0 ${type.ui} text-muted-foreground placeholder:text-fg3`}
      />
    </View>
  );
}

/** One lore entry to read and change, laid out as a chapter is: its name, its category and other names, its text. */
export function LorePage(props: { entry: LoreEntry; focusName?: boolean }) {
  const name = useText(props.entry.id, "title");
  const text = useText(props.entry.id, "text");
  const category = signal(props.entry.category);
  const aliases = signal(props.entry.aliases.join("、"));
  const later = debounced();
  const saveInfo = () =>
    later(() => {
      const list = aliases()
        .split(/[、,，\s]+/)
        .map((a) => a.trim())
        .filter((a) => a !== "");
      return call((c) => c.SetLoreInfo({ id: props.entry.id, category: category().trim(), aliases: list }));
    });

  return (
    <View class="flex-1">
      <View desktop={{ windowDrag: true }} class="h-(--h-bar)" />
      <Scroll fadingEdgeLength={{ start: token("fade"), end: token("fade") }} class="flex-1" contentClass="items-center px-6">
        <View class={`${column()} pb-24`}>
          <Input
            testID="lore-name"
            autoFocus={props.focusName}
            value={name.value() ?? ""}
            placeholder="名字"
            accessibilityLabel="设定名"
            onChange={(e) => name.edit(e.value)}
            class={`border-0 bg-transparent p-0 ${type.heading} text-foreground placeholder:text-fg3`}
          />
          <View class="mb-8 mt-2 flex-row items-center gap-1">
            <FitInput
              testID="lore-category"
              value={category()}
              placeholder="分类"
              onChange={(value) => {
                category.set(value);
                saveInfo();
              }}
            />
            <Text class={`${type.ui} text-muted-foreground`}>· 外号</Text>
            <FitInput
              testID="lore-aliases"
              value={aliases()}
              placeholder="外号"
              onChange={(value) => {
                aliases.set(value);
                saveInfo();
              }}
            />
          </View>
          <Prose testID="lore-text" text={text} label="设定说明" />
        </View>
      </Scroll>
    </View>
  );
}
