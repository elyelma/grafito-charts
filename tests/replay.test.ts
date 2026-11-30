import { describe, expect, it } from 'vitest'
import type { KLineData } from 'klinecharts'
import { randomStart, ReplayTape, type FetchBars } from '../src/chart/replay'

/** Replay: past candles revealed one by one, newer ones fetched ahead. */

const H = 3_600_000
const bar = (i: number): KLineData => ({ timestamp: i * H, open: i, high: i + 1, low: i - 1, close: i + 0.5, volume: 1 })
/** An exchange with one candle per hour from hour 0 to `last`, answering like the adapters do. */
function exchange(last: number): FetchBars & { calls: number } {
  const all = Array.from({ length: last + 1 }, (_, i) => bar(i))
  const f = (async (before: number | null, limit: number) => {
    f.calls++
    const older = all.filter(b => before === null || b.timestamp < before)
    return older.slice(-limit)
  }) as FetchBars & { calls: number }
  f.calls = 0
  return f
}
const now = (last: number) => () => last * H + H / 2

describe('replay tape', () => {
  it('starts from the loaded candles and reveals the next ones in order', () => {
    const loaded = Array.from({ length: 10 }, (_, i) => bar(i))
    const t = ReplayTape.fromBars('k', H, exchange(9), loaded, 4, now(9))
    expect(t.visible().map(b => b.timestamp)).toEqual([0, H, 2 * H, 3 * H])
    expect(t.clock).toBe(4 * H)
    expect(t.next()?.timestamp).toBe(4 * H)
    expect(t.next()?.timestamp).toBe(5 * H)
    expect(t.current?.timestamp).toBe(5 * H)
  })

  it('steps back but always keeps one candle', () => {
    const t = ReplayTape.fromBars('k', H, exchange(5), [bar(0), bar(1), bar(2)], 2)
    expect(t.back()).toBe(true)
    expect(t.shown).toBe(1)
    expect(t.back()).toBe(false)
    expect(t.shown).toBe(1)
  })

  it('cuts at any candle and stays inside the tape', () => {
    const t = ReplayTape.fromBars('k', H, exchange(5), [bar(0), bar(1), bar(2), bar(3)], 4)
    t.cutAt(1)
    expect(t.current?.timestamp).toBe(H)
    t.cutAt(99)
    expect(t.shown).toBe(4)
    t.cutAt(-5)
    expect(t.shown).toBe(1)
  })

  it('fetches newer candles ahead and knows when it reached the present', async () => {
    const ex = exchange(3000)
    const loaded = Array.from({ length: 100 }, (_, i) => bar(i))
    const t = ReplayTape.fromBars('k', H, ex, loaded, 50, now(3000))
    expect(t.needsMore).toBe(true)
    await t.refill()
    expect(t.bars.length).toBe(1100)
    expect(t.bars.map(b => b.timestamp)).toEqual([...t.bars.map(b => b.timestamp)].sort((a, b) => a - b))
    expect(new Set(t.bars.map(b => b.timestamp)).size).toBe(t.bars.length)
    expect(t.ended).toBe(false)
    await t.refill()
    await t.refill()
    expect(t.bars.length).toBe(3001)
    expect(t.ended).toBe(true)
    t.cutAt(3000)
    expect(t.finished).toBe(true)
    expect(t.next()).toBeNull()
  })

  it('asks the exchange once even when called twice at the same time', async () => {
    const ex = exchange(3000)
    const t = ReplayTape.fromBars('k', H, ex, [bar(0), bar(1)], 1, now(3000))
    await Promise.all([t.refill(), t.refill()])
    expect(ex.calls).toBe(1)
  })

  it('adds older candles in front without moving what is on screen', () => {
    const t = ReplayTape.fromBars('k', H, exchange(20), [bar(10), bar(11), bar(12)], 2)
    const added = t.prepend([bar(8), bar(9), bar(10)])
    expect(added.map(b => b.timestamp)).toEqual([8 * H, 9 * H])
    expect(t.current?.timestamp).toBe(11 * H)
    expect(t.shown).toBe(4)
  })

  it('seeks to a moment showing only the candles closed by then', async () => {
    const t = new ReplayTape('k', H, exchange(5000), now(5000))
    await t.seek(2000 * H + H / 3)
    expect(t.current?.timestamp).toBe(1999 * H)
    expect(t.bars.length).toBeGreaterThan(t.shown)
    // a moment inside the tape is reached without asking the exchange again
    await t.seek(1900 * H)
    expect(t.current?.timestamp).toBe(1899 * H)
  })

  it('a moment before the market existed starts empty and plays its first candles', async () => {
    const ex: FetchBars = async before => [bar(100), bar(101), bar(102)].filter(b => before === null || b.timestamp < before)
    const t = new ReplayTape('k', H, ex, now(102))
    await t.seek(50 * H)
    expect(t.shown).toBe(0)
    expect(t.next()?.timestamp).toBe(100 * H)
  })
})

describe('random start', () => {
  it('stays clear of both ends', () => {
    expect(randomStart(1000, () => 0)).toBe(150)
    expect(randomStart(1000, () => 0.9999)).toBeLessThan(920)
    expect(randomStart(100, () => 0)).toBe(33)
    expect(randomStart(100, () => 0.9999)).toBeLessThan(75)
    expect(randomStart(2)).toBe(1)
  })
})
