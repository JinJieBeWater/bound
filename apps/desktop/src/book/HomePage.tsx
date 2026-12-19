import { SYNOPSIS, type Plan, type PlanVolume } from "@bound/contracts";
import { Scroll, signal, Text, token, View } from "nsh";
import { Input } from "nsh/base";
import { Separator } from "@/components/ui/separator";
import { call } from "../client.ts";
import { useText } from "./ChapterEditor.tsx";
import { chineseNumber } from "./format.ts";
import { debounced } from "./textSync.ts";
import { column, type } from "../look.ts";
import { Prose } from "./Prose.tsx";
import { TopBar } from "./TopBar.tsx";

function VolumeSection(props: { volume: PlanVolume }) {
  const title = useText(props.volume.id, "title");
  const outline = useText(props.volume.id, "outline");
  return (
    <View>
      <Separator class="my-6" />
      <Text role="header" class={`mb-1 ${type.meta} text-muted-foreground`}>
        {props.volume.number ? `第${chineseNumber(props.volume.number)}卷` : "番外卷"}
      </Text>
      <Input
        value={title.value() ?? ""}
        placeholder="未命名卷"
        accessibilityLabel="卷名"
        onChange={(e) => title.edit(e.value)}
        class={`mb-3 border-0 bg-transparent p-0 ${type.section} text-foreground placeholder:text-muted-foreground`}
      />
      <Prose text={outline} placeholder="记录本卷的主线与转折…" label="卷纲" />
    </View>
  );
}

/** The book's home: eyebrow, title, synopsis, and each volume's eyebrow, title and outline parted by hairlines. */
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
      <TopBar />
      <Scroll
        fadingEdgeLength={{ start: token("fade"), end: token("fade") }}
        class="flex-1"
        contentClass="items-center px-6"
      >
        <View testID="home" class={`${column()} pb-24`}>
          <Text class={`mb-1.5 ${type.meta} text-muted-foreground`}>书籍概览</Text>
          <Input
            testID="home-title"
            value={title()}
            placeholder="未命名书籍"
            accessibilityLabel="书名"
            onChange={(e) => rename(e.value)}
            class={`border-0 bg-transparent p-0 ${type.heading} text-foreground placeholder:text-muted-foreground`}
          />
          <Separator class="my-6" />
          <Text role="header" class={`mb-2 ${type.meta} text-muted-foreground`}>
            总纲
          </Text>
          <Prose
            testID="home-synopsis"
            text={synopsis}
            placeholder="写下全书主线、核心冲突与结局构想…"
            label="总纲"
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
