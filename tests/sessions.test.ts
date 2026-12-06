import { describe, expect, it } from 'vitest'
import { DEFAULT_SESSIONS, normalizeTime, parseSessions, sessionSpans, zonedTime } from '../src/chart/sessions'

const iso = (t: number) => new Date(t).toISOString().slice(0, 16)

describe('sessions', () => {
  it('reads wall-clock time in each city, summer time included', () => {
    // London: GMT in winter, BST (UTC+1) in summer.
    expect(iso(zonedTime(2026, 1, 15, '08:00', 'Europe/London'))).toBe('2026-01-15T08:00')
    expect(iso(zonedTime(2026, 7, 15, '08:00', 'Europe/London'))).toBe('2026-07-15T07:00')
    // New York: UTC-5 in winter, UTC-4 in summer.
    expect(iso(zonedTime(2026, 1, 15, '08:00', 'America/New_York'))).toBe('2026-01-15T13:00')
    expect(iso(zonedTime(2026, 7, 15, '08:00', 'America/New_York'))).toBe('2026-07-15T12:00')
    // Tokyo has no summer time.
    expect(iso(zonedTime(2026, 7, 15, '09:00', 'Asia/Tokyo'))).toBe('2026-07-15T00:00')
  })

  it('lists the weekday sessions in a range', () => {
    // Wednesday 2026-12-02 to Monday 2026-12-07 (winter).
    const from = Date.UTC(2026, 11, 2, 0, 0)
    const to = Date.UTC(2026, 11, 7, 23, 59)
    const london = sessionSpans({ id: 'london', open: '08:00', close: '17:00' }, from, to).map(([a, b]) => `${iso(a)}–${iso(b).slice(11)}`)
    expect(london).toEqual([
      '2026-12-02T08:00–17:00',
      '2026-12-03T08:00–17:00',
      '2026-12-04T08:00–17:00',
      '2026-12-07T08:00–17:00'
    ])
  })

  it('a session that closes before it opens ends the next day', () => {
    const from = Date.UTC(2026, 11, 2, 0, 0)
    const spans = sessionSpans({ id: 'ny', open: '20:00', close: '00:00' }, from, from + 86_400_000)
    expect(spans.map(([a, b]) => `${iso(a)}–${iso(b)}`)).toContain('2026-12-02T01:00–2026-12-02T05:00')
  })

  it('keeps only valid saved values', () => {
    const s = parseSessions({ on: false, list: [{ id: 'ny', on: false, open: '09:30', close: '25:00', color: 'red' }, null] })
    expect(s.on).toBe(false)
    const ny = s.list.find(x => x.id === 'ny')!
    expect([ny.on, ny.open, ny.close, ny.color]).toEqual([false, '09:30', '17:00', '#ff9f1c'])
    expect(parseSessions('nonsense')).toEqual(DEFAULT_SESSIONS)
  })

  it('reads hours typed loosely', () => {
    expect(['9', '930', '9:30', '09.30', '23:59', '24:00', '9:75', 'x'].map(normalizeTime)).toEqual(['09:00', '09:30', '09:30', '09:30', '23:59', null, null, null])
  })
})
