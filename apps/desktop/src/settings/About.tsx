import { keymap, openUrl, signal, Text, View } from "nsh";
import { currentWindow, revealPath } from "nsh/desktop";
import { Button } from "@/components/ui/button";
import { Separator } from "@/components/ui/separator";
import { type } from "../look.ts";
import type { Updates } from "../updates.ts";
import { AppIcon, updateStatus } from "./Settings.tsx";

export const REPO = "https://github.com/JinJieBeWater/bound";

/** 关于 bound: the version, 检查更新… and where to go next; Esc or ⌘W closes it. */
export function About(props: { updates: Updates; dataDir: () => string | undefined }) {
  const win = currentWindow();
  keymap.bind("mod+w", () => win.close());
  const asked = signal(false);
  const version = props.updates.version();
  const build = props.updates.build();
  return (
    <View testID="about" class="flex-1 bg-background">
      <View
        desktop={{ windowDrag: true }}
        class="flex-1 items-center justify-center gap-1 px-6 pt-4"
      >
        <AppIcon size={64} />
        <Text class={`${type.title} mt-2 text-foreground`}>Bound</Text>
        <Text class={`${type.meta} text-muted-foreground`}>
          {version === undefined ? "开发版" : `版本 ${version}${build ? `（${build}）` : ""}`}
        </Text>
        <Text class={`${type.ui} mt-2 text-muted-foreground`}>长篇小说写作工具</Text>
        <Button
          variant="secondary"
          size="sm"
          class="mt-3"
          testID="about-check"
          pending={props.updates.state().kind === "downloading"}
          onPress={() => {
            asked.set(true);
            return props.updates.check(true);
          }}
        >
          检查更新…
        </Button>
        <Text testID="about-status" class={`${type.meta} h-4 text-muted-foreground`}>
          {asked() ? updateStatus(props.updates) : ""}
        </Text>
      </View>
      <Separator />
      <View class="flex-row items-center justify-center gap-2 py-3">
        <Button variant="ghost" size="sm" onPress={() => openUrl(REPO)}>
          GitHub
        </Button>
        <Button variant="ghost" size="sm" onPress={() => openUrl(`${REPO}/issues`)}>
          反馈问题
        </Button>
        <Button
          variant="ghost"
          size="sm"
          testID="about-logs"
          disabled={props.dataDir() === undefined}
          onPress={() => revealPath(props.dataDir()!)}
        >
          打开日志
        </Button>
      </View>
    </View>
  );
}
