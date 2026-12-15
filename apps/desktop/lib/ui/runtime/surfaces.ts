/**
 * Elevation, the semantic surface layers, the edge shadows they draw, and resolved faces.
 *
 * Derived from NSH examples/nsh-gallery-ui (Apache-2.0, © Longbridge); modified. See NOTICE.
 */
import type { BackdropMaterial, MacOsBackdrop, ViewStyle } from "nsh";
import { platform } from "nsh";

import { parseCssColorToRgba } from "../effects";
import { GLASS_LEVEL } from "../materials";
import type {
  AnyColorKey,
  ControlsSpec,
  ElevationScale,
  FaceExpr,
  GlassLevel,
  GlassSpec,
  ModeOrFlat,
  ShadowExpr,
  ShadowPart,
  SheenSpec,
  SurfaceLayer,
  SurfaceRole,
  SurfaceSpec,
} from "../schema";
import { colors, resolveColor, resolveTokenAliases } from "./colors";
import { snapStroke, stroke } from "./metrics";
import { activeSpec, cache, isDark, readMode, terminal } from "./state";

/** Default edge width in points for the track/thumb edge shadow helpers: one point, on whole device pixels. */
export const EDGE_WIDTH = 1;

export type ElevationLevel = "sm" | "md" | "lg" | "xl";

/** Where a glass surface is drawn: in a view, a popup, or an inline slot. */
export type GlassHost = "view" | "popup" | "slot";

/** How a glass surface draws on a platform/host: native material, CSS blur, or its opaque fill. */
export type GlassMode = "native" | "css" | "opaque";

/**
 * The one table deciding how glass draws. Every platform × host × nested × window-level cell is a
 * branch here, so changing one cell is one line. `windowLevel` is true for a surface on the
 * window frame itself (`chrome`), with no app content beneath it.
 */
export function glassMode(
  platformOs: string,
  host: GlassHost = "view",
  nested = false,
  windowLevel = false,
): GlassMode {
  if (nested) return "opaque";
  switch (platformOs) {
    case "ios":
      return host === "popup" ? "css" : "native";
    case "macos":
      return host === "slot" ? "opaque" : host === "popup" ? "css" : "native";
    case "windows":
      // Windows draws no native material here. A window-level surface has no app content beneath
      // it: a CSS blur would only smear the window background through its low-alpha fill, so it
      // draws its opaque fill. Content surfaces blur in a view; popups and slots are opaque too.
      return host === "view" && !windowLevel ? "css" : "opaque";
    case "web":
      return "css";
    default:
      return "opaque";
  }
}

const CSS_SATURATE = 1.5;

/** Active appearance shadow scale. */
function elevationScale(): ElevationScale {
  const m = cache();
  if (m.scale === undefined) {
    const scale = activeSpec().elevation;
    m.scale = isDark() ? scale.dark : scale.light;
  }
  return m.scale;
}

/** Single shadow step (`sm | md | lg | xl`), or `"none"`. */
export function elevation(level: ElevationLevel): string {
  const m = cache();
  const cached = m.elevations.get(level);
  if (cached !== undefined) return cached;
  const value = elevationScale()[level] ?? "none";
  m.elevations.set(level, value);
  return value;
}

export function resolveShadow(shadow: ShadowExpr | undefined): string | undefined {
  if (shadow === undefined) return undefined;
  if (shadow === null) return "none";
  if (typeof shadow === "string") {
    if (shadow in elevationScale()) {
      return elevationScale()[shadow as ShadowPart] ?? "none";
    }
    return resolveTokenAliases(shadow);
  }
  const scale = elevationScale();
  const parts = shadow
    .map((part) => scale[part])
    .filter((s): s is string => typeof s === "string" && s.length > 0);
  return parts.length > 0 ? parts.join(", ") : "none";
}

export interface PlatformMaterialProps {
  ios?: { backdropMaterial: BackdropMaterial };
  macos?: { backdrop: MacOsBackdrop };
  android?: { elevation?: number };
}

export interface ResolvedSurface {
  readonly style: ViewStyle;
  readonly ink: string;
  readonly platformProps: PlatformMaterialProps;
  /**
   * The semantic role the surface was resolved for (`surface(role)`, `surfaceBody(role)`); absent for
   * a layer resolved from a spec alone (`control("tabs").indicator`).
   */
  readonly role?: SurfaceRole;
  /** The glass this layer declares, resolved for the active appearance; `null` for opaque layers. */
  readonly glass: GlassSpec | null;
  /** How the glass draws in this host, or `"opaque"` when there is no glass. */
  readonly glassMode: GlassMode;
}

/** Whether the running version is iOS/macOS 26 or later; an absent/zero version counts as current. */
function atLeast26(version: string): boolean {
  const major = Number.parseInt(version, 10);
  return !Number.isFinite(major) || major <= 0 || major >= 26;
}

function iosMaterial(level: GlassLevel): BackdropMaterial {
  switch (level) {
    case "thin":
      return "thin";
    case "thick":
      return "thick";
    case "clear":
    case "regular":
      return "regular";
  }
}

function macosMaterial(role: SurfaceRole | undefined): MacOsBackdrop {
  const material =
    role === "chrome"
      ? "sidebar"
      : role === "overlay"
        ? "popover"
        : role === "modal"
          ? "sheet"
          : role === "hint"
            ? "toolTip"
            : role === "glass"
              ? "hudWindow"
              : "popover";
  return { material, blending: "withinWindow" };
}

const px = (n: number): string => (n === 0 ? "0" : `${n}px`);

/** A sheen entry as an inset `boxShadow` part: `inset 0 1px 0 <color>`. */
function sheenShadow(sheen: SheenSpec): string | null {
  const color = resolveColor(sheen.color);
  if (!color) return null;
  const spread = sheen.spread ? ` ${px(sheen.spread)}` : "";
  return `inset ${px(sheen.x ?? 0)} ${px(sheen.y)} ${px(sheen.blur)}${spread} ${color}`;
}

export function compileSurfaceLayer(
  layer: SurfaceLayer,
  options: CompileOptions = {},
): ResolvedSurface {
  const m = cache();
  const key = `${options.host ?? "view"}|${options.nested ? "1" : "0"}`;
  let variants = m.layers.get(layer);
  if (variants === undefined) {
    variants = new Map();
    m.layers.set(layer, variants);
  }
  const cached = variants.get(key);
  if (cached !== undefined) return cached;
  const out = compileSurfaceLayer0(layer, options);
  variants.set(key, out);
  return out;
}

/** The sides whose stroke differs from `border`, as the border colors that draw them. */
export type EdgeSides = {
  readonly borderTopColor?: string;
  readonly borderBottomColor?: string;
};

/**
 * The sides a layer states apart from `border`, as border colors. A side equal to `border` (or
 * transparent, which draws nothing) is left out.
 */
export function edgeSides(layer: SurfaceLayer): EdgeSides {
  const border = resolveColor(layer.border);
  const out: { borderTopColor?: string; borderBottomColor?: string } = {};
  const side = (expr: SurfaceLayer["borderTop"], key: "borderTopColor" | "borderBottomColor") => {
    const color = resolveColor(expr);
    if (color === null || color === "transparent" || color === border) return;
    out[key] = color;
  };
  side(layer.borderTop, "borderTopColor");
  side(layer.borderBottom, "borderBottomColor");
  return out;
}

interface CompileOptions {
  /** Draw the bevel: a top or bottom side in a color other than the border. Default `true`. */
  readonly sides?: boolean;
  /** Draw the elevation (shadow). Default `true`. */
  readonly elevation?: boolean;
  /** The role's own ink, read where the layer states none. Default `foreground`. */
  readonly ink?: AnyColorKey;
  /** The semantic role being compiled, when compiled for one. */
  readonly role?: SurfaceRole;
  /** Host the glass draws in. Default `view`. */
  readonly host?: GlassHost;
  /** Whether this layer sits inside another glass surface. Default `false`. */
  readonly nested?: boolean;
}

/**
 * The ink each role's content wears where the layer states no `foreground`: a card's text is the
 * card's ink, a floating face's text the popover's.
 */
const ROLE_INK: Partial<Record<SurfaceRole, AnyColorKey>> = {
  card: "card-foreground",
  overlay: "popover-foreground",
};

function compileSurfaceLayer0(layer: SurfaceLayer, options: CompileOptions = {}): ResolvedSurface {
  const { sides = true, elevation = true, role, host = "view", nested = false } = options;
  const style: ViewStyle = {};
  const glass = layer.glass ?? null;
  const mode: GlassMode =
    glass === null || terminal ? "opaque" : glassMode(platform.os, host, nested, role === "chrome");

  if (glass !== null && mode !== "opaque") {
    const level = GLASS_LEVEL[glass.level];
    const tintColor = resolveColor(glass.tint ?? layer.background);
    if (tintColor !== null) {
      const [r, g, b, own] = parseCssColorToRgba(tintColor, 1);
      const alpha = Math.min(1, own * level.alpha);
      style.backgroundColor = `rgba(${Math.round(r * 255)}, ${Math.round(g * 255)}, ${Math.round(b * 255)}, ${alpha})`;
    }
  } else {
    const bg = resolveColor(layer.background);
    if (bg !== null) style.backgroundColor = bg;
  }
  if (layer.gradient) style.backgroundImage = resolveTokenAliases(layer.gradient);
  const boxShadow = elevation ? resolveShadow(layer.shadow) : undefined;
  if (boxShadow !== undefined) style.boxShadow = boxShadow;
  const border = resolveColor(layer.border);
  if (border !== null) style.borderColor = border;
  if (sides) Object.assign(style, edgeSides(layer));

  const platformProps: PlatformMaterialProps = {};
  if (elevation && typeof layer.elevation === "number") {
    platformProps.android = { elevation: layer.elevation };
  }
  if (glass !== null && mode === "css") {
    const level = GLASS_LEVEL[glass.level];
    style.backdropFilter = `blur(${level.blur}px) saturate(${Math.round(CSS_SATURATE * 100)}%)`;
  } else if (glass !== null && mode === "native") {
    const os = platform.os;
    if (os === "ios") {
      if (role === "glass" && atLeast26(platform.version)) {
        style.glassEffect = glass.level === "clear" ? "clear" : "regular";
      } else {
        platformProps.ios = { backdropMaterial: iosMaterial(glass.level) };
      }
    } else if (os === "macos") {
      if (role === "glass" && atLeast26(platform.version)) {
        style.glassEffect = glass.level === "clear" ? "clear" : "regular";
      } else {
        platformProps.macos = { backdrop: macosMaterial(role) };
      }
    }
  }

  // Inner light.
  const sheens = layer.sheen ?? [];
  const lights = sheens.flatMap((s) => {
    const color = resolveColor(s.color);
    return color ? [{ s, color }] : [];
  });
  if (lights.length > 0) {
    const highlight = lights.map(({ s }) => sheenShadow(s)).join(", ");
    const existing = style.boxShadow;
    if (typeof existing === "string" && existing !== "none") {
      style.boxShadow = `${highlight}, ${resolveTokenAliases(existing)}`;
    } else if (Array.isArray(existing)) {
      style.boxShadow = [
        ...lights.map(({ s, color }) => ({ x: s.x ?? 0, y: s.y, color, inset: true as const })),
        ...existing,
      ];
    } else {
      style.boxShadow = highlight;
    }
  }

  const ink = resolveColor(layer.foreground) ?? resolveColor(options.ink) ?? colors.foreground;
  return {
    style,
    ink,
    platformProps,
    glass,
    glassMode: mode,
  };
}

export function mergeSurfaceSpec(spec: SurfaceSpec): SurfaceLayer {
  const m = cache();
  const cached = m.merged.get(spec);
  if (cached !== undefined) return cached;
  const mode = isDark() ? "dark" : "light";
  const merged = { ...spec, ...spec[mode] };
  m.merged.set(spec, merged);
  return merged;
}

/** Options of `surface(role, options)`. */
export interface SurfaceOptions {
  /** Where the surface is drawn. Default `view`. */
  readonly host?: GlassHost;
  /** Whether the surface sits inside another glass surface. Default `false`. */
  readonly nested?: boolean;
}

function surfaceKey(role: SurfaceRole, options?: SurfaceOptions): string {
  return `${role}|${options?.host ?? "view"}|${options?.nested ? "1" : "0"}`;
}

/** Resolve one named semantic surface (`card`, `raised`, `inset`, `overlay`, `modal`, `hint`, `glass`, `primary`, ...). */
export function surface(role: SurfaceRole, options?: SurfaceOptions): ResolvedSurface {
  const m = cache();
  const key = surfaceKey(role, options);
  const cached = m.surfaces.get(key);
  if (cached !== undefined) return cached;
  const out: ResolvedSurface = {
    ...compileSurfaceLayer0(mergeSurfaceSpec(activeSpec().surfaces[role]), {
      ink: ROLE_INK[role],
      role,
      host: options?.host ?? "view",
      nested: options?.nested ?? false,
    }),
    role,
  };
  m.surfaces.set(key, out);
  return out;
}

/**
 * A surface's body: its fill, edge, corner and glass without the elevation that lifts it (its
 * shadow; a glass sheen stays). What a palette laid inline on a page wears (`Command`), while the
 * dialog or popover that floats it wears `surface(role)` whole, so the shadow is drawn once.
 */
export function surfaceBody(role: SurfaceRole, options?: SurfaceOptions): ResolvedSurface {
  const m = cache();
  const key = surfaceKey(role, options);
  const cached = m.bodies.get(key);
  if (cached !== undefined) return cached;
  const out: ResolvedSurface = {
    ...compileSurfaceLayer0(mergeSurfaceSpec(activeSpec().surfaces[role]), {
      elevation: false,
      ink: ROLE_INK[role],
      role,
      host: options?.host ?? "view",
      nested: options?.nested ?? false,
    }),
    role,
  };
  m.bodies.set(key, out);
  return out;
}

/**
 * A surface's shadow alone: its own shadow and highlight, without the sides its `borderTop` /
 * `borderBottom` draw. What a control rests in as its shade (`field.shade`, `button.shade`, ...).
 */
export function surfaceShadow(role: SurfaceRole): ViewStyle["boxShadow"] {
  const m = cache();
  if (m.shadows.has(role)) return m.shadows.get(role);
  const out = compileSurfaceLayer0(mergeSurfaceSpec(activeSpec().surfaces[role]), {
    sides: false,
  }).style.boxShadow;
  m.shadows.set(role, out);
  return out;
}

/** Whether a surface draws a bevel: a top or bottom side in a color other than its `border`. */
export function surfaceHasEdgeLine(role: SurfaceRole): boolean {
  const m = cache();
  const cached = m.edgeFlags.get(role);
  if (cached !== undefined) return cached;
  const out = Object.keys(edgeSides(mergeSurfaceSpec(activeSpec().surfaces[role]))).length > 0;
  m.edgeFlags.set(role, out);
  return out;
}

/**
 * Whether a surface draws a translucent glass: its decided mode is not `opaque`. The terminal draws
 * no glass, so no surface is translucent there.
 */
export function surfaceIsTranslucent(role: SurfaceRole, options?: SurfaceOptions): boolean {
  const m = cache();
  const key = surfaceKey(role, options);
  const cached = m.translucentFlags.get(key);
  if (cached !== undefined) return cached;
  const layer = mergeSurfaceSpec(activeSpec().surfaces[role]);
  const out =
    !terminal &&
    layer.glass != null &&
    glassMode(platform.os, options?.host ?? "view", options?.nested ?? false, role === "chrome") !=
      "opaque";
  m.translucentFlags.set(key, out);
  return out;
}

/** Width in points for a surface border (`0` when `"transparent"` or absent, else `stroke.hairline`). */
export function surfaceBorderWidth(borderColor: string | undefined): number {
  return !borderColor || borderColor === "transparent" ? 0 : stroke.hairline;
}

/** A resolved slider/progress fill: its gradient, edge and inner highlight, and the style that paints them. */
export interface ResolvedFill {
  /** The resolved background gradient; `null` when the surface states no fill. */
  readonly gradient: string | null;
  /** The resolved edge colour; `null` when the theme draws no edge. */
  readonly edge: string | null;
  /** The resolved inner highlight shadow; `null` when the theme draws none. */
  readonly highlight: string | null;
  /** The fill's style: its gradient (and background), edge width/colour and inner highlight. */
  readonly style: ViewStyle;
}

/** Resolve the `fill` recipe: `gradient: null` keeps the primary surface's own fill. */
export function resolveFill(f: ControlsSpec["fill"]): ResolvedFill {
  const primary = surface("primary").style;
  const fallback =
    primary.backgroundImage ??
    (typeof primary.backgroundColor === "string"
      ? `linear-gradient(180deg, ${primary.backgroundColor} 0%, ${primary.backgroundColor} 100%)`
      : null);
  const written = readMode(f.gradient);
  const gradient = written === null ? fallback : resolveTokenAliases(written);
  // Keep the primary surface's background colour under a surface gradient, as `surface().style` had it.
  const background =
    written === null && primary.backgroundImage && typeof primary.backgroundColor === "string"
      ? primary.backgroundColor
      : undefined;
  const edge = resolveColor(readMode(f.edge));
  const highlightSpec = readMode(f.highlight);
  const highlight = highlightSpec === "none" ? null : (resolveShadow(highlightSpec) ?? null);
  return {
    gradient,
    edge,
    highlight,
    style: {
      ...(background === undefined ? {} : { backgroundColor: background }),
      ...(gradient === null ? {} : { backgroundImage: gradient }),
      ...(edge === null ? { borderWidth: 0 } : { borderWidth: stroke.control, borderColor: edge }),
      ...(highlight === null ? {} : { boxShadow: highlight }),
    },
  };
}

/** Resolved progress/slider run fill, from the active theme's `fill` recipe. */
export function fillStyle(): ViewStyle {
  return resolveFill(activeSpec().controls.fill).style;
}

function edgeShadow(
  borderColor: string | undefined,
  boxShadow: string | undefined,
  width: number,
  inset: boolean,
): string {
  const line =
    borderColor && borderColor !== "transparent"
      ? `${inset ? "inset " : ""}0 0 0 ${snapStroke(width)}px ${borderColor}`
      : undefined;
  const shade = boxShadow && boxShadow !== "none" ? boxShadow : undefined;
  const parts = [line, shade].filter((p): p is string => p !== undefined);
  return parts.length === 0 ? "none" : parts.join(", ");
}

export function optionalEdgeShadow(
  borderColor: string | undefined,
  boxShadow: string | undefined,
  width: number,
): string | undefined {
  const resolved = edgeShadow(borderColor, boxShadow, width, true);
  return resolved === "none" ? undefined : resolved;
}

/** Hairline inset shadow line inside a track's own `boxShadow`. */
export function insetEdge(
  borderColor: string | undefined,
  boxShadow: string | undefined,
  width = EDGE_WIDTH,
): string {
  return edgeShadow(borderColor, boxShadow, width, true);
}

/** Hairline outer shadow line around a handle's `boxShadow`. */
export function outerEdge(
  borderColor: string | undefined,
  boxShadow: string | undefined,
  width = EDGE_WIDTH,
): string {
  return edgeShadow(borderColor, boxShadow, width, false);
}

/** Resolved face for a control slot (`style` when surface or color, plus resolved `backgroundColor` & `borderColor` & `ink`). */
export interface ResolvedFace {
  readonly kind: "surface" | "color";
  readonly style: ViewStyle;
  readonly color: string;
  readonly borderColor?: string;
  readonly ink?: string;
  /** Native material props, `{}` for a plain color. */
  readonly platformProps: PlatformMaterialProps;
  /** The resolved surface a `{ surface }` face names, else `null`. */
  readonly surface: ResolvedSurface | null;
}

export function resolveFaceExpr(expr: FaceExpr | "none" | null | undefined): ResolvedFace | null {
  if (expr === undefined || expr === null || expr === "none") return null;
  if (typeof expr === "object" && "surface" in expr) {
    const s = surface(expr.surface);
    return {
      kind: "surface",
      style: s.style,
      color: (s.style.backgroundColor as string | undefined) ?? "transparent",
      borderColor: s.style.borderColor as string | undefined,
      ink: s.ink,
      platformProps: s.platformProps,
      surface: s,
    };
  }
  const color = resolveColor(expr);
  if (color === null) return null;
  return {
    kind: "color",
    style: { backgroundColor: color },
    color,
    platformProps: {},
    surface: null,
  };
}

/** A face's fill alone (`{ surface }` takes that surface's background). */
function resolveFaceFill(expr: FaceExpr | "none" | null | undefined): string | null {
  return resolveFaceExpr(expr)?.color ?? null;
}

/**
 * A face expression's fill as a CSS color, at the active appearance: `{ surface }` takes the
 * surface's background, `"none"` and `null` are `null`.
 */
export function faceColor(expr: ModeOrFlat<FaceExpr | "none">): string | null {
  return resolveFaceFill(readMode(expr));
}

/** An edge's stroke: its `borderColor` and the sides a surface states apart from it. */
export function resolveEdge(expr: FaceExpr): ({ borderColor: string } & EdgeSides) | null {
  if (typeof expr === "object" && "surface" in expr) {
    const layer = mergeSurfaceSpec(activeSpec().surfaces[expr.surface]);
    return { borderColor: resolveColor(layer.border) ?? "transparent", ...edgeSides(layer) };
  }
  const color = resolveColor(expr);
  return color === null ? null : { borderColor: color };
}
