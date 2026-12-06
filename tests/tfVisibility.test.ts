import { describe, expect, it } from 'vitest'
import { parseTfRule, tfAllows } from '../src/chart/tfVisibility'

const M15 = 900_000
const H1 = 3_600_000
const H4 = 4 * H1

describe('drawings by timeframe', () => {
  it('shows everywhere without a rule', () => {
    expect([M15, H1, H4].map(ms => tfAllows(null, ms))).toEqual([true, true, true])
  })

  it('only, and higher, and lower', () => {
    const at = (show: 'only' | 'up' | 'down') => [M15, H1, H4].map(ms => tfAllows({ ms: H1, label: '1H', show }, ms))
    expect(at('only')).toEqual([false, true, false])
    expect(at('up')).toEqual([false, true, true])
    expect(at('down')).toEqual([true, true, false])
  })

  it('reads only valid saved rules', () => {
    expect(parseTfRule({ ms: H1, label: '1H', show: 'up' })).toEqual({ ms: H1, label: '1H', show: 'up' })
    expect(parseTfRule({ ms: H1, show: 'sideways' })).toBeNull()
    expect(parseTfRule({ ms: -5, show: 'up' })).toBeNull()
    expect(parseTfRule('up')).toBeNull()
    expect(parseTfRule({ ms: H1, show: 'only' })?.label).toBe('')
  })
})
