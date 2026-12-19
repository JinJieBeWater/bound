import { describe, expect, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import { Preferences } from "./Preferences.ts";
import { AppTestLayer as TestLayer } from "./testing.ts";

describe("Preferences", () => {
  it.effect(
    "start at their defaults, keep what is set, and read a value this version does not know as its default",
    () =>
      Effect.gen(function* () {
        const preferences = yield* Preferences;
        const initial = yield* preferences.get();
        expect(initial).toMatchObject({
          autoUpdate: true,
          launch: "lastBook",
          appearance: "system",
          proseFont: "songti",
          proseSize: 18,
        });

        const changed = yield* preferences.set({
          appearance: "dark",
          proseSize: 22,
          translucentSidebar: false,
        });
        expect(changed).toEqual({
          ...initial,
          appearance: "dark",
          proseSize: 22,
          translucentSidebar: false,
        });
        expect(yield* preferences.get()).toEqual(changed);

        // A size a later version dropped, say: that one preference reads as its default, the rest stay.
        yield* preferences.set({ proseSize: 17 as never });
        expect(yield* preferences.get()).toEqual({ ...changed, proseSize: 18 });
      }).pipe(Effect.provide(TestLayer)),
  );
});
