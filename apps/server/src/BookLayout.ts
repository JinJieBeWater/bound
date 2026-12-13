import * as YAML from "yaml";
import type { DocumentPart } from "@bunsho/contracts";

export const BOOK_JSON = "book.json";
export const MASTER_OUTLINE = "总纲.md";
export const CHAPTERS_DIR = "chapters";
export const VOLUMES_DIR = "volumes";
export const NOTES_DIR = "notes";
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

function layout(raw: string): Layout {
  const text = normalize(raw);
  let frontmatter: string | undefined;
  let afterFrontmatter = 0;
  if (text.startsWith("---\n")) {
    const close = text.indexOf("\n---", 3);
    if (close !== -1 && (text[close + 4] === "\n" || close + 4 === text.length)) {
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

export function parseChapter(raw: string): Chapter {
  const l = layout(raw);
  return { outline: outlineOf(l.frontmatter), title: l.title, body: l.text.slice(l.bodyStart) };
}

export function formatChapter(chapter: Chapter): string {
  return `${frontmatterFor(chapter.outline)}# ${chapter.title}\n\n${chapter.body}`;
}

export function readPart(raw: string, part: DocumentPart): string {
  if (part === "whole") return normalize(raw);
  const chapter = parseChapter(raw);
  return part === "body" ? chapter.body : chapter.outline;
}

/** Replaces one part of a file; the rest stays byte for byte (frontmatter keys an agent added included). */
export function replacePart(raw: string, part: DocumentPart, partText: string): string {
  if (part === "whole") return partText;
  const l = layout(raw);
  if (part === "body") return l.text.slice(0, l.bodyStart) + partText;
  const rest = l.text.slice(l.afterFrontmatter);
  if (l.frontmatter === undefined) return frontmatterFor(partText) + rest;
  const doc = YAML.parseDocument(l.frontmatter);
  if (doc.errors.length > 0 || !YAML.isMap(doc.contents)) return frontmatterFor(partText) + rest;
  doc.set("outline", partText);
  return `---\n${doc.toString({ blockQuote: "literal" })}---\n${rest}`;
}

/** Sets the chapter's `# title` line, adding one when the file has none; the rest stays as it is. */
export function retitle(raw: string, title: string): string {
  const l = layout(raw);
  const heading = `# ${title}\n`;
  if (l.title !== "" || l.text.startsWith("# ", l.afterFrontmatter)) {
    const lineEnd = l.text.indexOf("\n", l.afterFrontmatter);
    return l.text.slice(0, l.afterFrontmatter) + heading + (lineEnd === -1 ? "\n" : l.text.slice(lineEnd + 1));
  }
  return l.text.slice(0, l.afterFrontmatter) + heading + "\n" + l.text.slice(l.afterFrontmatter);
}

/** The file name (without `.md`) for a chapter or volume title; undefined for a blank title. */
export function fileNameFor(title: string): string | undefined {
  const name = title
    .trim()
    .replace(/[\u0000-\u001f\u007f]/g, "")
    .replaceAll("/", "／")
    .replaceAll(":", "：")
    .replace(/^\./, "．");
  return name === "" ? undefined : name;
}

export const chapterPath = (name: string) => `${CHAPTERS_DIR}/${name}.md`;
export const volumePath = (name: string) => `${VOLUMES_DIR}/${name}.md`;

export const gitignore = `${APP_DIR}/\n`;

export const agentsMd = (title: string) => `# 《${title}》：给 agent 的说明

这是一本网文连载的书稿：一个 Markdown 文件夹，历史在 git 里。作者用 bunsho 写作，你的修改要经过作者逐条合入，才会进入正文。

## 书的结构

- \`book.json\`：书名，卷和章的顺序（按名字引用文件）。
- \`${MASTER_OUTLINE}\`：总纲，题材、卖点、主线和结局。
- \`${VOLUMES_DIR}/<卷名>.md\`：一卷一个文件，内容是卷纲。
- \`${CHAPTERS_DIR}/<章名>.md\`：一章一个文件。frontmatter 的 \`outline\` 是章纲，正文第一行是 \`# 章名\`，下面是正文。章节编号由 \`book.json\` 的顺序决定，不写进文件。
- \`${NOTES_DIR}/\`：人物、势力、设定、灵感，自由格式的 Markdown。
- 一段正文就是一行，段与段之间空一行。

## 改稿：只在自己的 worktree 里

1. 给这次任务起一个名字 \`<agent>-<任务>\`，\`<agent>\` 是你的名字（如 \`claude\`、\`codex\`），任务用短横线连接的英文（如 \`claude-proofread-ch12\`）。
2. 在书的根目录运行：\`git worktree add .novel/worktrees/<agent>-<任务> -b draft/<agent>-<任务>\`。
3. 进入 \`.novel/worktrees/<agent>-<任务>/\`，用你自己的工具读写文件，在那里 \`git commit\`。书的主目录保持原样：作者正在那里写。
4. 做完后提交好，告诉作者草稿分支的名字。作者会在 bunsho 的草稿面板里逐条合入或拒绝，处理完后分支和 worktree 会被删除。

能被逐条合入的修改：改已有的 Markdown 文件（正文、章纲、卷纲、总纲、设定），以及在 \`${NOTES_DIR}/\` 下新建文件。新建、删除、改名章节和改 \`book.json\` 会显示为「暂不支持」，需要时在说明里向作者提出。

## 看历史

- 某一章的历史：\`git log --follow -- ${CHAPTERS_DIR}/<章名>.md\`。
- 按字对比：\`git diff --word-diff=color --word-diff-regex=. <旧版本> <新版本> -- <文件>\`。
`;
