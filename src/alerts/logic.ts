import type { KLineData } from 'klinecharts'
import type { Market } from '../data/types'

/**
 * Price alerts. An alert watches one market and one price level; the level
 * is typed by hand or follows a horizontal drawing. Everything here is pure,
 * so it can be tested without a chart or a network.
 */

/** cross = either way; up = from below to the level or above; down = the reverse. */
export type AlertCondition = 'cross' | 'up' | 'down'

export interface Alert {
  id: string
  /** The market as it was when the alert was made: enough to subscribe to it again. */
  market: Market
  price: number
  condition: AlertCondition
  /** once: switches itself off after firing; every: fires on each new cross. */
  repeat: 'once' | 'every'
  message: string
  active: boolean
  created: number
  /** Last time it fired, if ever. */
  fired?: number
  /** Horizontal drawing the level follows: its list key and its own id. */
  drawing?: { key: string; uid: string }
}

/** A fired alert, for the "recent" list. */
export interface AlertHit {
  alertId: string
  ticker: string
  price: number
  condition: AlertCondition
  at: number
  /** The price that crossed the level. */
  last: number
}

/** After firing, an "every" alert waits this long before it can fire again. */
export const REARM_MS = 60_000

/**
 * What the price did between two updates of the 1-minute candle: where it
 * was (`prev`) and the lowest and highest prices it reached since.
 */
export interface Move {
  prev: number
  min: number
  max: number
  last: number
}

export interface Seen {
  ts: number
  high: number
  low: number
  close: number
}

/**
 * Turns the next update of a 1-minute candle into a price move. Exchanges send
 * the candle so far, not each trade: a new high or low since the last update
 * means the price got there in between, even if it came back.
 */
export function moveOf(seen: Seen | undefined, bar: KLineData): { move: Move | null; seen: Seen } {
  const now: Seen = { ts: bar.timestamp, high: bar.high, low: bar.low, close: bar.close }
  if (!seen) return { move: null, seen: now }
  if (bar.timestamp === seen.ts) {
    const max = bar.high > seen.high ? bar.high : bar.close
    const min = bar.low < seen.low ? bar.low : bar.close
    return { move: { prev: seen.close, min: Math.min(min, bar.close), max: Math.max(max, bar.close), last: bar.close }, seen: now }
  }
  if (bar.timestamp < seen.ts) return { move: null, seen } // late update of an older candle
  // A new candle: everything in it happened after the last update.
  return { move: { prev: seen.close, min: Math.min(bar.low, bar.close), max: Math.max(bar.high, bar.close), last: bar.close }, seen: now }
}

/**
 * Did the move cross `level`? Touching it counts: going from below to exactly
 * the level is a cross up.
 */
export function crosses(cond: AlertCondition, level: number, m: Move): boolean {
  const up = m.prev < level && m.max >= level
  const down = m.prev > level && m.min <= level
  if (cond === 'up') return up
  if (cond === 'down') return down
  return up || down
}

/** Should this alert fire on this move, at time `now`? */
export function shouldFire(a: Alert, m: Move, now: number): boolean {
  if (!a.active || !Number.isFinite(a.price)) return false
  if (a.repeat === 'every' && a.fired !== undefined && now - a.fired < REARM_MS) return false
  return crosses(a.condition, a.price, m)
}

/** Drawings whose level is one price: the ones an alert can follow. */
export const LEVEL_TOOLS = new Set(['horizontalStraightLine', 'horizontalRayLine', 'horizontalSegment', 'priceLine'])

/** The price a horizontal drawing sits at, or null for any other drawing. */
export function levelOf(d: { name: string; points: Array<{ value?: number }> }): number | null {
  if (!LEVEL_TOOLS.has(d.name)) return null
  const v = d.points[0]?.value
  return typeof v === 'number' && Number.isFinite(v) ? v : null
}

/**
 * Alerts that follow drawings of list `key`, brought up to date with the
 * drawings it now holds: the level moves with its line, and an alert whose
 * line is gone goes too. Returns null when nothing changed.
 */
export function syncWithDrawings(alerts: Alert[], key: string, levels: Map<string, number>): Alert[] | null {
  let changed = false
  const next: Alert[] = []
  for (const a of alerts) {
    if (a.drawing?.key !== key) {
      next.push(a)
      continue
    }
    const price = levels.get(a.drawing.uid)
    if (price === undefined) {
      changed = true
      continue
    }
    if (price !== a.price) {
      changed = true
      next.push({ ...a, price })
    } else next.push(a)
  }
  return changed ? next : null
}

/** Alerts read back from storage, skipping anything damaged. */
export function parseAlerts(raw: unknown): Alert[] {
  if (!Array.isArray(raw)) return []
  return raw.filter((a): a is Alert => {
    const x = a as Alert | null
    return !!x && typeof x.id === 'string' && !!x.market && typeof x.market.id === 'string' && typeof x.market.source === 'string' &&
      typeof x.market.symbol === 'string' && Number.isFinite(x.price) && ['cross', 'up', 'down'].includes(x.condition) &&
      ['once', 'every'].includes(x.repeat) && typeof x.active === 'boolean'
  }).map(a => ({ ...a, message: typeof a.message === 'string' ? a.message : '' }))
}
