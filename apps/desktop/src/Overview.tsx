// Every `ui` component in each variant, size and state, as the guides ask: a page for checking the system, opened from
// 帮助 › 组件总览 in development only (not in the packaged app). The appearance switch at the top flips the whole app.
import {
  cleanup,
  colorScheme,
  Scroll,
  setColorScheme,
  signal,
  Text,
  token,
  View,
  type JSX,
} from "nsh";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { Badge } from "@/components/ui/badge";
import { Button, IconButton } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@/components/ui/empty";
import { Field, FieldDescription, FieldError, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Kbd } from "@/components/ui/kbd";
import { ListItem } from "@/components/ui/list-item";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Separator } from "@/components/ui/separator";
import { Sheet, SheetContent, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { Skeleton } from "@/components/ui/skeleton";
import { Spinner } from "@/components/ui/spinner";
import { Switch } from "@/components/ui/switch";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { createToaster } from "@/components/ui/toast";
import { Toggle } from "@/components/ui/toggle";
import { tooltipBubble } from "@/components/ui/tooltip";
import { ChevronDown, Plus, Search, TextAlignStart, Trash2, X } from "@/components/icons";
import { type } from "./look.ts";

function Section(props: { title: string; children: JSX.Element }) {
  return (
    <View class="gap-3 border-t border-border py-6">
      <Text role="header" class={`${type.title} text-foreground`}>
        {props.title}
      </Text>
      {props.children}
    </View>
  );
}

const Row = (props: { children: JSX.Element }) => (
  <View class="flex-row flex-wrap items-center gap-3">{props.children}</View>
);

const variants = ["default", "secondary", "ghost", "destructive"] as const;

export function Overview() {
  const tab = signal("toc");
  const checked = signal(true);
  const on = signal(true);
  const choice = signal<string | null>("cn");
  const dialog = signal(false);
  const sheet = signal(false);
  const { toast, toaster: Toaster } = createToaster();
  cleanup(() => setColorScheme("system"));
  return (
    <View testID="overview" class="flex-1 bg-background">
      <View desktop={{ windowDrag: true }} class="h-(--h-bar)" />
      <Scroll class="flex-1" contentClass="px-12 pb-12">
        <View class="flex-row items-center justify-between">
          <Text class={`${type.heading} text-foreground`}>组件总览</Text>
          <Tabs
            value={colorScheme()}
            onValueChange={(v) => setColorScheme(v === "dark" ? "dark" : "light")}
          >
            <TabsList>
              <TabsTrigger value="light">浅色</TabsTrigger>
              <TabsTrigger value="dark">深色</TabsTrigger>
            </TabsList>
          </Tabs>
        </View>

        <Section title="Button · md / sm · 静止、禁用、请求中">
          {(["default", "sm"] as const).map((size) => (
            <Row>
              {variants.map((variant) => (
                <Button variant={variant} size={size} icon={Plus}>
                  {variant}
                </Button>
              ))}
              <Button size={size} disabled>
                禁用
              </Button>
              <Button size={size} variant="secondary" pending>
                请求中
              </Button>
            </Row>
          ))}
          <Row>
            <IconButton
              icon={Search}
              size="sm"
              accessibilityLabel="sm"
              tooltip={tooltipBubble("sm", { shortcut: "mod+k" })}
            />
            <IconButton icon={Trash2} accessibilityLabel="md" />
            <IconButton icon={Trash2} disabled accessibilityLabel="禁用" />
          </Row>
        </Section>

        <Section title="Toggle · 关、开、禁用">
          <Row>
            <Toggle icon={TextAlignStart} accessibilityLabel="关" />
            <Toggle icon={TextAlignStart} defaultPressed accessibilityLabel="开" />
            <Toggle icon={TextAlignStart} disabled accessibilityLabel="禁用" />
            <Toggle size="sm" defaultPressed>
              陆衡
            </Toggle>
          </Row>
        </Section>

        <Section title="ListItem · 正文上 / 材质上">
          <View class="flex-row gap-6">
            {[false, true].map((material) => (
              <View
                class={`w-(--w-side) rounded-lg p-2 ${material ? "bg-sidebar" : "border border-border"}`}
              >
                <ListItem
                  material={material}
                  tone="heading"
                  icon={ChevronDown}
                  expanded
                  label="第一卷 雨夜"
                  end="1–12"
                />
                <ListItem
                  material={material}
                  indent={1}
                  label="第一章 夜雨入城"
                  detail="沈砚入城，遇见陆衡。"
                />
                <ListItem material={material} indent={1} current label="第二章 旧城" />
                <ListItem
                  material={material}
                  indent={1}
                  tone="quiet"
                  label="第三章 府衙"
                  end="未写"
                />
                <ListItem material={material} disabled label="禁用" />
                <ListItem material={material} tone="quiet" icon={Plus} label="新章" />
              </View>
            ))}
          </View>
        </Section>

        <Section title="Tabs">
          <View class="w-(--w-side)">
            <Tabs value={tab()} onValueChange={tab.set}>
              <TabsList fill>
                <TabsTrigger value="toc">目录</TabsTrigger>
                <TabsTrigger value="lore">设定</TabsTrigger>
              </TabsList>
            </Tabs>
          </View>
        </Section>

        <Section title="Input · Field">
          <View class="w-[400px] gap-4">
            <Field>
              <FieldLabel>书名</FieldLabel>
              <Input placeholder="书名" />
              <FieldDescription>放在「文稿」的 bound 文件夹里。</FieldDescription>
            </Field>
            <Field invalid>
              <FieldLabel>书名</FieldLabel>
              <Input value="照夜" />
              <FieldError>没能创建，磁盘可能满了。</FieldError>
            </Field>
            <Input multiline placeholder="多行" />
            <Input disabled value="禁用" />
          </View>
        </Section>

        <Section title="Checkbox · Switch · Select">
          <Row>
            <Checkbox checked={checked()} onCheckedChange={checked.set}>
              勾选
            </Checkbox>
            <Checkbox checked="indeterminate">部分</Checkbox>
            <Checkbox disabled>禁用</Checkbox>
            <Switch checked={on()} onCheckedChange={on.set} accessibilityLabel="开关" />
            <Switch disabled accessibilityLabel="禁用" />
            <View class="w-[200px]">
              <Select value={choice()} onValueChange={choice.set}>
                <SelectTrigger>
                  <SelectValue placeholder="选一个" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="cn">简体中文</SelectItem>
                  <SelectItem value="tw">繁體中文</SelectItem>
                </SelectContent>
              </Select>
            </View>
          </Row>
        </Section>

        <Section title="Kbd · Badge · Separator · Spinner · Skeleton">
          <Row>
            <Kbd>⌘K</Kbd>
            <Kbd>Esc</Kbd>
            <Badge>番外</Badge>
            <Badge variant="outline">只读</Badge>
            <Separator orientation="vertical" class="h-4" />
            <Spinner tint={token("muted-foreground") as string} />
            <Skeleton class="h-4 w-32 rounded-sm" />
          </Row>
        </Section>

        <Section title="Empty">
          <Empty>
            <EmptyHeader>
              <EmptyMedia variant="icon" icon={Trash2} />
              <EmptyTitle>回收站是空的</EmptyTitle>
              <EmptyDescription>删掉的章、卷和设定会先放在这里。</EmptyDescription>
            </EmptyHeader>
          </Empty>
        </Section>

        <Section title="Dialog · AlertDialog · Sheet · Toast">
          <Row>
            <Button variant="secondary" onPress={() => dialog.set(true)}>
              新建书…
            </Button>
            <AlertDialog>
              <AlertDialogTrigger>
                <Button variant="secondary">AlertDialog</Button>
              </AlertDialogTrigger>
              <AlertDialogContent>
                <AlertDialogHeader>
                  <AlertDialogTitle>永久删除这本书？</AlertDialogTitle>
                  <AlertDialogDescription>
                    只在总览页演示：bound 的删除都能撤销，不弹确认。
                  </AlertDialogDescription>
                </AlertDialogHeader>
                <AlertDialogFooter>
                  <AlertDialogCancel>取消</AlertDialogCancel>
                  <AlertDialogAction id="delete" role="destructive">
                    删除
                  </AlertDialogAction>
                </AlertDialogFooter>
              </AlertDialogContent>
            </AlertDialog>
            <Button variant="secondary" onPress={() => sheet.set(true)}>
              Sheet
            </Button>
            <Button
              variant="secondary"
              onPress={() =>
                void toast("已删除「第六十四章 白鹤楼」", {
                  action: { label: "撤销", onPress: () => {} },
                })
              }
            >
              Toast
            </Button>
          </Row>
        </Section>
      </Scroll>
      <Dialog open={dialog()} onOpenChange={dialog.set}>
        <DialogContent width={400}>
          <DialogHeader>
            <DialogTitle>新建书</DialogTitle>
            <DialogDescription>对话框：圆角 12，内边距 24，最重一档阴影。</DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="secondary" onPress={() => dialog.set(false)}>
              取消
            </Button>
            <Button onPress={() => dialog.set(false)}>创建</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <Sheet open={sheet()} onOpenChange={sheet.set}>
        <SheetContent side="right">
          <SheetHeader>
            <SheetTitle>Sheet</SheetTitle>
          </SheetHeader>
        </SheetContent>
      </Sheet>
      <Toaster />
    </View>
  );
}
