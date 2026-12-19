import { open, test } from "nsh/test";
import process from "process";

// Runs with `nsh test --target macos` (processes and the network need a real host), with BOUND_SERVER_ENTRY and a
// throwaway folder as both BOUND_DATA_DIR and BOUND_BOOKS_DIR: the shelf, the books it makes and the screenshots
// stay in it.
const dataDir =
  process.env.BOUND_BOOKS_DIR === process.env.BOUND_DATA_DIR
    ? process.env.BOUND_DATA_DIR
    : undefined;

test("the shelf makes a book, opens it in the book window, shows it on the shelf after, and moves it to the Trash and back", async () => {
  if (!dataDir) throw new Error("set BOUND_DATA_DIR and BOUND_BOOKS_DIR to one throwaway folder");
  const app = await open("./App.tsx", { network: "live" });
  // A shelf with no book yet says how to start; the first book brings back the grid.
  await app.waitFor("id:shelf-empty", { timeout: 20000 });
  await app.window("shelf").screenshot(`${dataDir}/shelf-empty.png`);

  await app.press("id:new-book");
  await app.type("id:new-title", "夜行");
  await app.window("shelf").screenshot(`${dataDir}/shelf-new.png`);
  await app.press("id:create-book");
  await app.waitFor("id:book-window", { timeout: 10000 });

  await app.window("book").pressClose();
  await app.waitFor("id:cover-夜行", { timeout: 10000 });
  await app.setColorScheme("light");
  await app.window("shelf").screenshot(`${dataDir}/shelf.png`);
  await app.rightClick("id:cover-夜行");
  if (!app.menu()?.some((item) => item.label === "移到废纸篓"))
    throw new Error(`menu: ${JSON.stringify(app.menu())}`);
  await app.closeMenu();
  await app.setColorScheme("dark");
  await app.window("shelf").screenshot(`${dataDir}/shelf-dark.png`);

  // Trashing the open book closes it first: the server lets go of the file before it moves.
  await app.press("id:cover-夜行");
  await app.waitFor("id:book-window", { timeout: 10000 });
  await app.keyboard.press("shift+cmd+o");
  await app.rightClick("id:cover-夜行");
  await app.chooseMenuItem("移到废纸篓");
  await app.waitUntil(() => !app.shows("id:book-window") && !app.shows("id:cover-夜行"), {
    timeout: 10000,
  });
  await app.waitUntil(() => app.texts().includes("已将《夜行》移到废纸篓"), { timeout: 10000 });
  // ⌘Z takes it back while the toast shows: the file returns where it was, and opens.
  await app.keyboard.press("mod+z");
  await app.waitFor("id:cover-夜行", { timeout: 10000 });
  await app.press("id:cover-夜行");
  await app.waitFor("id:book-window", { timeout: 10000 });
  // The shelf, closed as the book opened, no longer has the keyboard: an update notice shows in the book window.
  await app.keyboard.press("mod+k");
  await app.waitFor("id:palette", { timeout: 10000 });
  await app.press("id:palette-cmd:update");
  await app.waitUntil(() => app.texts().includes("开发版本不支持检查更新"), { timeout: 10000 });
});

test("the book window: write a chapter's title, outline and text, and find them again after reopening", async () => {
  if (!dataDir) throw new Error("set BOUND_DATA_DIR and BOUND_BOOKS_DIR to one throwaway folder");
  const app = await open("./App.tsx", { network: "live" });
  await app.waitFor("id:new-book", { timeout: 20000 });
  await app.press("id:new-book");
  await app.type("id:new-title", "照夜");
  await app.press("id:create-book");
  await app.waitFor("id:chapter-text", { timeout: 10000 });

  await app.type("id:chapter-title", "夜宴");
  await app.type("id:chapter-outline", "陆衡设宴请沈砚，席间提起师父，试探他知道多少。");
  await app.type("id:chapter-text", "陆衡的宅子在城东，门口两盏灯笼。\n沈砚进门时，席已经摆好了。");
  await app.waitUntil(() => app.texts().includes("当前 25 字"), { timeout: 10000 });
  // ⌘Z and ⇧⌘Z go through the editor's own history.
  await app.type("id:chapter-text", "灯下无人。");
  await app.waitUntil(() => (app.value("id:chapter-text") ?? "").includes("灯下无人。"), {
    timeout: 10000,
  });
  await app.keyboard.press("mod+z");
  await app.waitUntil(() => !(app.value("id:chapter-text") ?? "").includes("灯下无人。"), {
    timeout: 10000,
  });
  await app.keyboard.press("shift+mod+z");
  await app.waitUntil(() => (app.value("id:chapter-text") ?? "").includes("灯下无人。"), {
    timeout: 10000,
  });
  await app.keyboard.press("mod+z");
  await app.waitUntil(
    () =>
      app.texts().includes("当前 25 字") &&
      !(app.value("id:chapter-text") ?? "").includes("灯下无人。"),
    { timeout: 10000 },
  );
  // No persistent shelf button in the book window; outline toggle hides and shows the right-hand margin note.
  if (app.count("id:top-shelf") > 0) throw new Error("top-shelf button should not be present");
  await app.setColorScheme("light");
  await app.window("book").screenshot(`${dataDir}/book.png`);
  await app.setColorScheme("dark");
  await app.window("book").screenshot(`${dataDir}/book-dark.png`);
  await app.setColorScheme("light");
  await app.press("id:outline-toggle");
  await app.waitUntil(() => app.count("id:outline-margin") === 0, { timeout: 10000 });
  await app.press("id:outline-toggle");
  await app.waitFor("id:outline-margin", { timeout: 10000 });
  // Narrow window (< 920 main width): the same toggle flips the page to the full outline editor, and Esc returns to prose.
  await app.setViewport(760, 620);
  await app.waitUntil(() => app.count("id:outline-margin") === 0 && app.shows("id:chapter-text"), {
    timeout: 10000,
  });
  await app.window("book").screenshot(`${dataDir}/book-narrow.png`);
  await app.press("id:outline-toggle");
  await app.waitFor("id:outline-page", { timeout: 10000 });
  await app.window("book").screenshot(`${dataDir}/book-narrow-outline.png`);
  await app.keyboard.press("escape");
  await app.waitFor("id:chapter-text", { timeout: 10000 });
  await app.setViewport(1280, 820);

  await app.window("book").pressClose();
  await app.press("id:cover-照夜");
  await app.waitFor("id:chapter-text", { timeout: 10000 });
  await app.waitUntil(
    () =>
      app.value("id:chapter-text") ===
      "陆衡的宅子在城东，门口两盏灯笼。\n沈砚进门时，席已经摆好了。",
    { timeout: 10000 },
  );
  if (app.value("id:chapter-title") !== "夜宴")
    throw new Error(`title: ${app.value("id:chapter-title")}`);
});

test("the table of contents: new chapters and volumes, deleting with 撤销 or ⌘Z, extras", async () => {
  if (!dataDir) throw new Error("set BOUND_DATA_DIR and BOUND_BOOKS_DIR to one throwaway folder");
  const app = await open("./App.tsx", { network: "live" });
  await app.waitFor("id:new-book", { timeout: 20000 });
  await app.press("id:new-book");
  await app.type("id:new-title", "目录");
  await app.press("id:create-book");
  await app.waitFor("id:chapter-text", { timeout: 10000 });
  const shows = (text: string) =>
    app.waitUntil(() => app.texts().includes(text), { timeout: 10000 });
  const gone = (text: string) =>
    app.waitUntil(() => !app.texts().includes(text), { timeout: 10000 });
  // After a native context menu the test's window takes one press to become key again: spend it on a harmless one.
  const choose = async (label: string) => {
    await app.chooseMenuItem(label);
    await app.press("id:tab-toc");
  };

  const addFromSidebar = async (id: "new-chapter" | "new-volume") => {
    await app.press("id:sidebar-add");
    await app.waitFor(`id:${id}`, { timeout: 10000 });
    await app.press(`id:${id}`);
    await app.waitUntil(() => app.count(`id:${id}`) === 0, { timeout: 10000 });
  };

  await addFromSidebar("new-chapter");
  await shows("第二章");
  await addFromSidebar("new-chapter");
  await shows("第三章");

  // The last chapter goes at once, with 撤销.
  await app.rightClick("label:第三章，未写");
  await choose("删除章节");
  await shows("已删除「第三章」");
  await gone("第三章");
  await app.press("id:toast-action");
  await shows("第三章");

  // A chapter before others goes at once too; ⌘Z takes it back, even in the text.
  await app.rightClick("label:第一章，未写");
  await choose("删除章节");
  await shows("已删除「第一章」");
  await gone("第三章");
  await app.window("book").screenshot(`${dataDir}/delete-toast.png`);
  await app.keyboard.press("mod+z");
  await shows("第三章");
  await gone("已删除「第一章」");

  // An extra takes no number.
  await app.rightClick("label:第二章，未写");
  await choose("设为番外");
  await shows("番外");

  // A second volume brings the volume headers, its title typed in place.
  await addFromSidebar("new-volume");
  await app.waitFor("id:volume-name", { timeout: 10000 });
  await app.type("id:volume-name", "京华\n");
  await shows("第二卷 · 京华");
  await app.window("book").screenshot(`${dataDir}/toc.png`);
});

test("设定: a lore entry under its category; the home page renames the book and holds the synopsis", async () => {
  if (!dataDir) throw new Error("set BOUND_DATA_DIR and BOUND_BOOKS_DIR to one throwaway folder");
  const app = await open("./App.tsx", { network: "live" });
  await app.waitFor("id:new-book", { timeout: 20000 });
  await app.press("id:new-book");
  await app.type("id:new-title", "照夜");
  await app.press("id:create-book");
  await app.waitFor("id:chapter-text", { timeout: 10000 });
  const shows = (text: string) =>
    app.waitUntil(() => app.texts().includes(text), { timeout: 10000 });

  await app.press("id:tab-lore");
  await app.waitFor("id:lore-empty", { timeout: 10000 });
  await app.press("id:new-lore");
  await app.waitFor("id:lore-name", { timeout: 10000 });
  if (app.count("id:top-history") > 0) throw new Error("history icon should hide on lore page");
  await app.type("id:lore-name", "陆衡");
  await app.type("id:lore-category", "人物");
  await app.type("id:lore-aliases", "陆三");
  await app.type("id:lore-text", "府衙通判，四十出头。沈砚师父当年的引荐人。");
  await shows("人物");
  await shows("陆三");
  await app.window("book").screenshot(`${dataDir}/lore.png`);

  await app.press("id:book-title");
  await app.waitFor("id:home-title", { timeout: 10000 });
  if (app.count("id:top-history") > 0) throw new Error("history icon should hide on home page");
  // One volume: the home page, like the table of contents, shows no volumes.
  if (app.texts().some((t) => t.startsWith("第一卷")))
    throw new Error(`volumes on the home page: ${app.texts()}`);
  await app.type("id:home-title", "传");
  await app.type("id:home-synopsis", "被逐出师门的沈砚为洗清弑师的罪名潜入京城。");
  await shows("照夜传");
  await app.window("book").screenshot(`${dataDir}/home.png`);
});

test("selecting a lore name in the text: the bar names it, and its card shows the entry", async () => {
  if (!dataDir) throw new Error("set BOUND_DATA_DIR and BOUND_BOOKS_DIR to one throwaway folder");
  const app = await open("./App.tsx", { network: "live" });
  await app.waitFor("id:new-book", { timeout: 20000 });
  await app.press("id:new-book");
  await app.type("id:new-title", "选中");
  await app.press("id:create-book");
  await app.waitFor("id:chapter-text", { timeout: 10000 });

  await app.press("id:tab-lore");
  await app.press("id:new-lore");
  await app.waitFor("id:lore-name", { timeout: 10000 });
  await app.type("id:lore-name", "陆衡");
  await app.type("id:lore-category", "人物");
  await app.type("id:lore-aliases", "陆三");
  // Four lines in the card: with the name on the first line of the page there is no room for the card above it.
  await app.type(
    "id:lore-text",
    "府衙通判，四十出头。沈砚师父当年的引荐人，表面温和，说话爱绕圈子。十年前师父出事那晚，他在城外，这件事只有老周知道。爱喝酒，但从不在外人面前喝醉。左手戴一枚旧扳指，是师父送的。想要的东西，他从不开口要。",
  );
  await app.press("id:tab-toc");
  await app.press("text:第一章");
  await app.waitFor("id:chapter-text", { timeout: 10000 });

  // The whole text is the name: a drag from below it back to its start selects it.
  await app.type("id:chapter-text", "陆衡");
  await app.drag("id:chapter-text", { x: -400, y: -300 });
  await app.waitFor("id:selection-lore", { timeout: 10000 });
  await app.press("id:selection-lore");
  await app.waitFor("id:lore-card", { timeout: 10000 });
  await app.waitUntil(() => app.texts().some((t) => t.startsWith("府衙通判")), { timeout: 10000 });
  await app.window("book").screenshot(`${dataDir}/selection.png`);
  // 查看设定 (⌘I) opens the card with the keys in it: Esc folds it back to the bar, Return opens the entry.
  await app.press("id:selection-lore");
  await app.waitUntil(() => !app.shows("id:lore-card"), { timeout: 10000 });
  await app.keyboard.press("mod+i");
  await app.waitFor("id:lore-card", { timeout: 10000 });
  await app.keyboard.press("escape");
  await app.waitUntil(() => !app.shows("id:lore-card") && app.shows("id:selection-bar"), {
    timeout: 10000,
  });
  await app.keyboard.press("mod+i");
  await app.waitFor("id:lore-card", { timeout: 10000 });
  await app.keyboard.press("enter");
  await app.waitFor("id:lore-name", { timeout: 10000 });
});

test("搜索全书 from a selection: the palette finds every place, lists them in the sidebar, and goes to one", async () => {
  if (!dataDir) throw new Error("set BOUND_DATA_DIR and BOUND_BOOKS_DIR to one throwaway folder");
  const app = await open("./App.tsx", { network: "live" });
  await app.waitFor("id:new-book", { timeout: 20000 });
  await app.press("id:new-book");
  await app.type("id:new-title", "搜索");
  await app.press("id:create-book");
  await app.waitFor("id:chapter-text", { timeout: 10000 });
  const shows = (text: string) =>
    app.waitUntil(() => app.texts().some((t) => t.includes(text)), { timeout: 10000 });

  await app.type("id:chapter-title", "告示");
  await app.type("id:chapter-text", "画像");
  await app.press("id:sidebar-add");
  await app.waitFor("id:new-chapter", { timeout: 10000 });
  await app.press("id:new-chapter");
  await app.waitFor("text:第二章", { timeout: 10000 });
  await app.type("id:chapter-title", "画像");
  await app.type("id:chapter-text", "老周把画像翻过来。\n宫里的画师只给活人画画像。");
  await app.press("label:第一章 告示");
  await app.waitUntil(() => app.value("id:chapter-text") === "画像", { timeout: 10000 });

  // ⌘K starts with the selected words.
  await app.drag("id:chapter-text", { x: -400, y: -300 });
  await app.waitFor("id:selection-search", { timeout: 10000 });
  await app.keyboard.press("mod+k");
  await app.waitFor("id:palette", { timeout: 10000 });
  await shows("正文 · 3 处");
  await app.window("book").screenshot(`${dataDir}/palette.png`);

  await app.keyboard.press("down");
  await app.window("book").screenshot(`${dataDir}/palette-down.png`);

  await app.press("id:palette-list-all");
  await app.waitFor("id:search-results", { timeout: 10000 });
  await shows("3 处");
  // The results take the sidebar: neither 目录 nor 设定 shows.
  if (app.count("id:tab-toc") > 0) throw new Error("the tabs show beside the search results");
  await app.press("text:宫里的画师只给活人画画像。");
  await app.waitUntil(() => (app.value("id:chapter-text") ?? "").startsWith("老周"), {
    timeout: 10000,
  });
  await app.window("book").screenshot(`${dataDir}/search-results.png`);

  // The query stays editable and the hits follow it.
  await app.clear("id:search-query");
  await app.type("id:search-query", "老周");
  await shows("1 处");
  await app.keyboard.press("escape");
  await app.waitFor("id:tab-toc", { timeout: 10000 });
});

test("history: the chapter's versions in a dialog over its text, closed with 关闭", async () => {
  if (!dataDir) throw new Error("set BOUND_DATA_DIR and BOUND_BOOKS_DIR to one throwaway folder");
  const app = await open("./App.tsx", { network: "live" });
  await app.waitFor("id:new-book", { timeout: 20000 });
  await app.press("id:new-book");
  await app.type("id:new-title", "历史");
  await app.press("id:create-book");
  await app.waitFor("id:chapter-text", { timeout: 10000 });
  await app.type("id:chapter-title", "夜雨入城");
  // Opened from the table of contents, the chapter starts at its top; the caret then follows the typing.
  await app.waitFor("label:第一章 夜雨入城，未写", { timeout: 10000 });
  await app.press("label:第一章 夜雨入城，未写");
  await app.type("id:chapter-text", "雨是从黄昏开始下的。\n沈砚把斗笠压得更低些。");
  await app.waitUntil(() => app.texts().includes("当前 19 字"), { timeout: 10000 });

  await app.rightClick("label:第一章 夜雨入城");
  await app.chooseMenuItem("历史版本");
  await app.waitFor("id:history", { timeout: 10000 });
  await app.waitUntil(() => app.texts().includes("当前 · +19 字"), { timeout: 10000 });
  if (!app.shows("id:chapter-text")) throw new Error("the history took the text's place");
  await app.window("book").screenshot(`${dataDir}/history.png`);
  if (app.enabled("id:history-restore"))
    throw new Error("the current version cannot be restored over itself");
  await app.press("id:history-exit");
  await app.waitFor("id:chapter-text", { timeout: 10000 });
  // Back in the text, the caret is where the writer left it.
  await app.type("id:chapter-text", "雨很大。");
  await app.waitUntil(
    () => app.value("id:chapter-text") === "雨是从黄昏开始下的。\n沈砚把斗笠压得更低些。雨很大。",
    { timeout: 10000 },
  );
});

test("回收站: a deleted chapter is listed with where it was, and 恢复 puts it back", async () => {
  if (!dataDir) throw new Error("set BOUND_DATA_DIR and BOUND_BOOKS_DIR to one throwaway folder");
  const app = await open("./App.tsx", { network: "live" });
  await app.waitFor("id:new-book", { timeout: 20000 });
  await app.press("id:new-book");
  await app.type("id:new-title", "回收");
  await app.press("id:create-book");
  await app.waitFor("id:chapter-text", { timeout: 10000 });
  const shows = (text: string) =>
    app.waitUntil(() => app.texts().some((t) => t.includes(text)), { timeout: 10000 });
  await app.press("id:sidebar-add");
  await app.waitFor("id:new-chapter", { timeout: 10000 });
  await app.press("id:new-chapter");
  await app.waitFor("text:第二章", { timeout: 10000 });
  await app.type("id:chapter-title", "旧城");
  await app.waitFor("label:第二章 旧城，未写", { timeout: 10000 });

  await app.press("label:第一章，未写");

  await app.keyboard.press("mod+k");
  await app.waitFor("id:palette", { timeout: 10000 });
  await app.press("id:palette-cmd:trash");
  await app.waitFor("id:trash", { timeout: 10000 });
  await shows("回收站为空");
  // A chapter deleted while the page is open shows up on it.
  await app.rightClick("label:第二章 旧城，未写");
  await app.chooseMenuItem("删除章节");
  // After a native context menu the test's window takes one press to become key again.
  await app.press("id:tab-toc");
  await shows("第一卷 · 刚刚删除");
  await app.window("book").screenshot(`${dataDir}/trash.png`);
  await app.press("id:restore-旧城");
  await shows("已恢复");
  await app.press("id:toast-action");
  await app.waitUntil(() => app.value("id:chapter-title") === "旧城", { timeout: 10000 });
});

test("opening another book shows that book, and what was just typed in the last one is kept", async () => {
  if (!dataDir) throw new Error("set BOUND_DATA_DIR and BOUND_BOOKS_DIR to one throwaway folder");
  const app = await open("./App.tsx", { network: "live" });
  const create = async (title: string) => {
    await app.waitFor("id:new-title", { timeout: 20000 });
    await app.type("id:new-title", title);
    await app.press("id:create-book");
  };
  await app.waitFor("id:new-book", { timeout: 20000 });
  await app.press("id:new-book");
  await create("甲书");
  await app.waitFor("id:chapter-text", { timeout: 10000 });
  await app.type("id:chapter-title", "甲章");

  await app.keyboard.press("mod+n");
  await create("乙书");
  await app.waitUntil(() => app.value("id:chapter-title") === "", { timeout: 10000 });
  await app.type("id:chapter-title", "乙章");
  await app.waitFor("label:第一章 乙章，未写", { timeout: 10000 });

  await app.window("book").pressClose();
  await app.waitFor("id:cover-甲书", { timeout: 10000 });
  await app.setColorScheme("light");
  // By now the earlier tests have put several books on the shelf.
  await app.window("shelf").screenshot(`${dataDir}/shelf-many.png`);
  await app.press("id:cover-甲书");
  await app.waitUntil(() => app.value("id:chapter-title") === "甲章", { timeout: 10000 });
});

test("⌘F finds in the chapter: Return goes to the next hit, Esc puts the keys back on it, ⌘G goes on with the bar closed", async () => {
  if (!dataDir) throw new Error("set BOUND_DATA_DIR and BOUND_BOOKS_DIR to one throwaway folder");
  const app = await open("./App.tsx", { network: "live" });
  await app.waitFor("id:new-book", { timeout: 20000 });
  await app.press("id:new-book");
  await app.type("id:new-title", "查找");
  await app.press("id:create-book");
  await app.waitFor("id:chapter-text", { timeout: 10000 });
  await app.type("id:chapter-text", "陆衡的宅子在城东。\n陆衡给自己斟满。");

  // From the caret at the end, the first hit is the one after it, round to the start.
  await app.keyboard.press("mod+f");
  await app.waitFor("id:find-input", { timeout: 10000 });
  await app.type("id:find-input", "陆衡");
  await app.waitUntil(() => app.texts().includes("1/2"), { timeout: 10000 });
  await app.keyboard.press("enter");
  await app.waitUntil(() => app.texts().includes("2/2"), { timeout: 10000 });
  await app.setColorScheme("light");
  await app.window("book").screenshot(`${dataDir}/find.png`);
  await app.setColorScheme("dark");
  await app.window("book").screenshot(`${dataDir}/find-dark.png`);
  await app.setColorScheme("light");

  // Esc: the bar goes and the keys are on the text, the current hit selected: ⌘X cuts it.
  await app.keyboard.press("escape");
  await app.waitUntil(() => app.count("id:find-bar") === 0, { timeout: 10000 });
  await app.keyboard.press("mod+x");
  await app.waitUntil(() => app.value("id:chapter-text") === "陆衡的宅子在城东。\n给自己斟满。", {
    timeout: 10000,
  });
  // ⌘G with the bar closed goes on with the same word, to the one hit left.
  await app.keyboard.press("mod+g");
  await app.keyboard.press("mod+x");
  await app.waitUntil(() => app.value("id:chapter-text") === "的宅子在城东。\n给自己斟满。", {
    timeout: 10000,
  });

  // In the history too; its first Esc closes the bar, the next leaves the history.
  await app.keyboard.press("alt+mod+y");
  await app.waitFor("id:history", { timeout: 10000 });
  await app.keyboard.press("mod+f");
  await app.waitFor("id:find-input", { timeout: 10000 });
  await app.clear("id:find-input");
  await app.type("id:find-input", "宅子");
  await app.waitUntil(() => app.texts().includes("1/1"), { timeout: 10000 });
  await app.window("book").screenshot(`${dataDir}/find-history.png`);
  await app.keyboard.press("escape");
  await app.waitUntil(() => app.count("id:find-bar") === 0, { timeout: 10000 });
  if (!app.shows("id:history")) throw new Error("the first Esc left the history");
  await app.keyboard.press("escape");
  await app.waitFor("id:chapter-text", { timeout: 10000 });
});

test("the page follows the caret while typing, a chapter opened again shows its text, and a jump brings its hit to the middle", async () => {
  if (!dataDir) throw new Error("set BOUND_DATA_DIR and BOUND_BOOKS_DIR to one throwaway folder");
  const app = await open("./App.tsx", { network: "live" });
  await app.waitFor("id:new-book", { timeout: 20000 });
  await app.press("id:new-book");
  await app.type("id:new-title", "长章");
  await app.press("id:create-book");
  await app.waitFor("id:chapter-text", { timeout: 10000 });
  const text = () => app.layout("id:chapter-text");

  // The caret is at the end of the text: the text's bottom edge is on screen, not above it.
  await app.type("id:chapter-text", "雨是从黄昏开始下的。\n".repeat(60) + "城门口站着画师。");
  await app.waitUntil(
    () => {
      const t = text();
      return t !== null && t.y < 0 && t.y + t.height > 400 && t.y + t.height <= 820;
    },
    { timeout: 10000 },
  );

  // Opened again after the book was closed, the chapter starts at its top: its text is on screen.
  await app.press("id:sidebar-add");
  await app.waitFor("id:new-chapter", { timeout: 10000 });
  await app.press("id:new-chapter");
  await app.waitFor("text:第二章", { timeout: 10000 });
  await app.window("book").pressClose();
  await app.press("id:cover-长章");
  await app.waitFor("label:第一章", { timeout: 10000 });
  await app.press("label:第一章");
  await app.waitUntil(() => (app.value("id:chapter-text") ?? "").length > 500, { timeout: 10000 });
  await app.waitUntil(
    () => {
      const t = text();
      return t !== null && t.y > 0;
    },
    { timeout: 10000 },
  );

  // A jump to a hit near the end of the chapter scrolls the page to it.
  await app.keyboard.press("mod+k");
  await app.waitFor("id:palette", { timeout: 10000 });
  await app.type("id:palette >> nth=0", "画师");
  await app.waitFor("id:palette >> text:城门口站着画师。", { timeout: 10000 });
  await app.press("id:palette >> text:城门口站着画师。");
  await app.waitUntil(
    () => {
      const t = text();
      return t !== null && t.y < 0 && t.y + t.height <= 820;
    },
    { timeout: 10000 },
  );
  await app.window("book").screenshot(`${dataDir}/jump-far.png`);
});

test("设置 is one window: ⌘, again brings it back on its page, and the title row stays when the sidebar goes", async () => {
  if (!dataDir) throw new Error("set BOUND_DATA_DIR and BOUND_BOOKS_DIR to one throwaway folder");
  const app = await open("./App.tsx", { network: "live" });
  await app.waitFor("id:new-book", { timeout: 20000 });
  await app.press("id:new-book");
  await app.type("id:new-title", "设置");
  await app.press("id:create-book");
  await app.waitFor("id:chapter-text", { timeout: 10000 });

  // The sidebar's toggle sits beside the book's name; collapsed, both stay at the title bar's start.
  await app.press("id:sidebar-toggle");
  await app.waitUntil(() => !app.shows("id:tab-toc") && app.shows("id:book-title"), {
    timeout: 10000,
  });
  await app.window("book").screenshot(`${dataDir}/book-collapsed.png`);
  await app.press("id:sidebar-toggle");
  await app.waitFor("id:tab-toc", { timeout: 10000 });
  // Its edge drags it wider, as far as 360, and it stays that wide.
  await app.drag("id:sidebar-edge", { x: 200 });
  await app.waitUntil(
    () => app.layout("id:sidebar")?.width === 360 && app.storage()["sidebar-width"] === "360",
    { timeout: 10000 },
  );

  await app.keyboard.press("mod+k");
  await app.waitFor("id:palette", { timeout: 10000 });
  await app.press("id:palette-cmd:settings");
  await app.waitFor("id:settings", { timeout: 10000 });
  await app.press("id:settings-writing");
  await app.waitFor("id:prose-preview", { timeout: 10000 });
  await app.window("settings").screenshot(`${dataDir}/settings-writing.png`);
  await app.press("id:settings-keys");
  await app.waitUntil(() => app.texts().includes("查看选中设定"), { timeout: 10000 });
  await app.window("settings").screenshot(`${dataDir}/settings-keys.png`);

  // Asked for again from the book window, it is the same window, still on its page.
  await app.press("id:tab-toc");
  await app.keyboard.press("mod+,");
  await app.waitUntil(
    () =>
      app.windowIds().filter((id) => id === "settings").length === 1 &&
      app.texts().includes("查看选中设定"),
    {
      timeout: 10000,
    },
  );
});
