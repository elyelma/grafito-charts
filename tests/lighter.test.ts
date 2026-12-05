import { describe, expect, it } from 'vitest'
import { lighterMarket, toBar } from '../src/data/lighter'
import { assetKey } from '../src/data/assets'

const book = (symbol: string, id = 1, price = 2, size = 3) => ({
  symbol, market_id: id, market_type: 'perp', status: 'active', supported_price_decimals: price, supported_size_decimals: size
})

describe('Lighter', () => {
  it('turns forex, metals, indices, shares and crypto into markets', () => {
    expect(lighterMarket(book('EURUSD', 96, 5, 1))).toMatchObject({
      id: 'lt:EURUSD', source: 'lighter', symbol: '96', ticker: 'EURUSD', category: 'fx', name: 'EUR/USD', pricePrecision: 5, volumePrecision: 1
    })
    expect(lighterMarket(book('XAU'))).toMatchObject({ category: 'metal', name: 'Oro' })
    expect(lighterMarket(book('US500'))).toMatchObject({ category: 'index' })
    expect(lighterMarket(book('WTI'))).toMatchObject({ category: 'energy' })
    expect(lighterMarket(book('NVDA'))).toMatchObject({ category: 'stock', name: 'NVDA (perpetuo)' })
    expect(lighterMarket(book('BTC'))).toMatchObject({ category: 'crypto', name: 'BTC (perpetuo)', aliases: ['BTC', 'BTCUSD'] })
    // SPX on Lighter is a meme coin, not the S&P 500.
    expect(lighterMarket(book('SPX')).category).toBe('crypto')
  })

  it('shares drawings with the same asset elsewhere', () => {
    expect(assetKey(lighterMarket(book('EURUSD')))).toBe('fx:EUR')
    expect(assetKey(lighterMarket(book('XAU')))).toBe('metal:XAU')
    expect(assetKey(lighterMarket(book('WTI')))).toBe('energy:CL')
    expect(assetKey(lighterMarket(book('BTC')))).toBe('crypto:BTC')
  })

  it('fills in the values Lighter leaves out when they are zero', () => {
    expect(toBar({ t: 1, o: 2, h: 3, l: 1.5, c: 2.5, v: 10 })).toEqual({ timestamp: 1, open: 2, high: 3, low: 1.5, close: 2.5, volume: 10 })
    expect(toBar({ t: 1, o: 2, h: 2, l: 2, c: 2 })).toEqual({ timestamp: 1, open: 2, high: 2, low: 2, close: 2, volume: 0 })
  })
})
