/**
 * Trading sessions (Asia, London, New York): when each one opens and closes,
 * in the local time of its city, so summer time moves them on its own.
 * Pure: the lanes under the volume draw from this.
 */

export type SessionId = 'asia' | 'london' | 'ny'

export interface Session {
  id: SessionId
  on: boolean
  /** "HH:MM" in the city's time */
  open: string
  close: string
  color: string
}

export interface SessionSettings {
  on: boolean
  list: Session[]
}

/** City of each session: its hours are read in this zone. Names are Spanish keys for tr(). */
export const SESSION_INFO: Record<SessionId, { name: string; short: string; tz: string; city: string }> = {
  asia: { name: 'Asia', short: 'Asia', tz: 'Asia/Tokyo', city: 'Tokio' },
  london: { name: 'Londres', short: 'Londres', tz: 'Europe/London', city: 'Londres' },
  ny: { name: 'Nueva York', short: 'NY', tz: 'America/New_York', city: 'Nueva York' }
}

export const DEFAULT_SESSIONS: SessionSettings = {
  on: true,
  list: [
    { id: 'asia', on: true, open: '09:00', close: '18:00', color: '#8b7cf6' },
    { id: 'london', on: true, open: '08:00', close: '17:00', color: '#3d9cff' },
    { id: 'ny', on: true, open: '08:00', close: '17:00', color: '#ff9f1c' }
  ]
}

const KEY = 'chartit:sessions'
const HHMM = /^([01]\d|2[0-3]):([0-5]\d)$/
const HEX = /^#[0-9a-f]{6}$/i
const DAY = 86_400_000

export function parseSessions(raw: unknown): SessionSettings {
  const r = (raw && typeof raw === 'object' ? raw : {}) as { on?: unknown; list?: unknown }
  const saved = Array.isArray(r.list) ? (r.list as Array<Record<string, unknown>>) : []
  return {
    on: typeof r.on === 'boolean' ? r.on : DEFAULT_SESSIONS.on,
    list: DEFAULT_SESSIONS.list.map(d => {
      const s = saved.find(x => x && x.id === d.id) ?? {}
      return {
        id: d.id,
        on: typeof s.on === 'boolean' ? s.on : d.on,
        open: typeof s.open === 'string' && HHMM.test(s.open) ? s.open : d.open,
        close: typeof s.close === 'string' && HHMM.test(s.close) ? s.close : d.close,
        color: typeof s.color === 'string' && HEX.test(s.color) ? s.color.toLowerCase() : d.color
      }
    })
  }
}

export function readSessions(): SessionSettings {
  try {
    return parseSessions(JSON.parse(localStorage.getItem(KEY) ?? 'null'))
  } catch {
    return parseSessions(null)
  }
}

export function saveSessions(s: SessionSettings): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(s))
  } catch {
    /* full: it still applies for this visit */
  }
}

const formats = new Map<string, Intl.DateTimeFormat>()
function parts(t: number, tz: string): { y: number; m: number; d: number; h: number; min: number; wd: number } {
  let f = formats.get(tz)
  if (!f) {
    f = new Intl.DateTimeFormat('en-US', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', weekday: 'short' })
    formats.set(tz, f)
  }
  const o: Record<string, string> = {}
  for (const p of f.formatToParts(t)) o[p.type] = p.value
  return { y: +o.year, m: +o.month, d: +o.day, h: +o.hour % 24, min: +o.minute, wd: ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].indexOf(o.weekday) }
}

/** Offset of a zone from UTC at instant `t`, in ms. */
function offset(t: number, tz: string): number {
  const p = parts(t, tz)
  return Date.UTC(p.y, p.m - 1, p.d, p.h, p.min) - Math.floor(t / 60_000) * 60_000
}

/** The instant a wall-clock time happens in a zone. */
export function zonedTime(y: number, m: number, d: number, hhmm: string, tz: string): number {
  const [h, min] = hhmm.split(':').map(Number)
  const guess = Date.UTC(y, m - 1, d, h, min)
  const first = guess - offset(guess, tz)
  // Near a summer-time change the offset at the answer may differ from the guess's.
  return guess - offset(first, tz)
}

/**
 * Every [open, close) of a session that touches [from, to], in ms. Sessions
 * open on weekdays of their city; one that closes before it opens ends the
 * next day.
 */
export function sessionSpans(s: Pick<Session, 'id' | 'open' | 'close'>, from: number, to: number): Array<[number, number]> {
  const tz = SESSION_INFO[s.id].tz
  const out: Array<[number, number]> = []
  const start = parts(from - DAY, tz)
  for (let i = 0; ; i++) {
    const day = new Date(Date.UTC(start.y, start.m - 1, start.d + i))
    const [y, m, d] = [day.getUTCFullYear(), day.getUTCMonth() + 1, day.getUTCDate()]
    const wd = day.getUTCDay()
    const a = zonedTime(y, m, d, s.open, tz)
    if (a > to) break
    if (wd === 0 || wd === 6) continue
    let b = zonedTime(y, m, d, s.close, tz)
    if (b <= a) b = zonedTime(day.getUTCFullYear(), m, d + 1, s.close, tz)
    if (b >= from) out.push([a, b])
    if (i > 400) break
  }
  return out
}

/** "HH:MM" of an instant in the person's own time. */
export function localHhmm(t: number): string {
  const d = new Date(t)
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`
}

/** "9", "930", "9:30", "09.30" → "09:30"; anything else → null. */
export function normalizeTime(raw: string): string | null {
  const t = raw.trim().replace('.', ':')
  const m = /^(\d{1,2})(?::?(\d{2}))?$/.exec(t)
  if (!m) return null
  const h = Number(m[1])
  const min = Number(m[2] ?? '0')
  if (h > 23 || min > 59) return null
  return `${String(h).padStart(2, '0')}:${String(min).padStart(2, '0')}`
}
