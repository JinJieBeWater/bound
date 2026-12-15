import { expect, test } from "nsh/test";
import { chapterLabel, chapterRange, chineseNumber, numbersShift, volumeLabel } from "./format.ts";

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
