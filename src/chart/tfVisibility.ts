/**
 * A drawing can show on every timeframe (the default) or only on the one it
 * was set on, on that one and higher, or on that one and lower. Pure.
 */

export type TfShow = 'only' | 'up' | 'down'

export interface TfRule {
  /** Candle length of the timeframe the rule was set on, in ms. */
  ms: number
  /** Its name ("1H"), to say which one. */
  label: string
  show: TfShow
}

const SHOWS: TfShow[] = ['only', 'up', 'down']

export function parseTfRule(raw: unknown): TfRule | null {
  if (!raw || typeof raw !== 'object') return null
  const r = raw as Record<string, unknown>
  if (typeof r.ms !== 'number' || !(r.ms > 0) || !SHOWS.includes(r.show as TfShow)) return null
  return { ms: r.ms, label: typeof r.label === 'string' ? r.label.slice(0, 12) : '', show: r.show as TfShow }
}

/** Whether a drawing with this rule shows on a timeframe of `ms`. */
export function tfAllows(rule: TfRule | null | undefined, ms: number | null): boolean {
  if (!rule || ms === null) return true
  if (rule.show === 'only') return ms === rule.ms
  if (rule.show === 'up') return ms >= rule.ms
  return ms <= rule.ms
}
