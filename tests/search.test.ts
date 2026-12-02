import { describe, expect, it } from 'vitest'
import { providerOf, searchMarkets } from '../src/data/registry'
import type { Market, SourceId } from '../src/data/types'
import { reorder } from '../src/ui/watchlist'

/** Search grouped by provider, and the list in the order the person chose. */

const mk = (source: SourceId, ticker: string): Market => ({
  id: `${source}:${ticker}`, source, symbol: ticker, ticker, name: ticker,
  category: 'crypto', kind: 'perp', pricePrecision: 2, volumePrecision: 2, aliases: []
})
const all = [
  mk('bybit', 'BTCUSDT'), mk('binance', 'BTCUSDT'), mk('binance-futures', 'BTCUSDT'), mk('hyperliquid', 'BTC'),
  mk('bybit', 'ETHUSDT'), mk('hyperliquid', 'ETH'), mk('binance', 'BTCDOMUSDT')
]

describe('symbol search by provider', () => {
  it('lists Hyperliquid, then Binance, then Bybit', () => {
    const order = searchMarkets(all, 'btc', 'all').map(m => providerOf(m.source))
    expect(order).toEqual(['hyperliquid', 'binance', 'binance', 'binance', 'bybit'])
  })

  it('ranks by match inside each provider, spot before TradFi on Binance', () => {
    const bn = searchMarkets(all, 'btcusdt', 'all', 'binance').map(m => m.id)
    expect(bn).toEqual(['binance:BTCUSDT', 'binance-futures:BTCUSDT'])
  })

  it('keeps one provider only when asked', () => {
    expect(searchMarkets(all, '', 'all', 'bybit').map(m => m.id)).toEqual(['bybit:BTCUSDT', 'bybit:ETHUSDT'])
    expect(searchMarkets(all, 'eth', 'all', 'hyperliquid').map(m => m.id)).toEqual(['hyperliquid:ETH'])
  })

  it('caps each provider on its own, so none is crowded out', () => {
    const many = [...Array.from({ length: 50 }, (_, i) => mk('hyperliquid', `BTC${i}`)), mk('bybit', 'BTCUSDT')]
    const r = searchMarkets(many, 'btc', 'all', 'all', 10)
    expect(r).toHaveLength(11)
    expect(r[r.length - 1].id).toBe('bybit:BTCUSDT')
  })
})

describe('list order', () => {
  it('saves the order shown and keeps unseen markets where they were', () => {
    expect(reorder(['a', 'b', 'c', 'd'], ['c', 'a', 'b', 'd'])).toEqual(['c', 'a', 'b', 'd'])
    // "x" did not load (its source is down): it keeps its slot
    expect(reorder(['a', 'x', 'b', 'c'], ['c', 'b', 'a'])).toEqual(['c', 'x', 'b', 'a'])
  })
})
