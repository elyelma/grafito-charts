import { describe, expect, it } from 'vitest'
import { shiftPoints } from '../src/chart/nudge'

const H = 3_600_000
// Hourly candles with a closed-market gap between index 4 and 5.
const ts = [0, 1, 2, 3, 4, 10, 11, 12].map(h => h * H)

describe('moving a drawing by candles', () => {
  it('moves every point one candle, keeping prices', () => {
    const p = shiftPoints([{ timestamp: 1 * H, value: 5 }, { timestamp: 3 * H, value: 7 }], ts, 1)
    expect(p).toEqual([{ timestamp: 2 * H, value: 5 }, { timestamp: 4 * H, value: 7 }])
    expect(shiftPoints(p!, ts, -1)).toEqual([{ timestamp: 1 * H, value: 5 }, { timestamp: 3 * H, value: 7 }])
  })

  it('jumps over a closed market as the chart does', () => {
    expect(shiftPoints([{ timestamp: 4 * H, value: 1 }], ts, 1)).toEqual([{ timestamp: 10 * H, value: 1 }])
    expect(shiftPoints([{ timestamp: 10 * H, value: 1 }], ts, -1)).toEqual([{ timestamp: 4 * H, value: 1 }])
  })

  it('goes past the last and the first candle', () => {
    expect(shiftPoints([{ timestamp: 12 * H, value: 1 }], ts, 2)).toEqual([{ timestamp: 14 * H, value: 1 }])
    expect(shiftPoints([{ timestamp: 0, value: 1 }], ts, -1)).toEqual([{ timestamp: -H, value: 1 }])
  })

  it('keeps a point between candles between candles', () => {
    expect(shiftPoints([{ timestamp: 1.5 * H, value: 1 }], ts, 1)).toEqual([{ timestamp: 2.5 * H, value: 1 }])
  })

  it('refuses points it cannot place', () => {
    expect(shiftPoints([{ timestamp: H }], ts, 1)).toBeNull()
    expect(shiftPoints([{ timestamp: H, value: 1 }], [0], 1)).toBeNull()
  })
})
