// Layout-transition animation (#16): when expand/collapse or a layout-kind change reshuffles the
// tree, tween node positions from where they were to where they land instead of snapping. The math
// here is pure + unit-tested; FlowMindMap drives the requestAnimationFrame loop with it. The
// caller skips it for reduced motion.

/** Smooth ease-in-out (cubic). t is clamped to [0,1]; eased(0)=0, eased(1)=1, eased(0.5)=0.5. Pure. */
export function easeInOutCubic(t: number): number {
  const x = t < 0 ? 0 : t > 1 ? 1 : t;
  return x < 0.5 ? 4 * x * x * x : 1 - (-2 * x + 2) ** 3 / 2;
}

/** Linear interpolation between a and b at parameter t. Pure. */
export function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

/** Whether this is a browser at all: tests and server code, without matchMedia, never animate. */
export function canAnimate(): boolean {
  return typeof window !== "undefined" && typeof window.matchMedia === "function";
}

/** The animation duration (ms) for a layout transition. */
export const LAYOUT_ANIM_MS = 240;
