---
name: test-bound-app
description: "Use to look at bound's desktop app on this Mac: screenshots of a flow, the one real-client pass after a user-visible change, or driving a screen by hand with real book data."
---

# Look at bound's desktop app

Both ways open real windows on the writer's screen and take focus while they run. Results go in `/tmp`.

## Screenshots of a flow (first choice)

`App.test.tsx` walks the real app and saves screenshots into its data folder. Run the test that reaches your screen:

```sh
export PATH="$HOME/.cargo/bin:$PATH"
D=$(mktemp -d /tmp/bound-ui.XXXX)
BOUND_SERVER_ENTRY="$PWD/apps/server/src/main.ts" BOUND_DATA_DIR=$D BOUND_BOOKS_DIR=$D \
  nsh test apps/desktop --target macos --filter "<part of the test's name>"
ls $D/*.png
```

Read the PNGs. A screen the test walks past without a shot gets a temporary `await app.window("book").screenshot(`${dataDir}/<name>.png`)` at that step; keep it only if the next person will want it too.

## Driving it by hand

For what the tests don't do: a long real book, an interaction, a look in dark mode.

1. **Copy a real book into the sandbox.** The writer's books are listed in `sqlite3 -readonly "$HOME/Library/Application Support/bound/bound.sqlite" 'select path from books'`. Copy one with `cp` into `.dev-data/` when there is no `-wal` beside it; never open, symlink or write the original.
2. **Put the copy on the sandbox shelf.** `.dev-data/bound.sqlite` exists after the sandbox's first run; then:
   ```sh
   sqlite3 .dev-data/bound.sqlite "insert or replace into books values ('$PWD/.dev-data/<file>.bound', '<title>', strftime('%Y-%m-%dT%H:%M:%SZ','now'))"
   ```
3. **Start** `bun run dev:sandbox` as a background shell of your harness. Its window is `Bound Sandbox`.
4. **Drive** it with the `cua-driver` skill: find the window with `list_windows`, read and screenshot it with `get_window_state` (`screenshot_out_file` under `/tmp`), act through `click`, `run_steps` or `invoke_menu`.
5. **Stop** it with the harness's stop for that background shell, which ends the whole process tree.
