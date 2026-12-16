/**
 * Theme v7 runtime entry: the public reader for colors, shape, metrics, surfaces, feedback, motion
 * and control recipes (`docs/theme.md`). The sections live in `runtime/`.
 *
 * Derived from NSH examples/nsh-gallery-ui (Apache-2.0, © Longbridge); modified. See NOTICE.
 */

export type {
  AccentSource,
  AnyColorKey,
  AppTheme,
  ColorExpr,
  CoreColorKey,
  EdgeSpec,
  ElevationScale,
  FaceExpr,
  GlassLevel,
  GlassRole,
  GlassSpec,
  RoleSurfaceSpec,
  SheenSpec,
  GradientSpec,
  GradientStop,
  Mode,
  ModeOrFlat,
  MotionSpringSpec,
  SpringRole,
  SlotCorner,
  SlotSize,
  SurfaceRole,
  SurfaceSpec,
  ThemeSpec,
  ThemeSwitchKind,
  Tiered,
  TimingSpec,
  ToneColorKey,
  TypeRole,
} from "./schema";

export { TRANSITION_SHADERS, parseCssColorToRgba, resolveTransitionShader } from "./effects";
export { CAPSULE_RADIUS } from "./corners";

/** L1 axes. `defineTheme` expands them and does not store them on `ThemeSpec`. */
export type {
  ParadigmDensity,
  ParadigmElevation,
  ParadigmFeedback,
  ParadigmMotion,
  ParadigmPatch,
  ParadigmPhysics,
  ParadigmShape,
  ParadigmStroke,
  ThemeParadigm,
} from "./paradigm";
export { expandParadigm } from "./paradigm";
export { MEDIA_GROUND, MEDIA_INK } from "./media";

export {
  activeSpec,
  activeTheme,
  currentTheme,
  isDark,
  selectTheme,
  terminal,
  TERMINAL_COLUMN,
  TERMINAL_GAP,
  TERMINAL_ROW,
  tier,
} from "./runtime/state";

export {
  alpha,
  chart,
  colors,
  identityColor,
  pairedInk,
  resolveColor,
  tints,
  type Tone,
  toneColor,
  toneTint,
} from "./runtime/colors";

export {
  buttonCorner,
  controlHeight,
  cornerCurve,
  font,
  header,
  hitTarget,
  iconSize,
  metrics,
  rounded,
  shape,
  stroke,
} from "./runtime/metrics";

export {
  EDGE_WIDTH,
  compileSurfaceLayer,
  faceColor,
  fillStyle,
  insetEdge,
  glassMode,
  type GlassHost,
  type GlassMode,
  outerEdge,
  type PlatformMaterialProps,
  type ResolvedFace,
  type ResolvedSurface,
  resolveFaceExpr,
  surface,
  surfaceBody,
  type SurfaceOptions,
  surfaceBorderWidth,
  surfaceHasEdgeLine,
  surfaceIsTranslucent,
  surfaceShadow,
} from "./runtime/surfaces";

export { animate, follow, motion, type Timing } from "./runtime/motion";

export { windowChrome } from "./runtime/platform-chrome";

export {
  feedback,
  HALO_ALPHA,
  press,
  RING_SEPARATOR,
  type FocusRingOptions,
  type FocusRingValues,
} from "./runtime/feedback";

export {
  control,
  type ResolvedChoiceEdge,
  type ResolvedControlMap,
  type ResolvedEdge,
  type ResolvedSwitchEdge,
} from "./runtime/controls";
