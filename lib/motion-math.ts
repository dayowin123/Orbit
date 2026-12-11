/**
 * Pure timing curves for Teza8's looping animations (the 8 mark and the avatars). Every function
 * is a Reanimated worklet, so it runs on the UI thread, and plain math, so it is unit-tested.
 * `c` is a looping clock that goes 0 → 1 once per cycle.
 */

/** 0..1 slice of a timeline `t` between `a` and `b`. */
export function seg(t: number, a: number, b: number) {
  'worklet'
  return Math.min(1, Math.max(0, (t - a) / (b - a)))
}

export function easeOutCubic(x: number) {
  'worklet'
  return 1 - (1 - x) * (1 - x) * (1 - x)
}

/** Wrap any number into 0..1 (handles negatives). */
export function wrap01(x: number) {
  'worklet'
  return ((x % 1) + 1) % 1
}

/** One full cycle of the 8 mark: rest and float, split apart, hold, snap back with a shake. */
export const MARK_LOOP_MS = 5000

/** How far each ring travels when the 8 splits, in the mark's 100-unit box. */
export const MARK_SPLIT = 8

export type MarkPose = {
  /** Ring separation: 0 = joined, 1 = fully apart, negative = squeezed past joined (spring overshoot). */
  sep: number
  /** Whole-icon tilt in degrees. */
  rotate: number
  /** Whole-icon horizontal shake, as a fraction of the icon size. */
  dx: number
  /** Whole-icon vertical float, as a fraction of the icon size (negative is up). */
  dy: number
  /** Whole-icon scale. */
  scale: number
}

/**
 * The 8's pose at clock `c`:
 * 0.00–0.55 rest, gently floating; 0.55–0.68 the rings pull apart (top up, bottom down) with a small
 * wobble; 0.68–0.76 hold apart; 0.76–0.96 snap together on a spring (overshoot, then settle); 0.80–0.98
 * the whole icon shakes and squashes from the impact. Continuous across the loop seam.
 */
export function markPose(c: number): MarkPose {
  'worklet'
  const t = wrap01(c)
  let sep = 0
  if (t >= 0.55 && t < 0.68) sep = easeOutCubic(seg(t, 0.55, 0.68))
  else if (t >= 0.68 && t < 0.76) sep = 1
  else if (t >= 0.76 && t < 0.96) {
    const x = seg(t, 0.76, 0.96)
    sep = Math.exp(-3.5 * x) * Math.cos(x * Math.PI * 2.6) * (1 - x)
  }
  const split = seg(t, 0.55, 0.68)
  const hit = seg(t, 0.8, 0.98)
  const hitting = t >= 0.8 && t < 0.98
  const wobble = t >= 0.55 && t < 0.68 ? Math.sin(split * Math.PI * 2) * 4 : 0
  const shake = hitting ? Math.sin(hit * Math.PI * 5) * 9 * (1 - hit) : 0
  const apart = Math.max(0, sep)
  return {
    sep,
    rotate: wobble + shake,
    dx: hitting ? Math.sin(hit * Math.PI * 6) * 0.03 * (1 - hit) : 0,
    // two bobs per cycle (seamless at the seam) plus a lift while the rings are apart
    dy: Math.sin(t * Math.PI * 4) * 0.035 - 0.04 * apart,
    scale: 1 + 0.06 * apart + (hitting ? Math.sin(hit * Math.PI * 3) * 0.07 * (1 - hit) : 0),
  }
}

/** One cycle of an avatar: two gentle bobs, with a playful wiggle near the end. */
export const AVATAR_LOOP_MS = 4800

/** Avatar float (fraction of its size, negative is up) and tilt (degrees) at clock `c`. */
export function avatarPose(c: number, subtle: boolean): { dy: number; rotate: number } {
  'worklet'
  const t = wrap01(c)
  const w = seg(t, 0.7, 0.86)
  const wiggling = t >= 0.7 && t < 0.86
  return {
    dy: Math.sin(t * Math.PI * 4) * (subtle ? 0.035 : 0.055),
    rotate: wiggling ? Math.sin(w * Math.PI * 4) * (subtle ? 6 : 11) * (1 - w) : 0,
  }
}

/** Stagger the loop of the i-th avatar in a row, so a stack does not move in lockstep. */
export function loopPhase(i: number) {
  'worklet'
  return wrap01(i * 0.17)
}
