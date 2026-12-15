import { Text, View } from "nsh";

/** A key, as T3 Code's `Kbd` shows it. */
export function Kbd(props: { children: string }) {
  return (
    <View class="h-5 min-w-5 items-center justify-center rounded-sm bg-muted px-1">
      <Text class="text-xs font-medium text-muted-foreground">{props.children}</Text>
    </View>
  );
}
