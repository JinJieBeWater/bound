import { expect, test } from "nsh/test";
import type { ToastApi, ToastOptions } from "@/components/ui/toast";
import { pendingUndo, toastPlain, toastUndo } from "./undo.ts";

/** A toaster as `createToaster` behaves for one id: the same id replaces the toast without its `onDismiss`. */
function fakeToaster() {
  let shown: ToastOptions | undefined;
  const api = ((_title: string, options?: ToastOptions) => {
    shown = options;
    return options?.id ?? "toast";
  }) as ToastApi;
  api.dismiss = () => {
    const gone = shown;
    shown = undefined;
    gone?.onDismiss?.({ reason: "imperative" });
  };
  return { api, shown: () => shown, timeOut: () => api.dismiss() };
}

test("撤销 and ⌘Z take an operation back once, and only while its toast shows", () => {
  const toaster = fakeToaster();
  let undone = 0;
  let settled = 0;
  toastUndo(
    toaster.api,
    "已删除「第三章」",
    { what: "删除章", run: () => undone++ },
    () => settled++,
  );
  expect(pendingUndo()?.what).toBe("删除章");

  pendingUndo()?.take();
  toaster.shown()?.action?.onPress?.();
  expect(undone).toBe(1);
  expect(settled).toBe(0);
  expect(pendingUndo()).toBeUndefined();

  toastUndo(
    toaster.api,
    "已删除「第二章」",
    { what: "删除章", run: () => undone++ },
    () => settled++,
  );
  toaster.timeOut();
  expect(pendingUndo()).toBeUndefined();
  expect(settled).toBe(1);
  expect(undone).toBe(1);
});

test("a toast that replaces one with 撤销 settles it: what it left open is finished, and ⌘Z moves on", () => {
  const toaster = fakeToaster();
  const settled: string[] = [];
  toastUndo(toaster.api, "已将《照夜》移到废纸篓", { what: "移到废纸篓", run: () => {} }, () =>
    settled.push("照夜"),
  );
  toastUndo(toaster.api, "已将《夜行》移到废纸篓", { what: "移到废纸篓", run: () => {} }, () =>
    settled.push("夜行"),
  );
  expect(settled).toEqual(["照夜"]);

  toastPlain(toaster.api, "打不开《白鹤楼》，文件可能坏了");
  expect(settled).toEqual(["照夜", "夜行"]);
  expect(pendingUndo()).toBeUndefined();
});
