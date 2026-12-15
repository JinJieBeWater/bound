import { open, test } from "nsh/test";
import process from "process";

// Runs with `nsh test --target macos` (processes and the network need a real host), with BUNSHO_SERVER_ENTRY and a
// throwaway BUNSHO_DATA_DIR: the shelf, the books it makes and the screenshots stay in that folder.
const dataDir = process.env.BUNSHO_DATA_DIR;

test("the shelf makes a book, opens it in the book window, and shows it on the shelf after", async () => {
  if (!dataDir) throw new Error("set BUNSHO_DATA_DIR to a throwaway folder");
  const app = await open("./App.tsx", { network: "live" });
  await app.waitFor("id:new-book", { timeout: 20000 });

  await app.press("id:new-book");
  await app.type("id:new-title", "夜行");
  await app.clear("id:new-path");
  await app.type("id:new-path", `${dataDir}/夜行.bunsho`);
  await app.press("id:create-book");
  await app.waitFor("id:book-window", { timeout: 10000 });

  await app.window("book").pressClose();
  await app.waitFor("id:cover-夜行", { timeout: 10000 });
  await app.setColorScheme("light");
  await app.window("shelf").screenshot(`${dataDir}/shelf.png`);
  await app.setColorScheme("dark");
  await app.window("shelf").screenshot(`${dataDir}/shelf-dark.png`);
});

test("the book window: write a chapter's title, outline and text, and find them again after reopening", async () => {
  if (!dataDir) throw new Error("set BUNSHO_DATA_DIR to a throwaway folder");
  const app = await open("./App.tsx", { network: "live" });
  await app.waitFor("id:new-book", { timeout: 20000 });
  await app.press("id:new-book");
  await app.type("id:new-title", "照夜");
  await app.clear("id:new-path");
  await app.type("id:new-path", `${dataDir}/照夜.bunsho`);
  await app.press("id:create-book");
  await app.waitFor("id:chapter-text", { timeout: 10000 });

  await app.type("id:chapter-title", "夜宴");
  await app.type("id:chapter-outline", "陆衡设宴请沈砚，席间提起师父，试探他知道多少。");
  await app.type("id:chapter-text", "陆衡的宅子在城东，门口两盏灯笼。\n沈砚进门时，席已经摆好了。");
  await app.waitUntil(() => app.texts().includes("本章 25 字"), { timeout: 10000 });
  await app.setColorScheme("light");
  await app.window("book").screenshot(`${dataDir}/book.png`);
  await app.setColorScheme("dark");
  await app.window("book").screenshot(`${dataDir}/book-dark.png`);

  await app.window("book").pressClose();
  await app.press("id:cover-照夜");
  await app.waitFor("id:chapter-text", { timeout: 10000 });
  await app.waitUntil(() => app.value("id:chapter-text") === "陆衡的宅子在城东，门口两盏灯笼。\n沈砚进门时，席已经摆好了。", { timeout: 10000 });
  if (app.value("id:chapter-title") !== "夜宴") throw new Error(`title: ${app.value("id:chapter-title")}`);
});
