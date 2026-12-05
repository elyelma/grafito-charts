import type { KLineData } from 'klinecharts'
import type { Adapter, Category, Market, Ticker, Timeframe } from './types'
import { classify, fetchJson, LiveSocket } from './util'

/**
 * Lighter (lighter.xyz): perpetuals on crypto and on traditional markets,
 * with tight forex pairs (EURUSD, USDJPY…), metals, oil and indices.
 * Public data only, no account.
 */

const REST = 'https://mainnet.zklighter.elliot.ai/api/v1'
const WS = 'wss://mainnet.zklighter.elliot.ai/stream'
const INTERVAL: Record<string, string> = Object.fromEntries(
  ['1m', '5m', '15m', '30m', '1h', '4h', '12h', '1d'].map(i => [i, i])
)
/** Most candles Lighter returns in one request. */
const PAGE = 500

interface LtBook {
  symbol: string
  market_id: number
  market_type: string
  status: string
  supported_price_decimals: number
  supported_size_decimals: number
}
interface LtStat { symbol: string; last_trade_price: number; daily_price_change: number }
/** Zero values are left out of Lighter's candles. */
export interface LtCandle { t: number; o?: number; h?: number; l?: number; c?: number; v?: number }

/**
 * Lighter does not say which markets are company shares: the ones listed
 * here are (and their ETFs). Forex, metals, energy and indices are found by
 * name; everything else is crypto.
 */
const STOCKS = new Set([
  'AAPL', 'AMD', 'AMZN', 'ARM', 'ASELS', 'ASML', 'AVGO', 'BABA', 'BE', 'BMNR', 'CBRS', 'COIN', 'CRCL', 'CRWV', 'CXMT',
  'DELL', 'GEV', 'GME', 'GOOGL', 'HOOD', 'HYUNDAIUSD', 'IBM', 'INTC', 'IREN', 'KIOXIA', 'KORU', 'LITE', 'META', 'MRNA',
  'MRVL', 'MSFT', 'MSTR', 'MU', 'NBIS', 'NET', 'NFLX', 'NOW', 'NVDA', 'OPENAI', 'ANT', 'ORCL', 'PLTR', 'QCOM', 'RKLB',
  'SAMSUNGUSD', 'SHEIN', 'SKHY', 'SKHYNIXUSD', 'SMIC', 'SNDK', 'SOXL', 'SOXS', 'SPCX', 'STRC', 'TENCENT', 'TQQQ', 'TSLA',
  'TSM', 'TTWO', 'UNITREE', 'WDC', 'XIAOMI', 'ZHIPU', 'MINIMAX', 'AAOI', 'DRAM'
])

export function lighterMarket(b: LtBook): Market {
  const base = b.symbol
  const known = classify(base, STOCKS.has(base) ? 'stock' : 'crypto')
  const name = known.category === 'crypto' || known.name === base ? `${base} (perpetuo)` : known.name
  return {
    id: 'lt:' + base,
    source: 'lighter',
    symbol: String(b.market_id),
    ticker: base,
    name,
    category: known.category as Category,
    kind: 'perp',
    pricePrecision: b.supported_price_decimals,
    volumePrecision: b.supported_size_decimals,
    aliases: [base, ...(base.endsWith('USD') || known.category === 'fx' ? [] : [`${base}USD`]), ...(known.aliases ?? [])]
  }
}

export function toBar(c: LtCandle): KLineData {
  const close = c.c ?? 0
  return { timestamp: c.t, open: c.o ?? close, high: c.h ?? close, low: c.l ?? close, close, volume: c.v ?? 0 }
}

function candles(m: Market, res: string, start: number, end: number): Promise<{ c?: LtCandle[] }> {
  return fetchJson(`${REST}/candles?market_id=${m.symbol}&resolution=${res}&start_timestamp=${start}&end_timestamp=${end}&count_back=${PAGE}`)
}

export const lighter: Adapter = {
  id: 'lighter',
  label: 'Lighter',
  short: 'LT',
  intervals: INTERVAL,

  async loadMarkets() {
    const r = await fetchJson<{ order_books: LtBook[] }>(`${REST}/orderBooks`)
    return r.order_books.filter(b => b.status === 'active' && b.market_type === 'perp').map(lighterMarket)
  },

  async getBars(m: Market, tf: Timeframe, before: number | null, limit: number) {
    const res = INTERVAL[tf.id]
    let end = before !== null ? before - 1 : Date.now()
    let out: KLineData[] = []
    let empty = 0
    // Pages of 500, newest first, until `limit` candles or the start of the market.
    for (let i = 0; i < Math.ceil(limit / PAGE) + 1 && out.length < limit; i++) {
      const start = end - tf.ms * PAGE
      const rows = (await candles(m, res, start, end)).c ?? []
      const page = rows.map(toBar).filter(b => b.timestamp <= end && (out.length === 0 || b.timestamp < out[0].timestamp))
      if (page.length === 0) {
        // A long pause in trading: look one page further back before giving up.
        if (++empty > 1 || before === null) break
      } else {
        empty = 0
        out = page.concat(out)
      }
      end = start - 1
    }
    return out.slice(-limit)
  },

  subscribe(m: Market, tf: Timeframe, onBar: (bar: KLineData) => void) {
    const channel = `candle/${m.symbol}/${INTERVAL[tf.id]}`
    const reply = `candle:${m.symbol}:${INTERVAL[tf.id]}`
    const sock = new LiveSocket(
      WS,
      ws => ws.send(JSON.stringify({ type: 'subscribe', channel })),
      raw => {
        const msg = raw as { type?: string; channel?: string; candles?: LtCandle[] }
        if (msg.channel !== reply || !Array.isArray(msg.candles)) return
        for (const c of msg.candles) onBar(toBar(c))
      },
      // Lighter closes connections that say nothing for two minutes.
      { message: JSON.stringify({ type: 'ping' }), everyMs: 60_000 }
    )
    return () => sock.close()
  },

  async getTickers(ms: Market[]) {
    const wanted = new Set(ms.map(m => m.id))
    const r = await fetchJson<{ order_book_stats: LtStat[] }>(`${REST}/exchangeStats`)
    const map = new Map<string, Ticker>()
    for (const s of r.order_book_stats) {
      const id = 'lt:' + s.symbol
      if (!wanted.has(id)) continue
      map.set(id, { price: Number(s.last_trade_price), change: Number(s.daily_price_change) || 0 })
    }
    return map
  }
}
