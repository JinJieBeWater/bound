import type { Preferences } from "@bound/contracts";
import { Image, keymap, Scroll, Text, View, type JSX } from "nsh";
import { TitleBar } from "nsh/base";
import { revealPath } from "nsh/desktop";
import { Button } from "@/components/ui/button";
import { Kbd } from "@/components/ui/kbd";
import { ListItem } from "@/components/ui/list-item";
import { surfaceShadow } from "@/lib/ui/theme";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Separator } from "@/components/ui/separator";
import { Switch } from "@/components/ui/switch";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Keyboard, Palette, Settings as SettingsIcon, Type } from "@/components/icons";
import icon from "../../assets/icon-macos.png";
import { paragraph, prose, sidebarGround, type } from "../look.ts";
import { chooseBooksDir, prefs, setPrefs } from "../prefs.ts";
import type { Updates } from "../updates.ts";

export type SettingsPage = "general" | "appearance" | "writing" | "keys";

const PAGES: ReadonlyArray<{ id: SettingsPage; label: string; icon: typeof SettingsIcon }> = [
  { id: "general", label: "通用", icon: SettingsIcon },
  { id: "appearance", label: "外观", icon: Palette },
  { id: "writing", label: "写作", icon: Type },
  { id: "keys", label: "快捷键", icon: Keyboard },
];

/** The app's icon, as in the Dock. */
export function AppIcon(props: { size: number }) {
  return (
    <Image
      src={icon}
      style={{ width: props.size, height: props.size }}
      accessibilityLabel="Bound"
    />
  );
}

/** 设置 (⌘,): the app's preferences, every change in force at once in every window. */
export function Settings(props: {
  page: () => SettingsPage;
  setPage: (page: SettingsPage) => void;
  updates: Updates;
}) {
  const move = (by: 1 | -1) => {
    const at = PAGES.findIndex((p) => p.id === props.page());
    props.setPage(PAGES[(at + by + PAGES.length) % PAGES.length]!.id);
  };
  keymap.bind("up", () => move(-1));
  keymap.bind("down", () => move(1));
  return (
    <View testID="settings" class="flex-1 flex-row">
      <View class={`w-[200px] border-r border-border px-2 ${sidebarGround()}`}>
        <TitleBar />
        {PAGES.map((page) => (
          <ListItem
            testID={`settings-${page.id}`}
            material
            icon={page.icon}
            label={page.label}
            current={props.page() === page.id}
            onPress={() => props.setPage(page.id)}
          />
        ))}
      </View>
      <View class="flex-1 bg-background">
        <View desktop={{ windowDrag: true }} class="h-(--h-bar)" />
        <If when={prefs()}>
          {(p) => (
            <Scroll class="flex-1" contentClass="gap-6 px-8 pb-8">
              <Text role="header" class={`${type.title} text-foreground`}>
                {PAGES.find((page) => page.id === props.page())?.label}
              </Text>
              <If when={props.page() === "general"}>
                <General prefs={p()} updates={props.updates} />
              </If>
              <If when={props.page() === "appearance"}>
                <Appearance prefs={p()} />
              </If>
              <If when={props.page() === "writing"}>
                <Writing prefs={p()} />
              </If>
              <If when={props.page() === "keys"}>
                <Keys />
              </If>
            </Scroll>
          )}
        </If>
      </View>
    </View>
  );
}

/** A titled card of rows, hairlines between them. */
function Group(props: { title: string; children: JSX.Element }) {
  return (
    <View class="gap-2">
      <Text role="header" class={`${type.meta} px-1 text-muted-foreground`}>
        {props.title}
      </Text>
      <View
        class="rounded-xl border border-border bg-card"
        style={{ boxShadow: surfaceShadow("card") }}
      >
        {props.children}
      </View>
    </View>
  );
}

/** One row of a group: its name (and a line under it), the control at its end. */
function Row(props: { label: string; detail?: string; children?: JSX.Element; first?: boolean }) {
  return (
    <>
      <If when={!props.first}>
        <Separator />
      </If>
      <View class="min-h-11 flex-row items-center gap-4 px-4 py-2">
        <View class="flex-1 gap-0.5">
          <Text class={`${type.ui} text-foreground`}>{props.label}</Text>
          <If when={props.detail}>
            <Text class={`${type.meta} text-muted-foreground`}>{props.detail}</Text>
          </If>
        </View>
        {props.children}
      </View>
    </>
  );
}

/** A choice among a few, shown at once. */
function Segmented<T extends string | number>(props: {
  label: string;
  value: T;
  options: ReadonlyArray<[T, string]>;
  onChange: (value: T) => void;
}) {
  return (
    <Tabs
      value={String(props.value)}
      onValueChange={(v) =>
        props.onChange(props.options.find(([value]) => String(value) === v)![0])
      }
    >
      <TabsList accessibilityLabel={props.label}>
        {props.options.map(([value, label]) => (
          <TabsTrigger value={String(value)}>{label}</TabsTrigger>
        ))}
      </TabsList>
    </Tabs>
  );
}

const ago = (at: Date | undefined) => {
  if (at === undefined) return "尚未检查";
  const minutes = Math.floor((Date.now() - at.getTime()) / 60_000);
  if (minutes < 1) return "刚刚检查";
  if (minutes < 60) return `${minutes} 分钟前检查`;
  const hours = Math.floor(minutes / 60);
  return hours < 24 ? `${hours} 小时前检查` : `${Math.floor(hours / 24)} 天前检查`;
};

const megabytes = (bytes: number) => `${(bytes / 1_048_576).toFixed(1)} MB`;

/** Where the updates are, in a line: the settings' card and 关于 bound say it the same way. */
export function updateStatus(updates: Updates) {
  const state = updates.state();
  const version = updates.version();
  if (state.kind === "downloading") return `正在下载 ${state.version}…`;
  if (state.kind === "ready") return `新版本 ${state.version} 已就绪`;
  if (version === undefined) return "开发版本不支持检查更新";
  return updates.checked() === undefined ? `Bound ${version}` : `已是最新版本 ${version}`;
}

function General(props: { prefs: Preferences; updates: Updates }) {
  const updates = props.updates;
  const status = () => updateStatus(updates);
  const detail = () => {
    const state = updates.state();
    const got = updates.progress();
    if (state.kind === "downloading")
      return got
        ? `${megabytes(got.received)}${got.total ? ` / ${megabytes(got.total)}` : ""}`
        : "";
    if (state.kind === "ready") return state.onQuit ? "退出时自动安装" : "重启后生效";
    return `${ago(updates.checked())}${updates.build() ? ` · Build ${updates.build()}` : ""}`;
  };
  const fraction = () => {
    const got = updates.progress();
    return got?.total ? Math.min(1, got.received / got.total) : 0;
  };
  // The packaged app's environment has no HOME.
  const shortPath = (path: string) => path.replace(/^\/Users\/[^/]+(?=\/|$)/, "~");
  return (
    <>
      <Group title="更新">
        <View class="gap-3 px-4 py-3">
          <View class="flex-row items-center gap-3">
            <AppIcon size={44} />
            <View class="flex-1 gap-0.5">
              <Text testID="update-status" class={`${type.ui} font-semibold text-foreground`}>
                {status()}
              </Text>
              <Text class={`${type.meta} text-muted-foreground`}>{detail()}</Text>
            </View>
            <If
              when={updates.state().kind === "ready"}
              else={
                <Button
                  variant="secondary"
                  size="sm"
                  testID="update-check"
                  pending={updates.state().kind === "downloading"}
                  onPress={() => updates.check(true)}
                >
                  检查更新
                </Button>
              }
            >
              <Button size="sm" testID="update-restart" onPress={() => updates.restart()}>
                立即重启
              </Button>
            </If>
          </View>
          <If when={updates.state().kind === "downloading"}>
            <View class="h-1 overflow-hidden rounded-full bg-accent">
              <View
                class="h-1 rounded-full bg-primary"
                style={{ width: `${Math.round(fraction() * 100)}%` }}
              />
            </View>
          </If>
        </View>
        <Row label="自动检查更新">
          <Switch
            testID="pref-auto-update"
            accessibilityLabel="自动检查更新"
            checked={props.prefs.autoUpdate}
            onCheckedChange={(on) => setPrefs({ autoUpdate: on })}
          />
        </Row>
        <Row label="退出时自动安装">
          <Switch
            testID="pref-install-on-quit"
            accessibilityLabel="退出时自动安装"
            checked={props.prefs.installOnQuit}
            onCheckedChange={(on) => setPrefs({ installOnQuit: on })}
          />
        </Row>
      </Group>
      <Group title="文件与启动">
        <Row first label="默认存储位置" detail={shortPath(props.prefs.booksDir)}>
          <Button variant="secondary" size="sm" testID="pref-books-dir" onPress={chooseBooksDir}>
            更改…
          </Button>
          <Button
            variant="ghost"
            size="sm"
            onPress={() => revealPath(props.prefs.booksDir).catch(() => {})}
          >
            在 Finder 中显示
          </Button>
        </Row>
        <Row label="启动时打开">
          <View class="w-48">
            <Select
              value={props.prefs.launch}
              onValueChange={(v) => setPrefs({ launch: v === "shelf" ? "shelf" : "lastBook" })}
            >
              <SelectTrigger size="sm" testID="pref-launch" accessibilityLabel="启动时打开">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="lastBook">上次打开的书籍</SelectItem>
                <SelectItem value="shelf">书架</SelectItem>
              </SelectContent>
            </Select>
          </View>
        </Row>
      </Group>
    </>
  );
}

function Appearance(props: { prefs: Preferences }) {
  return (
    <Group title="界面">
      <Row first label="外观">
        <Segmented
          label="外观"
          value={props.prefs.appearance}
          options={[
            ["system", "跟随系统"],
            ["light", "浅色"],
            ["dark", "深色"],
          ]}
          onChange={(appearance) => setPrefs({ appearance })}
        />
      </Row>
      <Row label="侧栏半透明效果">
        <Switch
          testID="pref-translucent"
          accessibilityLabel="侧栏半透明效果"
          checked={props.prefs.translucentSidebar}
          onCheckedChange={(on) => setPrefs({ translucentSidebar: on })}
        />
      </Row>
    </Group>
  );
}

const FONTS: ReadonlyArray<[Preferences["proseFont"], string]> = [
  ["songti", "宋体（Songti SC）"],
  ["pingfang", "苹方（PingFang SC）"],
  ["kaiti", "楷体（Kaiti SC）"],
  ["yuanti", "圆体（Yuanti SC）"],
  ["system", "系统无衬线"],
];

function Writing(props: { prefs: Preferences }) {
  return (
    <>
      <Group title="正文排版">
        <Row first label="正文字体">
          <View class="w-48">
            <Select
              value={props.prefs.proseFont}
              onValueChange={(v) =>
                setPrefs({ proseFont: FONTS.find(([font]) => font === v)?.[0] ?? "songti" })
              }
            >
              <SelectTrigger size="sm" testID="pref-font" accessibilityLabel="正文字体">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {FONTS.map(([font, label]) => (
                  <SelectItem value={font}>{label}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </View>
        </Row>
        <Row label="字号">
          <Segmented
            label="字号"
            value={props.prefs.proseSize}
            options={[
              [16, "16"],
              [18, "18"],
              [20, "20"],
              [22, "22"],
            ]}
            onChange={(proseSize) => setPrefs({ proseSize })}
          />
        </Row>
        <Row label="行距">
          <Segmented
            label="行距"
            value={props.prefs.leading}
            options={[
              ["compact", "紧凑"],
              ["standard", "标准"],
              ["loose", "宽松"],
            ]}
            onChange={(leading) => setPrefs({ leading })}
          />
        </Row>
        <Row label="正文栏宽">
          <Segmented
            label="正文栏宽"
            value={props.prefs.column}
            options={[
              ["narrow", "窄"],
              ["standard", "标准"],
              ["wide", "宽"],
            ]}
            onChange={(column) => setPrefs({ column })}
          />
        </Row>
      </Group>
      <Group title="实时预览">
        <View testID="prose-preview" class="px-5 pb-2 pt-4">
          <Text class={`${prose(props.prefs)} ${paragraph} text-foreground`}>
            陆衡的宅子在城东，门口两盏灯笼，写的是“陆”字，墨色很新。
          </Text>
          <Text class={`${prose(props.prefs)} ${paragraph} text-foreground`}>
            “坐。”陆衡没有起身，“十年不见，你还是喜欢站在门口。”
          </Text>
        </View>
      </Group>
    </>
  );
}

const KEYS: ReadonlyArray<{ title: string; keys: ReadonlyArray<[string, ReadonlyArray<string>]> }> =
  [
    {
      title: "窗口与导航",
      keys: [
        ["搜索全书与命令", ["⌘K"]],
        ["显示 / 隐藏侧栏", ["⌘B"]],
        ["显示 / 隐藏章纲", ["⌘\\"]],
        ["书架", ["⇧⌘O"]],
        ["新建书籍", ["⌘N"]],
        ["打开", ["⌘O"]],
        ["设置", ["⌘,"]],
      ],
    },
    {
      title: "写作与查找",
      keys: [
        ["在本章查找", ["⌘F"]],
        ["查找下一个 / 上一个", ["⌘G", "⇧⌘G"]],
        ["查看选中设定", ["⌘I"]],
      ],
    },
    {
      title: "章节与历史",
      keys: [
        ["历史版本", ["⌥⌘Y"]],
        ["删除章节", ["⌘⌫"]],
        ["撤销", ["⌘Z"]],
      ],
    },
  ];

function Keys() {
  return (
    <>
      {KEYS.map((group) => (
        <Group title={group.title}>
          {group.keys.map(([label, keys], i) => (
            <Row first={i === 0} label={label}>
              <View class="flex-row gap-1">
                {keys.map((key) => (
                  <Kbd>{key}</Kbd>
                ))}
              </View>
            </Row>
          ))}
        </Group>
      ))}
    </>
  );
}
