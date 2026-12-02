import { describe, expect, it } from 'vitest'
import { bucketStart, candleEnd, formatCountdown, makeTimeframe } from '../src/data/timeframes'

/** The open candle's countdown: when it closes and how that is written. */
describe('candle countdown', () => {
  const at = Date.UTC(2026, 11, 2, 14, 37, 18)

  it('finds when the open candle closes', () => {
    const h4 = makeTimeframe(4, 'h')
    expect(candleEnd(h4, bucketStart(h4, at))).toBe(Date.UTC(2026, 11, 2, 16))
    const m15 = makeTimeframe(15, 'm')
    expect(candleEnd(m15, bucketStart(m15, at))).toBe(Date.UTC(2026, 11, 2, 14, 45))
    const w1 = makeTimeframe(1, 'w')
    expect(candleEnd(w1, bucketStart(w1, at))).toBe(Date.UTC(2026, 11, 7)) // next Monday
  })

  it('ends month candles on the first day of the next one, across the year', () => {
    const m1 = makeTimeframe(1, 'M')
    expect(candleEnd(m1, bucketStart(m1, at))).toBe(Date.UTC(2027, 0, 1))
    const m3 = makeTimeframe(3, 'M')
    expect(candleEnd(m3, bucketStart(m3, at))).toBe(Date.UTC(2027, 0, 1))
  })

  it('writes the time left short', () => {
    expect(formatCountdown(42_000)).toBe('0:42')
    expect(formatCountdown(14 * 60_000 + 5_000)).toBe('14:05')
    expect(formatCountdown(3 * 3_600_000 + 59 * 60_000 + 12_000)).toBe('3:59:12')
    expect(formatCountdown(2 * 86_400_000 + 7 * 3_600_000 + 5_000)).toBe('2d 07h')
    expect(formatCountdown(-5)).toBe('0:00')
  })
})
