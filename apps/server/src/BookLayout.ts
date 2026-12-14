import { randomInt } from "node:crypto";
import * as YAML from "yaml";
import type { DocumentPart } from "@bunsho/contracts";

export const BOOK_JSON = "book.json";
export const SYNOPSIS = "synopsis.md";
export const CHAPTERS_DIR = "chapters";
export const VOLUMES_DIR = "volumes";
/** Lore (设定): one file per entry, named after it; sub-folders are the writer's own categories. */
export const LORE_DIR = "lore";
/** Commit trailer naming the chapter a structure commit deleted. */
export const DELETED_CHAPTER = "Deleted-Chapter";
/** Trailer with the net change in chapter body words a commit made (`+1834`), for writing statistics. */
export const WORDS = "Words";
/** App state that is not the book; git-ignored. */
export const APP_DIR = ".novel";

export interface Chapter {
  readonly outline: string;
  readonly title: string;
  readonly body: string;
}

/** Manuscript files are read with LF line breaks and no byte order mark, whatever wrote them. */
export const normalize = (text: string): string => text.replace(/^﻿/, "").replace(/\r\n?/g, "\n");

interface Layout {
  readonly text: string;
  /** The YAML between the `---` lines, or undefined without frontmatter. */
  readonly frontmatter: string | undefined;
  /** Where the text after the frontmatter starts. */
  readonly afterFrontmatter: number;
  readonly title: string;
  readonly bodyStart: number;
}

/** YAML that parses to something other than key-value pairs (a sentence, a list); broken YAML still counts as frontmatter. */
function notKeyValues(yaml: string): boolean {
  try {
    const value: unknown = YAML.parse(yaml);
    return value != null && (typeof value !== "object" || Array.isArray(value));
  } catch {
    return false;
  }
}

function layout(raw: string): Layout {
  const text = normalize(raw);
  let frontmatter: string | undefined;
  let afterFrontmatter = 0;
  // As Slidev reads it: `---` followed by a blank line is a scene break, not frontmatter, and so is a block that is not key-value pairs.
  if (text.startsWith("---\n") && text[4] !== "\n") {
    const close = text.indexOf("\n---", 3);
    if (close !== -1 && (text[close + 4] === "\n" || close + 4 === text.length) && !notKeyValues(text.slice(4, close + 1))) {
      frontmatter = text.slice(4, close + 1);
      afterFrontmatter = Math.min(close + 5, text.length);
    }
  }
  let title = "";
  let bodyStart = afterFrontmatter;
  if (text.startsWith("# ", afterFrontmatter)) {
    const lineEnd = text.indexOf("\n", afterFrontmatter);
    const end = lineEnd === -1 ? text.length : lineEnd;
    title = text.slice(afterFrontmatter + 2, end).trim();
    bodyStart = lineEnd === -1 ? text.length : lineEnd + 1;
    if (text[bodyStart] === "\n") bodyStart++;
  }
  return { text, frontmatter, afterFrontmatter, title, bodyStart };
}

function outlineOf(frontmatter: string | undefined): string {
  if (frontmatter === undefined) return "";
  try {
    const value: unknown = YAML.parse(frontmatter);
    if (value && typeof value === "object" && "outline" in value) {
      const outline = (value as { outline: unknown }).outline;
      return outline == null ? "" : String(outline);
    }
  } catch {
    // An agent's broken frontmatter reads as no outline; the body still opens.
  }
  return "";
}

const frontmatterFor = (outline: string) => `---\n${YAML.stringify({ outline }, { blockQuote: "literal" })}---\n`;

/** A lore file's other names: frontmatter `aliases`, a list or one string. Broken frontmatter reads as none. */
export function aliasesOf(raw: string): Array<string> {
  const { frontmatter } = layout(raw);
  if (frontmatter === undefined) return [];
  try {
    const value: unknown = YAML.parse(frontmatter);
    const aliases = value && typeof value === "object" && "aliases" in value ? (value as { aliases: unknown }).aliases : undefined;
    const list = Array.isArray(aliases) ? aliases : aliases == null ? [] : [aliases];
    return list.map((a) => String(a).trim()).filter((a) => a !== "");
  } catch {
    return [];
  }
}

export function parseChapter(raw: string): Chapter {
  const l = layout(raw);
  return { outline: outlineOf(l.frontmatter), title: l.title, body: l.text.slice(l.bodyStart) };
}

export function readPart(raw: string, part: DocumentPart): string {
  if (part === "whole") return normalize(raw);
  const chapter = parseChapter(raw);
  return part === "body" ? chapter.body : part === "title" ? chapter.title : chapter.outline;
}

/** Replaces one part of a file; the rest stays byte for byte (frontmatter keys an agent added included). */
export function replacePart(raw: string, part: DocumentPart, partText: string): string {
  if (part === "whole") return partText;
  const l = layout(raw);
  if (part === "title") return retitle(raw, partText);
  if (part === "body") return l.text.slice(0, l.bodyStart) + partText;
  const rest = l.text.slice(l.afterFrontmatter);
  if (l.frontmatter === undefined) return frontmatterFor(partText) + rest;
  const doc = YAML.parseDocument(l.frontmatter);
  if (doc.errors.length > 0 || !YAML.isMap(doc.contents)) return frontmatterFor(partText) + rest;
  doc.set("outline", partText);
  return `---\n${doc.toString({ blockQuote: "literal" })}---\n${rest}`;
}

/** Sets the `# title` line (one line; a blank title removes it), adding one when the file has none; the rest stays as it is. */
function retitle(raw: string, title: string): string {
  const l = layout(raw);
  const line = title.replace(/\s*\n\s*/g, " ").trim();
  const heading = line === "" ? "" : `# ${line}\n`;
  const before = l.text.slice(0, l.afterFrontmatter);
  if (l.text.startsWith("# ", l.afterFrontmatter)) {
    // The heading's line and the blank line after it.
    const rest = l.text.slice(l.bodyStart);
    return before + (heading === "" ? rest : `${heading}\n${rest}`);
  }
  return heading === "" ? l.text : `${before}${heading}\n${l.text.slice(l.afterFrontmatter)}`;
}

const ID_ALPHABET = "0123456789abcdefghijklmnopqrstuvwxyz";
const ID_LENGTH = 6;

/** A new chapter or volume id: 6 lowercase letters and digits, none that `taken` reports. */
export function newId(taken: (id: string) => boolean): string {
  for (;;) {
    let id = "";
    for (let i = 0; i < ID_LENGTH; i++) id += ID_ALPHABET[randomInt(ID_ALPHABET.length)];
    if (!taken(id)) return id;
  }
}

type Order = { readonly volumes: ReadonlyArray<{ readonly id: string; readonly extra?: boolean; readonly chapters: ReadonlyArray<string> }> };

/**
 * How a commit message names a file, for people reading the history: `第 12 章 夜雨入城`, `第 2 卷 起风`, `番外 …`,
 * `总纲`, or the path. `raw` is the file's text (null when it is deleted); `order` is book.json as it stands then.
 */
export function label(order: Order | undefined, path: string, raw: string | null): string {
  const title = raw === null ? "" : readPart(raw, "title");
  const named = (head: string) => (title === "" ? head : `${head} ${title}`);
  const id = path.slice(path.indexOf("/") + 1, -".md".length);
  if (path.startsWith(`${CHAPTERS_DIR}/`)) {
    let number = 0;
    for (const volume of order?.volumes ?? []) {
      for (const chapter of volume.chapters) {
        if (!volume.extra) number++;
        if (chapter === id) return named(volume.extra ? "番外" : `第 ${number} 章`);
      }
    }
    return title || id;
  }
  if (path.startsWith(`${VOLUMES_DIR}/`)) {
    let number = 0;
    for (const volume of order?.volumes ?? []) {
      if (!volume.extra) number++;
      if (volume.id === id) return named(volume.extra ? "番外卷" : `第 ${number} 卷`);
    }
    return title || id;
  }
  if (path === SYNOPSIS) return "总纲";
  return path.endsWith(".md") ? path.slice(0, -".md".length) : path;
}

export const chapterPath = (id: string) => `${CHAPTERS_DIR}/${id}.md`;
export const volumePath = (id: string) => `${VOLUMES_DIR}/${id}.md`;

export const gitignore = `${APP_DIR}/\n`;

export const agentsMd = (title: string) => `# 《${title}》：给 agent 的说明

这是一本网文连载的书稿：一个 Markdown 文件夹，历史在 git 里。作者用 bunsho 写作，你的修改要经过作者逐条合入，才会进入正文。

## 书的结构

- \`${BOOK_JSON}\`：书名，卷和章的顺序，按 id 引用文件。标了 \`"extra": true\` 的卷是番外，里面的章不占章号。章号和卷号就是它们在顺序里的位置，不写进文件。
- \`${SYNOPSIS}\`：总纲，题材、卖点、主线和结局。
- \`${VOLUMES_DIR}/<id>.md\`：一卷一个文件，第一行 \`# 卷名\`，下面是卷纲。
- \`${CHAPTERS_DIR}/<id>.md\`：一章一个文件。frontmatter 的 \`outline\` 是章纲；接着是 \`# 章名\`（还没起名的章没有这一行）；下面是正文。文件名是 id，永远不变；要找某一章，先在 \`${BOOK_JSON}\` 里按顺序数出它的 id。
- \`${LORE_DIR}/\`：设定，一条设定一个文件，文件名就是设定的名字；子文件夹是作者自己分的类。文件开头可以写 frontmatter \`aliases\`（外号）。
- 一段正文就是一行，段与段之间空一行。
- 在设定里提到某一章时，写成指向章文件的链接，例如 \`[第 12 章](../${CHAPTERS_DIR}/k3f9qz.md)\`：章号会变，id 不会。

## 改稿：只在自己的 worktree 里

1. 给这次任务起一个名字 \`<agent>-<任务>\`，\`<agent>\` 是你的名字（如 \`claude\`、\`codex\`），任务用短横线连接的英文（如 \`claude-proofread-ch12\`）。
2. 在书的根目录运行：\`git worktree add .novel/worktrees/<agent>-<任务> -b draft/<agent>-<任务>\`。
3. 进入 \`.novel/worktrees/<agent>-<任务>/\`，用你自己的工具读写文件，在那里 \`git commit\`。书的主目录保持原样：作者正在那里写。
4. 做完后提交好，告诉作者草稿分支的名字。作者会在 bunsho 的草稿面板里逐条合入或拒绝，处理完后分支和 worktree 会被删除。

能被逐条合入的修改：改已有的 Markdown 文件（正文、章名、章纲、卷名、卷纲、总纲、设定），以及在 \`${LORE_DIR}/\` 下新建文件（可以新建分类文件夹）。新建章、删除章、改 \`${BOOK_JSON}\` 会显示为「暂不支持」，需要时在说明里向作者提出。

## 看历史

- 某一章的历史：\`git log -- ${CHAPTERS_DIR}/<id>.md\`。提交说明的第一行写着当时的章号和章名；删章的提交末尾有一行 \`Deleted-Chapter: <id>\`。
- 按字对比：\`git diff --word-diff=color --word-diff-regex=. <旧版本> <新版本> -- <文件>\`。
`;
