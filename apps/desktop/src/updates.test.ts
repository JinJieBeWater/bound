import { expect, test } from "nsh/test";
import { createUpdates, type Updater, type UpdateNotice } from "./updates.ts";

/** The updater as `nsh/updater` behaves, with the feed's answer and the downloads held by the test. */
function fakeUpdater(installed: string | undefined) {
  const prefs = { auto: true, installOnQuit: true };
  let answer: () => Promise<{
    version: string;
    canInstall: boolean;
    url: string;
  } | null> = async () => null;
  let downloaded: () => void = () => {};
  const calls: string[] = [];
  let restarted = () => {};
  const restart = new Promise<void>((done) => (restarted = done));
  const api: Updater = {
    version: () => installed,
    build: () => undefined,
    check: () => answer(),
    download: (onProgress) =>
      new Promise((done) => {
        onProgress({ received: 10, total: 40 });
        downloaded = done;
      }),
    installOnQuit: async () => void calls.push("installOnQuit"),
    installAndRestart: async () => {
      calls.push("installAndRestart");
      restarted();
    },
  };
  const said: UpdateNotice[] = [];
  const hooks = {
    notify: (notice: UpdateNotice) => void said.push(notice),
    prepare: async () => void calls.push("prepare"),
    recover: () => void calls.push("recover"),
    auto: () => prefs.auto,
    installOnQuit: () => prefs.installOnQuit,
  };
  return {
    api,
    hooks,
    prefs,
    said,
    calls,
    finds: (version: string | null, canInstall = true) =>
      (answer = async () =>
        version === null ? null : { version, canInstall, url: `https://example.test/${version}` }),
    fails: () => (answer = async () => Promise.reject(new Error("bad signature"))),
    finishDownload: () => downloaded(),
    restarted: restart,
  };
}

const texts = (said: UpdateNotice[]) => said.map((notice) => notice.text);

test("a check the writer asks for always says how it went; a background one only when an update is ready", async () => {
  const feed = fakeUpdater("0.1.0");
  const updates = createUpdates(feed.api, feed.hooks);

  await updates.check(false);
  feed.fails();
  await updates.check(false);
  expect(texts(feed.said)).toEqual([]);

  feed.finds(null);
  await updates.check(true);
  feed.fails();
  await updates.check(true);
  expect(texts(feed.said)).toEqual(["已是最新版本 0.1.0", "检查更新失败，请稍后重试"]);
  expect(updates.state().kind).toBe("idle");
});

test("a found update downloads, waits to install on quit, and 现在重启 saves before it restarts", async () => {
  const feed = fakeUpdater("0.1.0");
  const updates = createUpdates(feed.api, feed.hooks);
  feed.finds("0.2.0");

  const checking = updates.check(true);
  await Promise.resolve();
  await Promise.resolve();
  expect(updates.state()).toEqual({ kind: "downloading", version: "0.2.0" });
  expect(updates.progress()).toEqual({ received: 10, total: 40 });
  // A second check while it downloads neither checks nor downloads again.
  await updates.check(true);
  feed.finishDownload();
  await checking;

  expect(updates.state()).toEqual({ kind: "ready", version: "0.2.0", onQuit: true });
  expect(feed.calls).toEqual(["installOnQuit"]);
  expect(texts(feed.said)).toEqual([
    "正在下载 0.2.0…",
    "正在下载 0.2.0…",
    "新版本 0.2.0 已就绪，退出时自动安装",
  ]);
  expect(feed.said[2]?.action?.label).toBe("立即重启");

  feed.said[2]?.action?.run();
  await feed.restarted;
  expect(feed.calls).toEqual(["installOnQuit", "prepare", "installAndRestart"]);
});

test("a background check finds an update without a word until it is ready", async () => {
  const feed = fakeUpdater("0.1.0");
  const updates = createUpdates(feed.api, feed.hooks);
  feed.finds("0.2.0");
  const checking = updates.check(false);
  await Promise.resolve();
  await Promise.resolve();
  feed.finishDownload();
  await checking;
  expect(texts(feed.said)).toEqual(["新版本 0.2.0 已就绪，退出时自动安装"]);
});

test("an update restart that fails leaves the app as it was", async () => {
  const feed = fakeUpdater("0.1.0");
  feed.api.installAndRestart = async () => Promise.reject(new Error("read-only"));
  const updates = createUpdates(feed.api, feed.hooks);
  await updates.restart();
  expect(feed.calls).toEqual([]);

  feed.finds("0.2.0");
  const checking = updates.check(false);
  await Promise.resolve();
  await Promise.resolve();
  feed.finishDownload();
  await checking;
  await updates.restart();
  expect(feed.calls).toEqual(["installOnQuit", "prepare", "recover"]);
  expect(texts(feed.said).at(-1)).toBe("更新失败，将在下次退出时重试");
});

test("an update this copy cannot install itself is offered as a download, and a development run checks nothing", async () => {
  const feed = fakeUpdater("0.1.0");
  const updates = createUpdates(feed.api, feed.hooks);
  feed.finds("0.2.0", false);
  await updates.check(true);
  expect(feed.said[0]?.action?.label).toBe("下载");
  expect(updates.state().kind).toBe("idle");

  const dev = fakeUpdater(undefined);
  const devUpdates = createUpdates(dev.api, dev.hooks);
  devUpdates.start()();
  await devUpdates.check(true);
  expect(texts(dev.said)).toEqual(["开发版本不支持检查更新"]);
});

test("with 自动检查 off nothing checks in the background; with 退出时自动安装 off the update waits for 现在重启 until it is turned on", async () => {
  const feed = fakeUpdater("0.1.0");
  feed.prefs.auto = false;
  feed.prefs.installOnQuit = false;
  let checks = 0;
  feed.api.check = async () => (checks++, { version: "0.2.0", canInstall: true, url: "" });
  const updates = createUpdates(feed.api, feed.hooks);
  updates.start()();
  expect(checks).toBe(0);
  expect(updates.checked()).toBe(undefined);

  const checking = updates.check(true);
  await Promise.resolve();
  await Promise.resolve();
  feed.finishDownload();
  await checking;
  expect(updates.checked() !== undefined).toBe(true);
  expect(updates.state()).toEqual({ kind: "ready", version: "0.2.0", onQuit: false });
  expect(texts(feed.said).at(-1)).toBe("新版本 0.2.0 已就绪");
  expect(feed.calls).toEqual([]);

  feed.prefs.installOnQuit = true;
  await updates.armInstall();
  expect(feed.calls).toEqual(["installOnQuit"]);
  expect(updates.state()).toEqual({ kind: "ready", version: "0.2.0", onQuit: true });
});
