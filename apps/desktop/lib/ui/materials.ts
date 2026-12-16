/**
 * Shared glass hairline and glass level table used by themes that draw glass.
 *
 * Derived from NSH examples/nsh-gallery-ui (Apache-2.0, © Longbridge); modified. See NOTICE.
 */

/** The hairline glass edge, per appearance: light hairline on light, faint white on dark. */
export const GLASS_EDGE = {
  light: "#FFFFFF99",
  dark: "#FFFFFF2E",
} as const;

/** CSS blur radius and tint alpha per glass depth. */
export const GLASS_LEVEL = {
  thin: { blur: 12, alpha: 0.62 },
  regular: { blur: 20, alpha: 0.75 },
  thick: { blur: 30, alpha: 0.85 },
  clear: { blur: 8, alpha: 0.68 },
} as const;
