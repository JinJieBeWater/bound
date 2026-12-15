import { SYNOPSIS, type Plan, type PlanVolume } from "@bunsho/contracts";
import { Scroll, signal, Text, View } from "nsh";
import { Input } from "nsh/base";
import { call } from "../client.ts";
import { useText } from "./ChapterEditor.tsx";
import { chineseNumber } from "./format.ts";
import { debounced } from "./textSync.ts";

function VolumeSection(props: { volume: PlanVolume }) {
  const title = useText(props.volume.id, "title");
  const outline = useText(props.volume.id, "outline");
  return (
    <View class="mt-8">
      <View class="mb-1.5 flex-row items-baseline gap-1">
        <If when={props.volume.number}>
          {(n) => <Text class="text-[15px] font-semibold text-foreground">第{chineseNumber(n())}卷 · </Text>}
        </If>
        <Input
          value={title.value() ?? ""}
          placeholder="卷名"
          onChange={(e) => title.edit(e.value)}
          class="flex-1 border-0 bg-transparent p-0 text-[15px] font-semibold text-foreground"
        />
      </View>
      <Input
        multiline
        value={outline.value() ?? ""}
        placeholder="卷纲"
        onChange={(e) => outline.edit(e.value)}
        class="border-0 bg-transparent p-0 text-[15px] leading-7 text-muted-foreground"
      />
    </View>
  );
}

/** The book's home: its title, the synopsis, and each volume's title and outline, all written in place. */
export function HomePage(props: { plan: Plan }) {
  const synopsis = useText(SYNOPSIS, "text");
  const title = signal(props.plan.title);
  const later = debounced();
  const rename = (value: string) => {
    title.set(value);
    later(() => call((c) => c.RenameBook({ title: value.trim() })));
  };
  return (
    <View class="flex-1">
      <View desktop={{ windowDrag: true }} class="h-11" />
      <Scroll class="flex-1" contentClass="items-center">
        <View testID="home" class="w-[600px] pb-24 pt-11">
          <Input
            testID="home-title"
            value={title()}
            placeholder="书名"
            onChange={(e) => rename(e.value)}
            class="mb-1.5 border-0 bg-transparent p-0 text-[30px] font-semibold text-foreground"
          />
          <Text class="mb-1.5 text-xs text-muted-foreground">总纲</Text>
          <Input
            testID="home-synopsis"
            multiline
            value={synopsis.value() ?? ""}
            placeholder="这本书讲什么，怎么收尾"
            onChange={(e) => synopsis.edit(e.value)}
            class="border-0 bg-transparent p-0 text-[17px] leading-8 text-foreground"
          />
          {/* As in the table of contents, a book of one volume shows no volumes. */}
          <If when={props.plan.volumes.length > 1}>
            <Each of={props.plan.volumes} key={(v) => v.id}>
              {(volume) => <VolumeSection volume={volume()} />}
            </Each>
          </If>
        </View>
      </Scroll>
    </View>
  );
}
