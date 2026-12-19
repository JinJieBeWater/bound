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
  void toast(notice.text, {
    id: "update",
    testID: "update-toast",
    duration: TOAST_DURATION,
    action,
  });
}

/** `onQuit`: a ready update is set to install as the app quits; otherwise only 现在重启 installs it. */
export type UpdateState =
  | { kind: "idle" }
  | { kind: "downloading"; version: string }
  | { kind: "ready"; version: string; onQuit: boolean };

/** Bytes of the update downloaded so far, and of all of it when known. */
export interface UpdateProgress {
  received: number;
  total?: number | null;
}

/** What the updates need of `nsh/updater`, so a test can stand in for the network and the installed app. */
export interface Updater {
  /** The installed version; undefined in a development run, which does not update. */
  version: () => string | undefined;
  /** The installed build number; undefined in a development run. */
  build: () => number | undefined;
  check: () => Promise<{ version: string; canInstall: boolean; url: string } | null>;
  download: (onProgress: (progress: UpdateProgress) => void) => Promise<void>;
  installOnQuit: () => Promise<void>;
  installAndRestart: () => Promise<void>;
}

export const nativeUpdater: Updater = {
  version: () => nshUpdater.shellInfo().version ?? undefined,
  build: () => nshUpdater.shellInfo().build ?? undefined,
  check: () => nshUpdater.checkForUpdate(),
  download: (onProgress) => nshUpdater.downloadUpdate(onProgress),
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
  /** The writer's 自动检查并后台下载更新: without it only a check they ask for runs. */
  auto: () => boolean;
  /** The writer's 退出时自动安装: a downloaded update is set to install as the app quits. */
  installOnQuit: () => boolean;
}

/**
 * The app's updates: checked in the background, downloaded there and set to install as the app quits. A check the
 * writer asked for (`check(true)`) always says how it went; a background one speaks only when an update is ready.
 */
export function createUpdates(api: Updater, hooks: UpdateHooks) {
  const state = signal<UpdateState>({ kind: "idle" });
  const progress = signal<UpdateProgress | undefined>(undefined);
  /** When the last check that reached the feed ended. */
  const checked = signal<Date | undefined>(undefined);
  const say = (text: string, action?: UpdateNotice["action"]) => hooks.notify({ text, action });
  const restartAction = { label: "立即重启", run: () => void restart() };
  const readyText = (version: string, onQuit: boolean) =>
    `新版本 ${version} 已就绪${onQuit ? "，退出时自动安装" : ""}`;
  let checking = false;

  async function check(asked: boolean) {
    const now = state();
    if (now.kind === "ready")
      return asked && say(readyText(now.version, now.onQuit), restartAction);
    if (now.kind === "downloading") return asked && say(`正在下载 ${now.version}…`);
    if (api.version() === undefined) return asked && say("开发版本不支持检查更新");
    if (checking) return;
    checking = true;
    try {
      const found = await api.check();
      checked.set(new Date());
      if (found === null) return asked && say(`已是最新版本 ${api.version()}`);
      if (!found.canInstall) {
        console.log(`新版本 ${found.version} 没法自动安装：这份 bound 所在的位置不能写`);
        return (
          asked &&
          say(`新版本 ${found.version} 无法自动安装`, {
            label: "下载",
            run: () => void openUrl(found.url),
          })
        );
      }
      state.set({ kind: "downloading", version: found.version });
      if (asked) say(`正在下载 ${found.version}…`);
      await api.download(progress.set);
      const onQuit = hooks.installOnQuit();
      if (onQuit) await api.installOnQuit();
      state.set({ kind: "ready", version: found.version, onQuit });
      say(readyText(found.version, onQuit), restartAction);
    } catch (error) {
      if (state().kind === "downloading") state.set({ kind: "idle" });
      progress.set(undefined);
      console.error("检查更新失败", error);
      if (asked) say("检查更新失败，请稍后重试");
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
      say("更新失败，将在下次退出时重试");
    }
  }

  /** 退出时自动安装 turned on sets a downloaded update to install as the app quits. NSH cannot unset it again:
   * turned off, it holds for the next update. */
  async function armInstall() {
    const now = state();
    if (now.kind !== "ready" || now.onQuit || !hooks.installOnQuit()) return;
    try {
      await api.installOnQuit();
      state.set({ ...now, onQuit: true });
    } catch (error) {
      console.error("没能定为退出时安装", error);
    }
  }

  /** Checks now and every six hours while the writer lets it; nothing in a development run. Returns the stop. */
  function start() {
    if (api.version() === undefined) return () => {};
    const background = () => void (hooks.auto() && check(false));
    background();
    const timer = setInterval(background, CHECK_EVERY);
    return () => clearInterval(timer);
  }

  return {
    state,
    progress,
    checked,
    version: api.version,
    build: api.build,
    check,
    restart,
    start,
    armInstall,
  };
}

export type Updates = ReturnType<typeof createUpdates>;
