import type { PlanChapter, PlanVolume } from "@bound/contracts";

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

/** Eyebrow over a chapter's heading: 第一章, 番外, or 第二卷 · 第六十一章 when the book has multiple volumes. */
export function chapterEyebrow(
  volume: Pick<PlanVolume, "number" | "title"> | undefined,
  chapter: Pick<PlanChapter, "number">,
  multiVolume: boolean,
): string {
  const num = chapter.number === null ? "番外" : `第${chineseNumber(chapter.number)}章`;
  if (!multiVolume || volume === undefined) return num;
  if (volume.number === null && chapter.number === null) return volume.title || "番外";
  return `${volume.number === null ? volume.title || "番外" : `第${chineseNumber(volume.number)}卷`} · ${num}`;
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

const pad = (n: number) => String(n).padStart(2, "0");

/** A version's day as the history groups it: 今天, 昨天, 12 月 10 日 (with the year when it is not this one). */
export function dayLabel(at: Date, now: Date): string {
  const day = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const diff = Math.round((day(now) - day(at)) / 86_400_000);
  if (diff === 0) return "今天";
  if (diff === 1) return "昨天";
  const date = `${at.getMonth() + 1} 月 ${at.getDate()} 日`;
  return at.getFullYear() === now.getFullYear() ? date : `${at.getFullYear()} 年 ${date}`;
}

/** 17:32. */
export const timeLabel = (at: Date) => `${pad(at.getHours())}:${pad(at.getMinutes())}`;

/** +1,042 字, −37 字. */
export const deltaLabel = (delta: number) =>
  `${delta < 0 ? "−" : "+"}${groupDigits(Math.abs(delta))} 字`;

/** When something was deleted: 刚刚, 5 分钟前, 今天 17:32, 昨天 23:10, 12 月 3 日 — followed by 删除. */
export function deletedLabel(at: Date, now: Date): string {
  const minutes = Math.floor((now.getTime() - at.getTime()) / 60_000);
  if (minutes < 1) return "刚刚删除";
  if (minutes < 60) return `${minutes} 分钟前删除`;
  const day = dayLabel(at, now);
  return day === "今天" || day === "昨天" ? `${day} ${timeLabel(at)} 删除` : `${day}删除`;
}

/** A name as a toast quotes it: past 16 characters it is cut, with an ellipsis. */
export const clip = (name: string) =>
  [...name].length > 16 ? `${[...name].slice(0, 16).join("")}…` : name;
