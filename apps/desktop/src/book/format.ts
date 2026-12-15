import type { PlanChapter, PlanVolume } from "@bunsho/contracts";

const DIGITS = "零一二三四五六七八九";
const UNITS = ["", "十", "百", "千"];

/** 1 → 一, 10 → 十, 61 → 六十一, 105 → 一百零五, 2024 → 二千零二十四, 10000 → 一万. */
export function chineseNumber(n: number): string {
  if (n === 0) return "零";
  if (n >= 10000) {
    const high = Math.floor(n / 10000);
    const low = n % 10000;
    return `${chineseNumber(high)}万${low === 0 ? "" : low < 1000 ? `零${chineseNumber(low)}` : chineseNumber(low)}`;
  }
  const digits = String(n).split("").map(Number);
  let out = "";
  let zero = false;
  digits.forEach((d, i) => {
    const unit = UNITS[digits.length - 1 - i]!;
    if (d === 0) {
      zero = out !== "";
      return;
    }
    if (zero) out += "零";
    zero = false;
    out += (d === 1 && unit === "十" && out === "" ? "" : DIGITS[d]) + unit;
  });
  return out;
}

/** 第六十一章 夜宴; 番外 · 雪夜 for an extra; the number alone while it has no title. */
export function chapterLabel(chapter: Pick<PlanChapter, "number" | "title">): string {
  if (chapter.number === null) return chapter.title === "" ? "番外" : `番外 · ${chapter.title}`;
  const number = `第${chineseNumber(chapter.number)}章`;
  return chapter.title === "" ? number : `${number} ${chapter.title}`;
}

/** 第二卷 · 京华; a volume of only extras shows its title alone. */
export function volumeLabel(volume: Pick<PlanVolume, "number" | "title">): string {
  if (volume.number === null) return volume.title || "番外";
  const number = `第${chineseNumber(volume.number)}卷`;
  return volume.title === "" ? number : `${number} · ${volume.title}`;
}

/** The chapter numbers a volume holds, as 49–64; 未开始 while it has none. */
export function chapterRange(volume: Pick<PlanVolume, "chapters">): string {
  const numbers = volume.chapters.flatMap((c) => (c.number === null ? [] : [c.number]));
  if (numbers.length === 0) return volume.chapters.length === 0 ? "未开始" : "";
  const first = numbers[0]!;
  const last = numbers.at(-1)!;
  return first === last ? String(first) : `${first}–${last}`;
}

/** 1206 → 1,206. */
export const groupDigits = (n: number) => String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ",");

/** How deleting a chapter moves the numbers after it: 第六十一、六十二章会变成第六十、六十一章; a long run as 第六十一至七十四章. */
export function numbersShift(after: ReadonlyArray<number>): string {
  const cn = (n: number) => chineseNumber(n);
  if (after.length === 0) return "";
  const first = after[0]!;
  const last = after.at(-1)!;
  if (after.length > 3) return `第${cn(first)}至${cn(last)}章会变成第${cn(first - 1)}至${cn(last - 1)}章`;
  return `第${after.map(cn).join("、")}章会变成第${after.map((n) => cn(n - 1)).join("、")}章`;
}
