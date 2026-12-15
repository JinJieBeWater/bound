// A type role's classes: its size, leading, tracking and weight, read from the theme in use, so
// class-drawn text follows a theme switch and a tier the way a `font.size(...)` style does.

import type { TypeRole } from "./theme";
import { font } from "./theme";
import { weightClass } from "./look";

/**
 * A type role as a class string: `text-[14px] leading-[20px] tracking-[0px] font-[500]`.
 * `size` picks the role's size, leading and tracking; `weight` the role whose weight it takes — the
 * same role unless a host takes a size from one and a weight from another, as a table cell does
 * (`typeClass("label", "body")`).
 */
export function typeClass(size: TypeRole, weight: TypeRole = size): string {
  return [
    `text-[${font.size(size)}px]`,
    `leading-[${font.lineHeight(size)}px]`,
    `tracking-[${font.letterSpacing(size)}px]`,
    weightClass(font.weight(weight)),
  ]
    .filter(Boolean)
    .join(" ");
}
