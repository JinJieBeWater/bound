import { expect, test } from "nsh/test";
import { createFind, cut, pick } from "./find.ts";

const hits = [
  { from: 2, to: 4 },
  { from: 10, to: 12 },
  { from: 20, to: 22 },
];

test("steps from the selection to the next or previous hit, wrapping round", () => {
  expect(pick(hits, { from: 10, to: 12 }, 1)).toEqual({ from: 20, to: 22 });
  expect(pick(hits, { from: 10, to: 12 }, -1)).toEqual({ from: 2, to: 4 });
  expect(pick(hits, { from: 20, to: 22 }, 1)).toEqual({ from: 2, to: 4 });
  expect(pick(hits, { from: 2, to: 4 }, -1)).toEqual({ from: 20, to: 22 });
  // A caret right at a hit's start goes to that hit, not past it.
  expect(pick(hits, { from: 10, to: 10 }, 1)).toEqual({ from: 10, to: 12 });
  expect(pick([], { from: 0, to: 0 }, 1)).toBeUndefined();
});

test("a longer word keeps the hit already selected while it still matches", () => {
  expect(pick(hits, { from: 10, to: 11 }, 0)).toEqual({ from: 10, to: 12 });
  expect(pick(hits, { from: 15, to: 15 }, 0)).toEqual({ from: 20, to: 22 });
  expect(pick(hits, { from: 21, to: 21 }, 0)).toEqual({ from: 2, to: 4 });
});

test("cuts a paragraph's marked segments where hits begin and end, across segments", () => {
  const segments = [
    { kind: "same", text: "陆衡的宅" },
    { kind: "added", text: "子在城东" },
  ];
  // The paragraph starts at 10; hits at 陆衡 (10–12) and 宅子 (13–15), the second the current one.
  expect(
    cut(
      segments,
      10,
      [
        { from: 10, to: 12 },
        { from: 13, to: 15 },
      ],
      { from: 13, to: 15 },
    ),
  ).toEqual([
    { kind: "same", text: "陆衡", hit: "hit" },
    { kind: "same", text: "的" },
    { kind: "same", text: "宅", hit: "current" },
    { kind: "added", text: "子", hit: "current" },
    { kind: "added", text: "在城东" },
  ]);
});

test("a page shown over another takes ⌘F while it shows, then gives it back", () => {
  const find = createFind();
  const steps: string[] = [];
  const chapter = find.attach({ selected: () => "", step: () => steps.push("chapter") });
  find.query.set("宅子");
  const history = find.attach({ selected: () => "", step: () => steps.push("history") });
  find.step(1);
  find.open();
  expect([history.opened(), chapter.opened()]).toEqual([1, 0]);
  history.detach();
  expect(chapter.opened()).toBe(0);
  find.step(1);
  expect(steps).toEqual(["history", "chapter"]);
});
