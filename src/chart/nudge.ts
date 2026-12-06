/**
 * Moving a drawing candle by candle. Pure: the arrow keys call this with the
 * drawing's points and the candles' times.
 */

export interface TimePoint {
  timestamp?: number
  dataIndex?: number
  value?: number
}

/** Fractional candle index of an instant; past either end it goes on at the usual candle length. */
function indexOf(t: number, ts: number[], step: number): number {
  const last = ts.length - 1
  if (t <= ts[0]) return (t - ts[0]) / step
  if (t >= ts[last]) return last + (t - ts[last]) / step
  let lo = 0
  let hi = last
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1
    if (ts[mid] <= t) lo = mid
    else hi = mid
  }
  return lo + (t - ts[lo]) / (ts[lo + 1] - ts[lo])
}

/** The instant of a (possibly fractional, possibly off-chart) candle index. */
function timeOf(i: number, ts: number[], step: number): number {
  const last = ts.length - 1
  if (i <= 0) return ts[0] + i * step
  if (i >= last) return ts[last] + (i - last) * step
  const k = Math.floor(i)
  return ts[k] + (i - k) * (ts[k + 1] - ts[k])
}

/**
 * Every point moved `bars` candles; time gaps (market closed) count as no
 * candles, as on the chart. Null when a point has no time to move.
 */
export function shiftPoints(points: TimePoint[], ts: number[], bars: number): Array<{ timestamp: number; value: number }> | null {
  if (ts.length < 2 || !points.length) return null
  // The usual candle length: the smallest gap between the last candles.
  let step = Infinity
  for (let k = Math.max(1, ts.length - 50); k < ts.length; k++) step = Math.min(step, ts[k] - ts[k - 1])
  if (!(step > 0) || !Number.isFinite(step)) return null
  const out: Array<{ timestamp: number; value: number }> = []
  for (const p of points) {
    if (p.value === undefined) return null
    const i = typeof p.timestamp === 'number' ? indexOf(p.timestamp, ts, step) : p.dataIndex
    if (i === undefined || !Number.isFinite(i)) return null
    out.push({ timestamp: Math.round(timeOf(i + bars, ts, step)), value: p.value })
  }
  return out
}
