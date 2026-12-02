import type { KLineData } from 'klinecharts'
import { subscribeBars } from '../data/bars'
import { quietly } from '../data/util'
import { timeframeById } from '../data/timeframes'
import type { Market } from '../data/types'
import { moveOf, parseAlerts, shouldFire, syncWithDrawings, type Alert, type AlertHit, type Move, type Seen } from './logic'

const KEY = 'chartit:alerts'
const HITS_KEY = 'chartit:alert-hits'
const HITS_MAX = 30

/**
 * Keeps the alerts, listens to the 1-minute candles of every market that has
 * an active one, and fires them. Works while Grafito is open in any tab, even
 * in the background: the exchanges' websockets keep sending.
 */
export class AlertCenter {
  alerts: Alert[] = []
  hits: AlertHit[] = []
  private feeds = new Map<string, { stop: () => void; seen?: Seen }>()
  private listeners = new Set<() => void>()

  constructor(private onFire: (a: Alert, hit: AlertHit, move: Move) => void) {
    this.load()
    // Another Grafito tab changed the alerts: take its list.
    window.addEventListener('storage', e => {
      if (e.key !== KEY && e.key !== HITS_KEY) return
      this.load()
      this.changed(false)
    })
  }

  /** Called whenever the list changes. */
  onChange(fn: () => void): void {
    this.listeners.add(fn)
  }

  forMarket(id: string): Alert[] {
    return this.alerts.filter(a => a.market.id === id)
  }

  forDrawing(key: string, uid: string): Alert | undefined {
    return this.alerts.find(a => a.drawing?.key === key && a.drawing.uid === uid)
  }

  add(a: Omit<Alert, 'id' | 'created' | 'active'>): Alert {
    const alert: Alert = { ...a, id: Math.random().toString(36).slice(2, 10), created: Date.now(), active: true }
    this.alerts = [...this.alerts, alert]
    this.changed()
    return alert
  }

  update(id: string, patch: Partial<Alert>): void {
    this.alerts = this.alerts.map(a => (a.id === id ? { ...a, ...patch } : a))
    this.changed()
  }

  remove(id: string): void {
    this.alerts = this.alerts.filter(a => a.id !== id)
    this.changed()
  }

  clearHits(): void {
    this.hits = []
    this.changed()
  }

  /** The drawings of list `key` changed: alerts on them follow. */
  syncDrawings(key: string, levels: Map<string, number>): void {
    const next = syncWithDrawings(this.alerts, key, levels)
    if (!next) return
    this.alerts = next
    this.changed()
  }

  private load(): void {
    try {
      this.alerts = parseAlerts(JSON.parse(localStorage.getItem(KEY) ?? '[]'))
      const hits = JSON.parse(localStorage.getItem(HITS_KEY) ?? '[]') as AlertHit[]
      this.hits = Array.isArray(hits) ? hits.filter(h => h && typeof h.ticker === 'string' && Number.isFinite(h.at)).slice(0, HITS_MAX) : []
    } catch {
      this.alerts = []
      this.hits = []
    }
  }

  private changed(save = true): void {
    if (save) {
      try {
        localStorage.setItem(KEY, JSON.stringify(this.alerts))
        localStorage.setItem(HITS_KEY, JSON.stringify(this.hits))
      } catch {
        /* full or private mode: the alerts last while the page is open */
      }
    }
    this.watch()
    for (const fn of this.listeners) fn()
  }

  /** One live feed per market with an active alert; none for the rest. */
  watch(): void {
    const wanted = new Map<string, Market>()
    for (const a of this.alerts) if (a.active) wanted.set(a.market.id, a.market)
    for (const [id, f] of this.feeds) {
      if (wanted.has(id)) continue
      f.stop()
      this.feeds.delete(id)
    }
    for (const [id, m] of wanted) {
      if (this.feeds.has(id)) continue
      const feed: { stop: () => void; seen?: Seen } = { stop: () => {} }
      this.feeds.set(id, feed)
      try {
        feed.stop = quietly(() => subscribeBars(m, timeframeById('1m'), bar => this.onBar(id, bar)))
      } catch {
        this.feeds.delete(id)
      }
    }
  }

  private onBar(marketId: string, bar: KLineData): void {
    const feed = this.feeds.get(marketId)
    if (!feed) return
    const { move, seen } = moveOf(feed.seen, bar)
    feed.seen = seen
    if (!move) return
    const now = Date.now()
    let fired = false
    for (const a of this.alerts) {
      if (a.market.id !== marketId || !shouldFire(a, move, now)) continue
      fired = true
      const hit: AlertHit = { alertId: a.id, ticker: a.market.ticker, price: a.price, condition: a.condition, at: now, last: move.last }
      this.hits = [hit, ...this.hits].slice(0, HITS_MAX)
      a.fired = now
      if (a.repeat === 'once') a.active = false
      this.onFire(a, hit, move)
    }
    if (fired) {
      this.alerts = [...this.alerts]
      this.changed()
    }
  }
}
