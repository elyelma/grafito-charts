import type { KLineData, PeriodType } from 'klinecharts'
import type { Timeframe } from './types'
import { lang, t as tr } from '../i18n'

/**
 * Timeframes are written `<n><unit>`: m = minutes, h = hours, d = days,
 * w = weeks, M = months ("2m", "7h", "1d", "1w", "3M").
 */
export type TfUnit = 'm' | 'h' | 'd' | 'w' | 'M'

const MIN = 60_000
const HOUR = 60 * MIN
const DAY = 24 * HOUR
const WEEK = 7 * DAY

const UNIT: Record<TfUnit, { ms: number; period: PeriodType; label: string; one: string; many: string; max: number }> = {
  m: { ms: MIN, period: 'minute', label: 'm', one: tr('{n} minuto'), many: tr('{n} minutos'), max: 720 },
  h: { ms: HOUR, period: 'hour', label: 'H', one: tr('{n} hora'), many: tr('{n} horas'), max: 168 },
  d: { ms: DAY, period: 'day', label: 'D', one: tr('{n} día'), many: tr('{n} días'), max: 365 },
  // Weeks: S (semana) in Spanish and Portuguese, W elsewhere; both are understood when typed.
  w: { ms: WEEK, period: 'week', label: lang === 'es' || lang === 'pt' ? 'S' : 'W', one: tr('{n} semana'), many: tr('{n} semanas'), max: 52 },
  M: { ms: 30 * DAY, period: 'month', label: 'M', one: tr('{n} mes'), many: tr('{n} meses'), max: 12 }
}

export const UNIT_ORDER: TfUnit[] = ['m', 'h', 'd', 'w', 'M']
export const UNIT_TITLE: Record<TfUnit, string> = { m: tr('Minutos'), h: tr('Horas'), d: tr('Días'), w: tr('Semanas'), M: tr('Meses') }

export interface TfParts {
  n: number
  unit: TfUnit
}

export function partsOf(tf: Timeframe): TfParts {
  return { n: Number(tf.id.slice(0, -1)), unit: tf.id.slice(-1) as TfUnit }
}

export function makeTimeframe(n: number, unit: TfUnit): Timeframe {
  // 60m → 1H, 24H → 1D, 7D → 1S: one name for the same candle.
  if (unit === 'm' && n % 60 === 0) return makeTimeframe(n / 60, 'h')
  if (unit === 'h' && n % 24 === 0) return makeTimeframe(n / 24, 'd')
  if (unit === 'd' && n % 7 === 0) return makeTimeframe(n / 7, 'w')
  const u = UNIT[unit]
  return { id: `${n}${unit}`, label: `${n}${u.label}`, ms: n * u.ms, period: { type: u.period, span: n } }
}

/** "2 minutos", "1 hora"… */
export function longName(tf: Timeframe): string {
  const { n, unit } = partsOf(tf)
  return (n === 1 ? UNIT[unit].one : UNIT[unit].many).replace('{n}', String(n))
}

// Bare "m" / "M" are case-sensitive (minutes / months); whole words are not.
const WORDS: Array<[RegExp, TfUnit]> = [
  [/^m$/, 'm'],
  [/^M$/, 'M'],
  [/^(min|mins|minuto|minutos)$/i, 'm'],
  [/^(h|hr|hrs|hora|horas)$/i, 'h'],
  [/^(d|dia|dias|día|días)$/i, 'd'],
  [/^(s|w|sem|semana|semanas|week|weeks|wk)$/i, 'w'],
  [/^(mes|meses|mo|month|months)$/i, 'M'],
  [/^(minute|minutes)$/i, 'm'],
  [/^(hour|hours)$/i, 'h'],
  [/^(day|days)$/i, 'd']
]

/**
 * Reads what a person types: "2m", "m2", "7H", "H7", "2 días", "1S", "3M".
 * Lowercase "m" is minutes, uppercase "M" is months.
 */
export function parseTimeframe(text: string): Timeframe | { error: string } {
  const s = text.trim().replace(/\s+/g, '')
  const m = /^(\d+)([a-zA-Záí]+)$/.exec(s) ?? /^([a-zA-Záí]+)(\d+)$/.exec(s)
  if (!m) return { error: tr('Escribe un número y una unidad, por ejemplo 2m, 7H, 2D, 1S o 3M.') }
  const [num, word] = /^\d/.test(m[1]) ? [m[1], m[2]] : [m[2], m[1]]
  const n = Number(num)
  const unit = WORDS.find(([re]) => re.test(word))?.[1]
  if (!unit) return { error: tr('No conozco la unidad "{word}". Usa m, H, D, S o M.', { word }) }
  if (n < 1) return { error: tr('El número tiene que ser 1 o más.') }
  if (n > UNIT[unit].max) return { error: tr('Máximo {max}.', { max: UNIT[unit].many.replace('{n}', String(UNIT[unit].max)) }) }
  return makeTimeframe(n, unit)
}

export function timeframeById(id: string | null | undefined): Timeframe {
  const m = /^([1-9]\d*)([mhdwM])$/.exec(id ?? '')
  if (!m) return makeTimeframe(1, 'h')
  const unit = m[2] as TfUnit
  return makeTimeframe(Math.min(Number(m[1]), UNIT[unit].max), unit)
}

// ---------------------------------------------------------------------------
// Building candles the exchange does not offer from smaller ones
// ---------------------------------------------------------------------------

const MONDAY = 4 * DAY // 1970-01-05 was a Monday

/** Start of the candle of `tf` that contains `ts`. */
export function bucketStart(tf: Timeframe, ts: number): number {
  const { n, unit } = partsOf(tf)
  if (unit === 'w') return Math.floor((ts - MONDAY) / (n * WEEK)) * n * WEEK + MONDAY
  if (unit === 'M') {
    const d = new Date(ts)
    const idx = Math.floor((d.getUTCFullYear() * 12 + d.getUTCMonth()) / n) * n
    return Date.UTC(Math.floor(idx / 12), idx % 12, 1)
  }
  return Math.floor(ts / tf.ms) * tf.ms
}

/** When the candle of `tf` that starts at `start` closes. */
export function candleEnd(tf: Timeframe, start: number): number {
  const { n, unit } = partsOf(tf)
  if (unit === 'M') {
    const d = new Date(start)
    return Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + n, 1)
  }
  return start + tf.ms
}

/**
 * Time left on a candle, short: "0:42", "14:05", "3:59:12", "2d 07h".
 * Under an hour mm:ss, under a day h:mm:ss, else days and hours.
 */
export function formatCountdown(ms: number): string {
  const s = Math.max(0, Math.floor(ms / 1000))
  const pad = (x: number) => String(x).padStart(2, '0')
  const d = Math.floor(s / 86400)
  const h = Math.floor((s % 86400) / 3600)
  const m = Math.floor((s % 3600) / 60)
  const sec = s % 60
  if (d > 0) return `${d}d ${pad(h)}h`
  if (h > 0) return `${h}:${pad(m)}:${pad(sec)}`
  return `${m}:${pad(sec)}`
}

/**
 * The largest timeframe the exchange offers that fits a whole number of
 * times into `tf` and starts on the same boundaries.
 */
export function baseFor(tf: Timeframe, native: string[]): Timeframe | null {
  const { unit } = partsOf(tf)
  if (unit === 'w') return native.includes('1w') ? makeTimeframe(1, 'w') : native.includes('1d') ? makeTimeframe(1, 'd') : null
  if (unit === 'M') return native.includes('1M') ? makeTimeframe(1, 'M') : native.includes('1d') ? makeTimeframe(1, 'd') : null
  const fits = native
    .map(id => timeframeById(id))
    .filter(b => partsOf(b).unit !== 'w' && partsOf(b).unit !== 'M' && b.ms < tf.ms && tf.ms % b.ms === 0)
    .sort((a, b) => b.ms - a.ms)
  return fits[0] ?? null
}

/** Merges ascending base candles into candles of `tf`. */
export function aggregate(tf: Timeframe, bars: KLineData[]): KLineData[] {
  const out: KLineData[] = []
  let cur: KLineData | null = null
  for (const b of bars) {
    const start = bucketStart(tf, b.timestamp)
    if (!cur || cur.timestamp !== start) {
      cur = { ...b, timestamp: start }
      out.push(cur)
      continue
    }
    cur.high = Math.max(cur.high, b.high)
    cur.low = Math.min(cur.low, b.low)
    cur.close = b.close
    cur.volume = (cur.volume ?? 0) + (b.volume ?? 0)
    if (b.turnover !== undefined) cur.turnover = (cur.turnover ?? 0) + b.turnover
  }
  return out
}

/** Every timeframe offered in the picker before the person adds their own. */
export const PRESETS: string[] = [
  '1m', '2m', '3m', '5m', '10m', '15m', '30m', '45m',
  '1h', '2h', '3h', '4h', '6h', '8h', '12h',
  '1d', '2d', '3d',
  '1w', '2w',
  '1M', '3M'
]

export const DEFAULT_TF_FAVORITES = ['1m', '5m', '15m', '1h', '4h', '1d', '1w']
