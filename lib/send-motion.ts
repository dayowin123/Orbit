/**
 * Pure poses for the Send and Receive icons (Home buttons and the Send sheet). Each function is a
 * Reanimated worklet so it runs on the UI thread, and plain TypeScript so it is unit-tested.
 */
export function clamp01(x: number) {
  'worklet'
  return Math.max(0, Math.min(1, x))
}
export function easeOut(x: number) {
  'worklet'
  return 1 - Math.pow(1 - x, 3)
}
export function easeInOut(x: number) {
  'worklet'
  return x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2
}

/** Orbit light position on a ring of radius r; phase 0..1 shifts it (Receive runs half a lap behind). */
export function orbitPoint(clock: number, phase: number, r: number, lag: number) {
  'worklet'
  const a = (((clock + phase) % 1) + 1) % 1
  const ang = a * Math.PI * 2 - Math.PI / 2 - lag
  const vis = Math.sin(Math.PI * clamp01(a))
  return { cx: r * Math.cos(ang), cy: r * Math.sin(ang), vis }
}

export function sendArrow(dx: number, dy: number) {
  'worklet'
  const f = (x: number, y: number) => `${(x + dx).toFixed(2)} ${(y + dy).toFixed(2)}`
  return `M${f(-3.6, 3.6)}L${f(3.6, -3.6)}M${f(-1.8, -3.6)}L${f(3.6, -3.6)}L${f(3.6, 1.8)}`
}
export function receiveArrow(dy: number) {
  'worklet'
  const f = (x: number, y: number) => `${x.toFixed(2)} ${(y + dy).toFixed(2)}`
  return `M${f(0, -4)}L${f(0, 3.6)}M${f(-3.4, 0.6)}L${f(0, 4)}L${f(3.4, 0.6)}`
}

/** Send pose at progress p (1 = resting): arrow launches up-right with a trail, then returns from lower-left. */
export function sendPose(p: number) {
  'worklet'
  let ax = 0
  let ay = 0
  let ao = 1
  let q = 0
  let launching = false
  if (p < 1) {
    if (p < 0.45) {
      q = easeOut(p / 0.45)
      ax = q * 16
      ay = -q * 16
      ao = 1 - q
      launching = true
    } else {
      const r = easeOut((p - 0.45) / 0.55)
      ax = -9 * (1 - r)
      ay = 9 * (1 - r)
      ao = r
    }
  }
  const ring = p < 1 ? 1 + 0.12 * Math.sin(Math.PI * clamp01(p / 0.45)) : 1
  return { ax, ay, ao, q, launching, ring }
}

/** Receive pose at progress p (1 = resting): arrow drops in, ring lifts while a violet ring links under it (the 8). */
export function receivePose(p: number) {
  'worklet'
  let ay = 0
  let ao = 1
  let top = 0
  let r1 = 9
  let r2o = 0
  let r2y = 0
  if (p < 1) {
    if (p < 0.3) {
      const q = easeOut(p / 0.3)
      ay = -14 * (1 - q)
      ao = q
    } else if (p < 0.62) {
      const q = easeInOut((p - 0.3) / 0.32)
      top = -5.2 * q
      r1 = 9 - 3.2 * q
      r2o = q
      r2y = 6.8 * q
      ao = 1 - q
    } else if (p < 0.78) {
      top = -5.2
      r1 = 5.8
      r2o = 1
      r2y = 6.8
      ao = 0
    } else {
      const q = easeInOut((p - 0.78) / 0.22)
      top = -5.2 * (1 - q)
      r1 = 5.8 + 3.2 * q
      r2o = 1 - q
      r2y = 6.8 * (1 - q)
      ao = q
    }
  }
  const r2 = r1 * 1.12
  return { ay, ao, top, r1, r2, r2o, r2cy: top + r1 + r2 - 1.6 + (r2y - 6.8) }
}
