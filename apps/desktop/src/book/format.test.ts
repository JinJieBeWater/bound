import { expect, test } from "nsh/test";
import { chapterLabel, chapterRange, chineseNumber, dayLabel, deletedLabel, deltaLabel, numbersShift, timeLabel, volumeLabel } from "./format.ts";

test("chapter numbers read as Chinese numerals", () => {
  const cases: Array<[number, string]> = [
    [1, "一"], [10, "十"], [11, "十一"], [20, "二十"], [61, "六十一"], [100, "一百"], [105, "一百零五"],
    [110, "一百一十"], [1000, "一千"], [1001, "一千零一"], [2024, "二千零二十四"], [10000, "一万"], [10086, "一万零八十六"], [12345, "一万二千三百四十五"],
  ];
  for (const [n, text] of cases) expect(chineseNumber(n)).toBe(text);
});

test("labels for chapters, extras and volumes, and a volume's range", () => {
  expect(chapterLabel({ number: 61, title: "夜宴" })).toBe("第六十一章 夜宴");
  expect(chapterLabel({ number: 3, title: "" })).toBe("第三章");
  expect(chapterLabel({ number: null, title: "雪夜" })).toBe("番外 · 雪夜");
  expect(volumeLabel({ number: 2, title: "京华" })).toBe("第二卷 · 京华");
  expect(volumeLabel({ number: 1, title: "" })).toBe("第一卷");
  expect(volumeLabel({ number: null, title: "番外" })).toBe("番外");
  const chapter = (number: number | null) => ({ id: "", number, title: "", extra: number === null, words: 0 });
  expect(chapterRange({ chapters: [chapter(49), chapter(null), chapter(64)] })).toBe("49–64");
  expect(chapterRange({ chapters: [] })).toBe("未开始");
});

test("how deleting a chapter moves the numbers after it", () => {
  expect(numbersShift([61, 62])).toBe("第六十一、六十二章会变成第六十、六十一章");
  expect(numbersShift([61, 62, 63, 64, 74])).toBe("第六十一至七十四章会变成第六十至七十三章");
  expect(numbersShift([])).toBe("");
});

test("a version's day, time and word change", () => {
  const now = new Date(2026, 11, 15, 20, 5);
  expect(dayLabel(new Date(2026, 11, 15, 0, 1), now)).toBe("今天");
  expect(dayLabel(new Date(2026, 11, 14, 23, 10), now)).toBe("昨天");
  expect(dayLabel(new Date(2026, 11, 10, 21, 40), now)).toBe("12 月 10 日");
  expect(dayLabel(new Date(2025, 0, 2, 9, 0), now)).toBe("2025 年 1 月 2 日");
  expect(timeLabel(new Date(2026, 11, 15, 7, 5))).toBe("07:05");
  expect(deltaLabel(1042)).toBe("+1,042 字");
  expect(deltaLabel(-37)).toBe("−37 字");
});

test("when something was deleted", () => {
  const now = new Date(2026, 11, 15, 20, 5);
  expect(deletedLabel(new Date(2026, 11, 15, 20, 4, 30), now)).toBe("刚刚删除");
  expect(deletedLabel(new Date(2026, 11, 15, 19, 55), now)).toBe("10 分钟前删除");
  expect(deletedLabel(new Date(2026, 11, 15, 17, 32), now)).toBe("今天 17:32 删除");
  expect(deletedLabel(new Date(2026, 11, 3, 9, 0), now)).toBe("12 月 3 日删除");
});
