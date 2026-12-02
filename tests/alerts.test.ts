import { describe, expect, it } from 'vitest'
import type { KLineData } from 'klinecharts'
import { crosses, levelOf, moveOf, parseAlerts, REARM_MS, shouldFire, syncWithDrawings, type Alert } from '../src/alerts/logic'
import type { Market } from '../src/data/types'

/** Price alerts: when a level counts as crossed, and how alerts follow their lines. */

const bar = (timestamp: number, low: number, high: number, close: number): KLineData => ({ timestamp, open: close, high, low, close })
const market = { id: 'hl:BTC', source: 'hyperliquid', symbol: 'BTC', ticker: 'BTC', name: 'BTC', category: 'crypto', kind: 'perp', pricePrecision: 0, volumePrecision: 4, aliases: [] } as Market
const alert = (over: Partial<Alert> = {}): Alert => ({
  id: 'a', market, price: 100, condition: 'cross', repeat: 'once', message: '', active: true, created: 0, ...over
})

describe('price moves from candle updates', () => {
  it('waits for a second update before saying anything', () => {
    expect(moveOf(undefined, bar(0, 90, 95, 92)).move).toBeNull()
  })

  it('counts a new high in the same candle even if the price came back', () => {
    const first = moveOf(undefined, bar(0, 90, 95, 92)).seen
    const { move } = moveOf(first, bar(0, 90, 101, 93))
    expect(move).toEqual({ prev: 92, min: 93, max: 101, last: 93 })
    expect(crosses('up', 100, move!)).toBe(true)
  })

  it('does not count the old high of the candle again', () => {
    const first = moveOf(undefined, bar(0, 90, 101, 92)).seen
    const { move } = moveOf(first, bar(0, 90, 101, 93))
    expect(crosses('up', 100, move!)).toBe(false)
  })

  it('takes all of a new candle as new', () => {
    const first = moveOf(undefined, bar(0, 90, 95, 92)).seen
    const { move } = moveOf(first, bar(60_000, 85, 96, 88))
    expect(move).toEqual({ prev: 92, min: 85, max: 96, last: 88 })
  })

  it('ignores a late update of an older candle', () => {
    const seen = moveOf(undefined, bar(60_000, 90, 95, 92)).seen
    expect(moveOf(seen, bar(0, 1, 200, 50))).toEqual({ move: null, seen })
  })
})

describe('crossing a level', () => {
  const m = (prev: number, min: number, max: number) => ({ prev, min, max, last: max })

  it('counts touching the level', () => {
    expect(crosses('up', 100, m(99, 99, 100))).toBe(true)
    expect(crosses('down', 100, m(101, 100, 101))).toBe(true)
  })

  it('respects the direction', () => {
    expect(crosses('down', 100, m(99, 99, 105))).toBe(false)
    expect(crosses('up', 100, m(101, 95, 101))).toBe(false)
    expect(crosses('cross', 100, m(101, 95, 101))).toBe(true)
  })

  it('does not fire while the price stays on the level', () => {
    expect(crosses('cross', 100, m(100, 100, 100))).toBe(false)
  })

  it('fires off alerts only when on, and "every" ones not again within a minute', () => {
    const move = m(99, 99, 101)
    expect(shouldFire(alert(), move, 0)).toBe(true)
    expect(shouldFire(alert({ active: false }), move, 0)).toBe(false)
    expect(shouldFire(alert({ repeat: 'every', fired: 1000 }), move, 1000 + REARM_MS - 1)).toBe(false)
    expect(shouldFire(alert({ repeat: 'every', fired: 1000 }), move, 1000 + REARM_MS)).toBe(true)
  })
})

describe('alerts on drawings', () => {
  it('reads the level of horizontal drawings only', () => {
    expect(levelOf({ name: 'horizontalStraightLine', points: [{ value: 1.05274 }] })).toBe(1.05274)
    expect(levelOf({ name: 'priceLine', points: [{ value: 7 }] })).toBe(7)
    expect(levelOf({ name: 'segment', points: [{ value: 1 }, { value: 2 }] })).toBeNull()
  })

  it('moves the level with its line and drops alerts whose line is gone', () => {
    const list = [
      alert({ id: 'moved', drawing: { key: 'k', uid: 'u1' } }),
      alert({ id: 'gone', drawing: { key: 'k', uid: 'u2' } }),
      alert({ id: 'other', drawing: { key: 'other', uid: 'u2' } }),
      alert({ id: 'plain' })
    ]
    const next = syncWithDrawings(list, 'k', new Map([['u1', 105]]))
    expect(next?.map(a => [a.id, a.price])).toEqual([['moved', 105], ['other', 100], ['plain', 100]])
    expect(syncWithDrawings(next!, 'k', new Map([['u1', 105]]))).toBeNull()
  })

  it('skips damaged saved alerts', () => {
    expect(parseAlerts([alert(), { id: 'x' }, null, alert({ condition: 'sideways' as never })]).map(a => a.id)).toEqual(['a'])
    expect(parseAlerts('nope')).toEqual([])
  })
})
