import type { LoreEntry } from "@bound/contracts";
import { Scroll, signal, Text, token, View } from "nsh";
import { Input } from "nsh/base";
import { Separator } from "@/components/ui/separator";
import { call } from "../client.ts";
import { useText } from "./ChapterEditor.tsx";
import { debounced } from "./textSync.ts";
import { column, type } from "../look.ts";
import { Prose } from "./Prose.tsx";
import { TopBar } from "./TopBar.tsx";

/** One lore entry to read and change: eyebrow, name, clean label-value properties, hairline, and prose. */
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
      return call((c) =>
        c.SetLoreInfo({ id: props.entry.id, category: category().trim(), aliases: list }),
      );
    });

  return (
    <View class="flex-1">
      <TopBar />
      <Scroll
        fadingEdgeLength={{ start: token("fade"), end: token("fade") }}
        class="flex-1"
        contentClass="items-center px-6"
      >
        <View class={`${column()} pb-24`}>
          <Text class={`mb-1.5 ${type.meta} text-muted-foreground`}>设定</Text>
          <Input
            testID="lore-name"
            autoFocus={props.focusName}
            value={name.value() ?? ""}
            placeholder="未命名设定"
            accessibilityLabel="设定名"
            onChange={(e) => name.edit(e.value)}
            class={`border-0 bg-transparent p-0 ${type.heading} text-foreground placeholder:text-muted-foreground`}
          />
          <View class="mt-4 gap-2">
            <View class="flex-row items-center gap-4">
              <Text class={`w-10 ${type.meta} text-muted-foreground`}>分类</Text>
              <Input
                testID="lore-category"
                value={category()}
                placeholder="如：人物 / 主角"
                accessibilityLabel="分类"
                onChange={(e) => {
                  category.set(e.value);
                  saveInfo();
                }}
                class={`flex-1 border-0 bg-transparent p-0 ${type.ui} text-foreground placeholder:text-muted-foreground`}
              />
            </View>
            <View class="flex-row items-center gap-4">
              <Text class={`w-10 ${type.meta} text-muted-foreground`}>外号</Text>
              <Input
                testID="lore-aliases"
                value={aliases()}
                placeholder="多个外号用顿号隔开…"
                accessibilityLabel="外号"
                onChange={(e) => {
                  aliases.set(e.value);
                  saveInfo();
                }}
                class={`flex-1 border-0 bg-transparent p-0 ${type.ui} text-foreground placeholder:text-muted-foreground`}
              />
            </View>
          </View>
          <Separator class="my-6" />
          <Prose testID="lore-text" text={text} placeholder="开始记录设定说明…" label="设定说明" />
        </View>
      </Scroll>
    </View>
  );
}
