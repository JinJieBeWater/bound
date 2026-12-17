<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="assets/brand/bound-app-icon-dark.png" />
    <source media="(prefers-color-scheme: light)" srcset="assets/brand/bound-app-icon-light.png" />
    <img alt="bound" src="assets/brand/bound-app-icon-dark.png" width="96" height="96" />
  </picture>
</p>

# Bound

本地优先的长篇小说写作工具（macOS），支持写作、版本历史、设定库与 MCP 协作。

## 安装

Bound 是 macOS 应用，只支持 Apple 芯片的 Mac（macOS 14 起）。在终端里运行：

```bash
curl -fsSL https://raw.githubusercontent.com/JinJieBeWater/bound/main/install.sh | sh
```

它从 [Releases](https://github.com/JinJieBeWater/bound/releases) 下载最新版，核对校验和，装进 `/Applications`；装好以后 Bound 自己检查和安装更新。卸载用 `sh install.sh --uninstall`，书和设置都会留下。

也可以在 Releases 页下载 `bound-macos-aarch64.tar.gz`，解开后把 `Bound.app` 拖进「应用程序」。这个版本没有经过 Apple 公证，用浏览器下载的副本第一次打开会被 macOS 拦下：到「系统设置 › 隐私与安全性」里点「仍要打开」。

从源码构建：装好 Bun canary（`bun upgrade --canary`）、Rust 和 NSH 0.10，运行 `bun install` 和 `bun run --cwd apps/desktop build`，再把 `apps/desktop/.nsh/out/Bound.app` 拖进「应用程序」。这样构建的是 ad hoc 签名，自更新后 macOS 会重新询问「文稿」权限；发布版用固定证书签名，由 `scripts/release.sh` 完成。

新书默认存在 `~/Documents/bound/`（「设置 › 通用」里可以换），书架和设置在 `~/Library/Application Support/bound/`。

## Features

- **TypeScript** - For type safety and improved developer experience
- **Vite+** - Unified Vite toolchain, workspace task runner, linting, and formatting

## Getting Started

First, install the dependencies:

```bash
bun install
```

Then, run the development server:

```bash
bun run dev
```

## Environment Configuration

Each app owns its environment schema in `.env.schema`. Varlock generates `src/env.ts` during installation; run `bun run env:generate` after changing a schema. Commit schemas, and keep secrets in ignored env files or your deployment platform.

Import the generated `ENV` accessor in application code. Shared database and auth packages receive configuration or initialized clients from the application. See [Varlock's monorepo guide](https://varlock.dev/guides/monorepos/).

Bun's automatic env loading is disabled in `bunfig.toml`; the framework integration or server bootstrap loads Varlock. Node deployments must include Varlock and its dependencies alongside the app schema.

Run standalone Node/Bun tools that use Varlock from the owning app directory so they load that app's schema and env files. `env:generate` only generates TypeScript files; it does not initialize environment values in a subsequent command.

## Git Hooks and Formatting

- Optional native Vite+ hooks: `bun run hooks:setup`
- Docs: [Vite+ commit hooks](https://viteplus.dev/guide/commit-hooks)
- Run checks: `bun run check`

## Project Structure

```
bound/
├── apps/
```

## Available Scripts

- `bun run dev`: Start all applications in development mode
- `bun run build`: Build all applications
- `bun run check-types`: Check TypeScript types across all apps
- `bun run check`: Run Vite+ format/lint checks and workspace TypeScript checks
- `bun run lint`: Run Vite+ lint checks
- `bun run format`: Run Vite+ formatting
- `bun run staged`: Run Vite+ checks against staged files
- `bun run hooks:setup`: Install Vite+ native Git hooks with `vp config`
