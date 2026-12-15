import type { LoreEntry } from "@bunsho/contracts";
import { Scroll, signal, Text, View } from "nsh";
import { Input } from "nsh/base";
import { call } from "../client.ts";
import { useText } from "./ChapterEditor.tsx";

/** One lore entry to read and change: its name, its category and other names, and its text. */
export function LorePage(props: { entry: LoreEntry; focusName?: boolean }) {
  const name = useText(props.entry.id, "title");
  const text = useText(props.entry.id, "text");
  const category = signal(props.entry.category);
  const aliases = signal(props.entry.aliases.join("、"));
  let timer: number | undefined;
  const saveInfo = () => {
    clearTimeout(timer);
    timer = setTimeout(() => {
      const list = aliases()
        .split(/[、,，\s]+/)
        .map((a) => a.trim())
        .filter((a) => a !== "");
      void call((c) => c.SetLoreInfo({ id: props.entry.id, category: category().trim(), aliases: list }));
    }, 400);
  };

  return (
    <View class="flex-1">
      <View desktop={{ windowDrag: true }} class="h-11" />
      <Scroll class="flex-1" contentClass="items-center">
        <View class="w-[600px] pb-24 pt-11">
          <Input
            testID="lore-name"
            autoFocus={props.focusName}
            value={name.value() ?? ""}
            placeholder="名字"
            onChange={(e) => name.edit(e.value)}
            class="mb-1.5 border-0 bg-transparent p-0 text-2xl font-semibold text-foreground"
          />
          <View class="mb-8 flex-row items-center gap-2">
            <Input
              testID="lore-category"
              value={category()}
              placeholder="分类，比如 人物/主角"
              onChange={(e) => {
                category.set(e.value);
                saveInfo();
              }}
              class="w-48 border-0 bg-transparent p-0 text-[13px] text-muted-foreground"
            />
            <Text class="text-[13px] text-muted-foreground">· 外号</Text>
            <Input
              testID="lore-aliases"
              value={aliases()}
              placeholder="用顿号分开"
              onChange={(e) => {
                aliases.set(e.value);
                saveInfo();
              }}
              class="flex-1 border-0 bg-transparent p-0 text-[13px] text-muted-foreground"
            />
          </View>
          <Input
            testID="lore-text"
            multiline
            value={text.value() ?? ""}
            onChange={(e) => text.edit(e.value)}
            class="min-h-[400px] border-0 bg-transparent p-0 text-base leading-[30px] text-foreground"
          />
        </View>
      </Scroll>
    </View>
  );
}
