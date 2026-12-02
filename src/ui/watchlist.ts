import { adapterOf } from '../data/registry'
import type { Market, Ticker } from '../data/types'
import { icon } from './icons'
import { marketName, t as tr } from '../i18n'

const KEY = 'chartit:watchlist'
// Hyperliquid first: it answers from every region (Binance and Bybit block some).
const DEFAULT = [
  'hl:BTC', 'hl:ETH', 'hl:SOL', 'hl:XRP', 'hl:HYPE',
  'hl:xyz:XYZ100', 'hl:xyz:SP500', 'hl:xyz:GOLD', 'hl:xyz:SILVER', 'hl:xyz:CL', 'hl:xyz:EUR', 'bn:BTCUSDT'
]

/**
 * The saved order after the person rearranged what is on screen (`shown`).
 * Ids not on screen (a source that did not load) keep their places.
 */
export function reorder(ids: string[], shown: string[]): string[] {
  const set = new Set(shown)
  const next = [...shown]
  return ids.map(id => (set.has(id) ? next.shift() ?? id : id))
}

export function formatPrice(v: number, precision: number): string {
  return v.toLocaleString('en-US', { minimumFractionDigits: precision, maximumFractionDigits: precision })
}

export class Watchlist {
  ids: string[]
  private byId = new Map<string, Market>()
  private tickers = new Map<string, Ticker>()
  private currentId = ''
  private body = document.getElementById('wlBody') as HTMLElement
  /** A row being dragged to a new place; renders wait until it is dropped. */
  private drag: { row: HTMLElement; startY: number; moved: boolean; id: number } | null = null
  private renderPending = false
  private justDragged = false

  constructor(private onPick: (m: Market) => void, private onChange: () => void) {
    let saved: unknown = null
    try {
      saved = JSON.parse(localStorage.getItem(KEY) ?? 'null')
    } catch {
      /* corrupted: defaults */
    }
    this.ids = Array.isArray(saved) ? saved.filter((x): x is string => typeof x === 'string') : [...DEFAULT]
  }

  setMarkets(ms: Market[]): void {
    this.byId = new Map(ms.map(m => [m.id, m]))
    this.render()
  }

  markets(): Market[] {
    return this.ids.map(id => this.byId.get(id)).filter((m): m is Market => !!m)
  }

  has(id: string): boolean {
    return this.ids.includes(id)
  }

  toggle(m: Market): void {
    this.byId.set(m.id, m)
    this.ids = this.has(m.id) ? this.ids.filter(x => x !== m.id) : [...this.ids, m.id]
    localStorage.setItem(KEY, JSON.stringify(this.ids))
    this.render()
    this.onChange()
  }

  setCurrent(id: string): void {
    this.currentId = id
    this.body.querySelectorAll<HTMLElement>('.wl-row').forEach(r => r.classList.toggle('on', r.dataset.id === id))
  }

  setTickers(t: Map<string, Ticker>): void {
    t.forEach((v, k) => this.tickers.set(k, v))
    this.render()
  }

  // ------------------------------------------------------------ reorder --

  /** Press on a row (or its grip, on touch screens) and move it up or down. */
  private startDrag(e: PointerEvent, row: HTMLElement, fromGrip: boolean): void {
    if (e.button !== 0 || this.drag) return
    // On touch screens a finger on the row scrolls the list; the grip drags.
    if (e.pointerType === 'touch' && !fromGrip) return
    if ((e.target as HTMLElement).closest('.wl-x')) return
    this.drag = { row, startY: e.clientY, moved: false, id: e.pointerId }
    if (fromGrip) e.preventDefault()
    const move = (ev: PointerEvent) => {
      const d = this.drag
      if (!d || ev.pointerId !== d.id) return
      if (!d.moved) {
        if (Math.abs(ev.clientY - d.startY) < 5) return
        d.moved = true
        d.row.classList.add('dragging')
        this.body.classList.add('sorting')
        try {
          d.row.setPointerCapture(ev.pointerId)
        } catch {
          /* pointer already gone */
        }
      }
      ev.preventDefault()
      this.placeAt(d.row, ev.clientY)
      // Near the top or bottom edge, the list scrolls by itself.
      const r = this.body.getBoundingClientRect()
      if (ev.clientY < r.top + 28) this.body.scrollTop -= 10
      else if (ev.clientY > r.bottom - 28) this.body.scrollTop += 10
    }
    const end = (ev: PointerEvent) => {
      const d = this.drag
      if (!d || ev.pointerId !== d.id) return
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', end)
      window.removeEventListener('pointercancel', end)
      this.drag = null
      d.row.classList.remove('dragging')
      this.body.classList.remove('sorting')
      if (d.moved) {
        this.justDragged = true
        setTimeout(() => (this.justDragged = false), 0)
        const shown = [...this.body.querySelectorAll<HTMLElement>('.wl-row')].map(r => r.dataset.id as string)
        const next = reorder(this.ids, shown)
        if (next.join() !== this.ids.join()) {
          this.ids = next
          localStorage.setItem(KEY, JSON.stringify(this.ids))
          this.onChange()
        }
      }
      if (this.renderPending) this.render()
    }
    window.addEventListener('pointermove', move, { passive: false })
    window.addEventListener('pointerup', end)
    window.addEventListener('pointercancel', end)
  }

  /** Moves the dragged row to where the pointer is among the others. */
  private placeAt(row: HTMLElement, y: number): void {
    const others = [...this.body.querySelectorAll<HTMLElement>('.wl-row')].filter(r => r !== row)
    const before = others.find(r => {
      const b = r.getBoundingClientRect()
      return y < b.top + b.height / 2
    })
    if (before) {
      if (row.nextElementSibling !== before) this.body.insertBefore(row, before)
    } else if (others.length && this.body.lastElementChild !== row) {
      this.body.appendChild(row)
    }
  }

  private render(): void {
    if (this.drag) {
      this.renderPending = true
      return
    }
    this.renderPending = false
    this.body.innerHTML = ''
    const ms = this.markets()
    const count = document.getElementById('wlCount')
    if (count) count.textContent = ms.length ? String(ms.length) : ''
    if (ms.length === 0) {
      const d = document.createElement('div')
      d.className = 'wl-empty'
      d.textContent = this.byId.size === 0 ? tr('Cargando mercados…') : tr('Tu lista está vacía. Abre un símbolo y pulsa la estrella para añadirlo.')
      this.body.appendChild(d)
      return
    }
    for (const m of ms) {
      const t = this.tickers.get(m.id)
      const row = document.createElement('div')
      row.className = 'wl-row' + (m.id === this.currentId ? ' on' : '')
      row.dataset.id = m.id
      row.innerHTML = `
        <div class="wl-ticker"></div>
        <div class="wl-price">${t ? formatPrice(t.price, m.pricePrecision) : '—'}</div>
        <div class="wl-name"></div>
        <div class="wl-chg ${t ? (t.change >= 0 ? 'up' : 'down') : ''}">${t ? `${t.change >= 0 ? '+' : ''}${t.change.toFixed(2)}%` : ''}</div>
        <button class="wl-x" title="${tr('Quitar de la lista')}">${icon('close', 12)}</button>
        <span class="wl-grip" title="${tr('Arrastra para ordenar')}">${icon('grip', 14)}</span>`
      const tick = row.querySelector('.wl-ticker') as HTMLElement
      tick.textContent = m.ticker
      const src = document.createElement('small')
      src.textContent = adapterOf(m.source).short
      tick.appendChild(src)
      ;(row.querySelector('.wl-name') as HTMLElement).textContent = marketName(m.name)
      row.onclick = () => {
        if (!this.justDragged) this.onPick(m)
      }
      row.addEventListener('pointerdown', e => this.startDrag(e, row, false))
      ;(row.querySelector('.wl-grip') as HTMLElement).addEventListener('pointerdown', e => {
        e.stopPropagation()
        this.startDrag(e, row, true)
      })
      ;(row.querySelector('.wl-x') as HTMLElement).onclick = e => {
        e.stopPropagation()
        this.toggle(m)
      }
      this.body.appendChild(row)
    }
  }
}
