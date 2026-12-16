import { SYNOPSIS, type Plan, type PlanVolume } from "@bunsho/contracts";
import { Scroll, signal, Text, View, token } from "nsh";
import { Input } from "nsh/base";
import { call } from "../client.ts";
import { useText } from "./ChapterEditor.tsx";
import { chineseNumber } from "./format.ts";
import { debounced } from "./textSync.ts";
import { column, type } from "../look.ts";
import { Prose } from "./Prose.tsx";

function VolumeSection(props: { volume: PlanVolume }) {
  const title = useText(props.volume.id, "title");
  const outline = useText(props.volume.id, "outline");
  return (
    <View class="mt-8">
      <View class="mb-2 flex-row items-baseline gap-1">
        <If when={props.volume.number}>
          {(n) => <Text class={`${type.section} text-foreground`}>第{chineseNumber(n())}卷</Text>}
        </If>
        <Input
          value={title.value() ?? ""}
          placeholder="卷名"
          accessibilityLabel="卷名"
          onChange={(e) => title.edit(e.value)}
          class={`flex-1 border-0 bg-transparent p-0 ${type.section} text-foreground placeholder:text-fg3`}
        />
      </View>
      <Prose text={outline} placeholder="卷纲" label="卷纲" />
    </View>
  );
}

/** The book's home, laid out as a chapter is: its title, the synopsis, and each volume's title and outline. */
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
      <View desktop={{ windowDrag: true }} class="h-(--h-bar)" />
      <Scroll fadingEdgeLength={{ start: token("fade"), end: token("fade") }} class="flex-1" contentClass="items-center px-6">
        <View testID="home" class={`${column()} pb-24`}>
          <Input
            testID="home-title"
            value={title()}
            placeholder="书名"
            accessibilityLabel="书名"
            onChange={(e) => rename(e.value)}
            class={`mb-6 border-0 bg-transparent p-0 ${type.heading} text-foreground placeholder:text-fg3`}
          />
          <Prose testID="home-synopsis" text={synopsis} placeholder="总纲" label="总纲" />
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
