import { Text } from "nsh";
import { Tab, Tabs as BaseTabs } from "nsh/base";

/** T3 Code's `Tabs` list: a muted track, the selected tab raised on it. */
export function Tabs<T extends string>(props: { value: T; items: ReadonlyArray<{ value: T; label: string }>; onChange: (value: T) => void; class?: string }) {
  return (
    <BaseTabs class={`h-8 flex-row rounded-lg bg-accent p-[3px] ${props.class ?? ""}`} indicatorClass="inset-y-[3px] rounded-md bg-background shadow-sm">
      {props.items.map((item) => (
        <Tab testID={`tab-${item.value}`} selected={props.value === item.value} onPress={() => props.onChange(item.value)} class="flex-1 items-center justify-center">
          <Text class={`text-sm font-medium ${props.value === item.value ? "text-foreground" : "text-muted-foreground"}`}>{item.label}</Text>
        </Tab>
      ))}
    </BaseTabs>
  );
}
