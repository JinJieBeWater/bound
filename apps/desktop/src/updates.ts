import { openUrl, signal } from "nsh";
import * as nshUpdater from "nsh/updater";
import type { ToastApi } from "@/components/ui/toast";
import { TOAST_DURATION } from "./undo.ts";

/** A toast about updates, with at most one action (现在重启, 下载). */
export interface UpdateNotice {
  text: string;
  action?: { label: string; run: () => void };
}

/** Shows an update notice beside, not in place of, a toast with 撤销. */
export function toastUpdate(toast: ToastApi, notice: UpdateNotice) {
  const action = notice.action && { label: notice.action.label, onPress: notice.action.run };
  void toast(notice.text, { id: "update", testID: "update-toast", duration: TOAST_DURATION, action });
}

export type UpdateState = { kind: "idle" } | { kind: "downloading"; version: string } | { kind: "ready"; version: string };

/** What the updates need of `nsh/updater`, so a test can stand in for the network and the installed app. */
export interface Updater {
  /** The installed version; undefined in a development run, which does not update. */
  version: () => string | undefined;
  check: () => Promise<{ version: string; canInstall: boolean; url: string } | null>;
  download: () => Promise<void>;
  installOnQuit: () => Promise<void>;
  installAndRestart: () => Promise<void>;
}

export const nativeUpdater: Updater = {
  version: () => nshUpdater.shellInfo().version ?? undefined,
  check: () => nshUpdater.checkForUpdate(),
  download: () => nshUpdater.downloadUpdate(),
  installOnQuit: () => nshUpdater.installOnQuit(),
  installAndRestart: () => nshUpdater.installAndRestart(),
};

export const CHECK_EVERY = 6 * 60 * 60 * 1000;

export interface UpdateHooks {
  /** Shows a notice in the window in front. */
  notify: (notice: UpdateNotice) => void;
  /** Before 现在重启 quits: what a quit saves, and what to open again. */
  prepare: () => Promise<void>;
  /** The restart failed after `prepare`: the app carries on as it was. */
  recover: () => void;
}

/**
 * The app's updates: checked in the background, downloaded there and set to install as the app quits. A check the
 * writer asked for (`check(true)`) always says how it went; a background one speaks only when an update is ready.
 */
export function createUpdates(api: Updater, hooks: UpdateHooks) {
  const state = signal<UpdateState>({ kind: "idle" });
  const say = (text: string, action?: UpdateNotice["action"]) => hooks.notify({ text, action });
  const restartAction = { label: "现在重启", run: () => void restart() };
  const readyText = (version: string) => `新版本 ${version} 已下载，退出 bunsho 时更新`;
  let checking = false;

  async function check(asked: boolean) {
    const now = state();
    if (now.kind === "ready") return asked && say(readyText(now.version), restartAction);
    if (now.kind === "downloading") return asked && say(`正在下载 ${now.version}…`);
    if (api.version() === undefined) return asked && say("开发版不检查更新");
    if (checking) return;
    checking = true;
    try {
      const found = await api.check();
      if (found === null) return asked && say(`已是最新版本 ${api.version()}`);
      if (!found.canInstall) {
        console.log(`新版本 ${found.version} 没法自动安装：这份 bunsho 所在的位置不能写`);
        return asked && say(`新版本 ${found.version} 没法自动安装`, { label: "下载", run: () => void openUrl(found.url) });
      }
      state.set({ kind: "downloading", version: found.version });
      if (asked) say(`正在下载 ${found.version}…`);
      await api.download();
      await api.installOnQuit();
      state.set({ kind: "ready", version: found.version });
      say(readyText(found.version), restartAction);
    } catch (error) {
      if (state().kind === "downloading") state.set({ kind: "idle" });
      console.error("检查更新失败", error);
      if (asked) say("没能检查更新，稍后再试");
    } finally {
      checking = false;
    }
  }

  async function restart() {
    if (state().kind !== "ready") return;
    try {
      await hooks.prepare();
      await api.installAndRestart();
    } catch (error) {
      console.error("没能装上更新", error);
      hooks.recover();
      say("没能更新，退出 bunsho 时再试");
    }
  }

  /** Checks now and every six hours; nothing in a development run. Returns the stop. */
  function start() {
    if (api.version() === undefined) return () => {};
    void check(false);
    const timer = setInterval(() => void check(false), CHECK_EVERY);
    return () => clearInterval(timer);
  }

  return { state, check, restart, start };
}
