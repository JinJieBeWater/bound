import { expect, test } from "nsh/test";
import { debounced, finishSaves, TextSync } from "./textSync.ts";

/** A server that holds one text and merges by appending what the base lacked (enough to see merges). */
function server(initial: string) {
  const state = {
    text: initial,
    saves: [] as Array<[string, string]>,
    gate: undefined as Promise<void> | undefined,
  };
  return {
    state,
    save: async (base: string, text: string) => {
      state.saves.push([base, text]);
      if (state.gate) await state.gate;
      state.text = base === state.text ? text : `${state.text}${text.slice(base.length)}`;
      return state.text;
    },
  };
}

test("saves after a pause, once, against the text it started from", async () => {
  const s = server("雨。");
  const shown: string[] = [];
  const sync = new TextSync("雨。", s.save, (t) => shown.push(t), 0);
  sync.edit("雨停");
  sync.edit("雨停了。");
  await sync.flush();
  expect(s.state.saves).toEqual([["雨。", "雨停了。"]]);
  expect(shown).toEqual([]);
});

test("edits made while a save runs go next, against what that save answered", async () => {
  const s = server("");
  let open: () => void = () => {};
  s.state.gate = new Promise((resolve) => (open = resolve));
  const sync = new TextSync("", s.save, () => {}, 1000);
  sync.edit("一");
  const first = sync.flush();
  sync.edit("一二");
  open();
  await first;
  await sync.flush();
  expect(s.state.saves).toEqual([
    ["", "一"],
    ["一", "一二"],
  ]);
  expect(s.state.text).toBe("一二");
});

test("a change from elsewhere shows only while nothing typed is unsaved; a merge shows its result", async () => {
  const s = server("雨。");
  const shown: string[] = [];
  const sync = new TextSync("雨。", s.save, (t) => shown.push(t), 1000);
  sync.remote("雨停了。");
  expect(sync.text).toBe("雨停了。");
  s.state.text = "雨停了。风起。";
  sync.edit("雨停了。夜里");
  sync.remote("雨停了。风起。");
  expect(sync.text).toBe("雨停了。夜里");
  await sync.flush();
  expect(shown).toEqual(["雨停了。", "雨停了。风起。夜里"]);
});

test("a save that fails is not retried until the writer types again, and counts the failures in a row", async () => {
  let fail = true;
  const saves: string[] = [];
  const states: number[] = [];
  const save = async (_base: string, text: string) => {
    saves.push(text);
    if (fail) throw new Error("NoBookOpen");
    return text;
  };
  const sync = new TextSync(
    "",
    save,
    () => {},
    1000,
    (failures) => states.push(failures),
  );
  sync.edit("夜");
  await sync.flush();
  expect(saves).toEqual(["夜"]);
  expect(states).toEqual([1]);
  // 重试 (a flush with nothing new typed) tries the same text again.
  await sync.flush();
  sync.edit("夜里");
  await sync.flush();
  expect(saves).toEqual(["夜", "夜", "夜里"]);
  expect(states).toEqual([1, 2, 3]);
  fail = false;
  await sync.flush();
  expect(saves).toEqual(["夜", "夜", "夜里", "夜里"]);
  expect(states).toEqual([1, 2, 3, 0]);
});

test("typing during a save that merged a change from elsewhere keeps that change", async () => {
  const s = server("雨。");
  let open: () => void = () => {};
  s.state.gate = new Promise((resolve) => (open = resolve));
  const sync = new TextSync("雨。", s.save, () => {}, 1000);
  s.state.text = "雨。风起。";
  sync.edit("雨。夜里");
  const first = sync.flush();
  sync.edit("雨。夜里很静");
  open();
  await first;
  await sync.flush();
  expect(s.state.text).toBe("雨。风起。夜里很静");
});

test("finishSaves runs every save still waiting on a pause", async () => {
  const s = server("");
  const sync = new TextSync("", s.save, () => {}, 60_000);
  sync.edit("夜");
  const later = debounced(60_000);
  const renames: string[] = [];
  later(async () => void renames.push("照夜"));
  await finishSaves();
  expect(s.state.text).toBe("夜");
  expect(renames).toEqual(["照夜"]);
});
