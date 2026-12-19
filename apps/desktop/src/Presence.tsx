import { cleanup, createMotion, effect, signal, untracked, View, type JSX, type Motion } from "nsh";
import { motion as themeMotion, type Timing } from "@/lib/ui/theme";

// The motion inventory's entrances and exits (document/desktop-ui, 「动效清单」), each from the theme's five steps.
// Reduced motion finishes them at once: `createMotion` plays nothing then.

/** How a view comes in: from transparent, `y` points below where it rests (negative: above) and at `scale`, after
 * `delay` (a stagger's step). */
export interface Entrance {
  timing?: Timing;
  y?: number;
  scale?: number;
  delay?: number;
}

/** A motion that brings its view in as it mounts (淡入, and a page's 交叉淡入): bind its `style`. */
export function entrance(e: Entrance = {}): Motion {
  const t = e.timing ?? themeMotion.fast;
  return createMotion({
    enter: {
      keyframes: { opacity: [0, 1], ...(e.y ? { translateY: [e.y, 0] } : {}), ...(e.scale ? { scale: [e.scale, 1] } : {}) },
      duration: t.duration,
      easing: t.timingFunction,
      delay: e.delay,
    },
  });
}

/** A view that comes in as it mounts: what a page, a chapter or a tab's content does when it takes the place. */
export function Appear(props: Entrance & { class?: string; testID?: string; tooltip?: JSX.Element; children?: JSX.Element }) {
  const motion = entrance(props);
  return (
    <View testID={props.testID} class={props.class} tooltip={props.tooltip} style={motion.style}>
      {props.children}
    </View>
  );
}

/**
 * Shows `when`'s value with an entrance, and keeps the last one while it fades out over `exit` (instant unless
 * said, as leaving is faster than entering). The child binds the motion it is handed: its `style`, or its `opacity`
 * and `transform` on two views.
 */
export function Presence<T>(props: {
  when: T | undefined | null | false;
  enter?: Entrance;
  exit?: Timing;
  children: (value: () => T, motion: Motion) => JSX.Element;
}) {
  const shown = signal<T | undefined>(undefined);
  let live: Motion | undefined;
  let leaving = 0;
  effect(() => {
    const value = props.when;
    if (value !== undefined && value !== null && value !== false) {
      const back = leaving > 0;
      leaving = 0;
      shown.set(value as T);
      if (back) void live?.play(motionSpec([0, 1], props.enter?.timing ?? themeMotion.fast));
      return;
    }
    if (untracked(shown) === undefined) return;
    if (live === undefined) return shown.set(undefined);
    const ticket = ++leaving;
    void live.play(motionSpec([1, 0], props.exit ?? themeMotion.instant)).then(() => {
      if (leaving === ticket) {
        leaving = 0;
        shown.set(undefined);
      }
    });
  });
  return (
    <If when={shown()}>
      {(value) => {
        const motion = entrance(props.enter);
        live = motion;
        cleanup(() => {
          if (live === motion) live = undefined;
        });
        return props.children(value as () => T, motion);
      }}
    </If>
  );
}

const motionSpec = (opacity: [number, number], t: Timing) => ({ keyframes: { opacity }, duration: t.duration, easing: t.timingFunction });
