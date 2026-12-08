import type { Chart } from 'klinecharts'
import type { Timeframe } from '../data/types'
import { t as tr } from '../i18n'
import { localHhmm, readSessions, sessionSpans, SESSION_INFO, type SessionSettings } from './sessions'
import { setVolumeRoom } from './volume'

/** Lane height, distance between lanes and space under the last one, in px. */
const LANE = 5
const PITCH = 9
const BELOW = 5
/** Room the lanes need at the bottom of the price pane. */
export const LANES_ROOM = 3 * PITCH + BELOW + 4
/** Up to 4H a session still spans a few candles; above it, every candle holds all three. */
const MAX_TF_MS = 4 * 3_600_000

interface Span {
  name: string
  color: string
  a: number
  b: number
  x1: number
  x2: number
  y: number
}

/**
 * Asia, London and New York as three thin lanes along the bottom of the
 * price pane, under the volume. Pointing at a lane shades that session over
 * the chart and says its hours in the person's own time.
 */
export class SessionLanes {
  private layer = document.createElement('div')
  private shade = document.createElement('div')
  private tip = document.createElement('div')
  private lanes = document.createElement('div')
  private drawn = ''
  private spans: Span[] = []
  private settings: SessionSettings = readSessions()
  private hover: Span | null = null

  constructor(private chart: Chart, private tf: () => Timeframe) {
    this.layer.className = 'session-layer'
    this.shade.className = 'session-shade'
    this.tip.className = 'session-tip'
    this.shade.hidden = this.tip.hidden = true
    this.layer.append(this.shade, this.lanes, this.tip)
    const dom = chart.getDom() ?? document.body
    dom.appendChild(this.layer)
    const redraw = () => this.update()
    for (const a of ['onZoom', 'onScroll', 'onVisibleRangeChange', 'onPaneDrag'] as const) chart.subscribeAction(a, redraw)
    new ResizeObserver(redraw).observe(dom)
    // The open session grows with time.
    window.setInterval(redraw, 5000)
    dom.addEventListener('pointermove', e => this.point(e))
    dom.addEventListener('pointerleave', () => this.setHover(null))
    this.apply()
  }

  /** Reads the saved settings again (after the panel changes them). */
  apply(): void {
    this.settings = readSessions()
    this.update()
  }

  private visible(): boolean {
    return this.settings.on && this.settings.list.some(s => s.on) && this.tf().ms <= MAX_TF_MS
  }

  update(): void {
    const show = this.visible()
    setVolumeRoom(this.chart, show ? LANES_ROOM : null)
    const pane = this.chart.getSize('candle_pane', 'main')
    const axis = this.chart.getSize('candle_pane', 'yAxis')
    const data = this.chart.getDataList()
    if (!show || !pane || !axis || data.length < 2) return this.clear()

    const tf = this.tf()
    const bar = this.chart.getBarSpace().bar
    const x0 = (this.chart.convertToPixel({ dataIndex: 0 }, { paneId: 'candle_pane' }) as { x?: number }).x
    if (x0 === undefined || !Number.isFinite(x0) || !bar) return this.clear()
    const ts = data.map(d => d.timestamp)
    // Fractional candle index of an instant: gaps (market closed) collapse.
    const index = (t: number): number => {
      if (t <= ts[0]) return (t - ts[0]) / tf.ms
      const last = ts.length - 1
      if (t >= ts[last]) return last + (t - ts[last]) / tf.ms
      let lo = 0
      let hi = last
      while (hi - lo > 1) {
        const mid = (lo + hi) >> 1
        if (ts[mid] <= t) lo = mid
        else hi = mid
      }
      return lo + Math.min(1, (t - ts[lo]) / tf.ms)
    }
    const xOf = (t: number) => x0 + (index(t) - 0.5) * bar
    // Instants at the edges of the pane, to ask only for the sessions in view.
    const timeAt = (x: number) => {
      const i = (x - x0) / bar + 0.5
      const k = Math.max(0, Math.min(ts.length - 1, Math.floor(i)))
      return ts[k] + (i - k) * tf.ms
    }
    const from = timeAt(0) - tf.ms
    const to = timeAt(pane.width) + tf.ms

    const bottom = pane.top + pane.height - BELOW
    this.spans = []
    // The names sit on the price scale: a patch of background hides the prices under them.
    const html: string[] = [`<b class="session-axis-bg" style="left:${axis.left + 1}px;top:${bottom - 3 * PITCH}px;width:${axis.width - 1}px;height:${3 * PITCH + BELOW}px"></b>`]
    this.settings.list.forEach((s, k) => {
      const y = bottom - (3 - k) * PITCH + (PITCH - LANE)
      if (!s.on) return
      const info = SESSION_INFO[s.id]
      html.push(`<span class="session-name" style="top:${y + LANE / 2}px;left:${axis.left + 5}px;color:${s.color}">${tr(info.short)}</span>`)
      for (const [a, b] of sessionSpans(s, from, to)) {
        const x1 = Math.max(0, xOf(a))
        const x2 = Math.min(pane.width, xOf(b))
        if (x2 - x1 < 1) continue
        this.spans.push({ name: tr(info.name), color: s.color, a, b, x1: pane.left + x1, x2: pane.left + x2, y })
        html.push(`<i class="session-lane" style="left:${pane.left + x1}px;top:${y}px;width:${x2 - x1}px;background:${s.color}"></i>`)
      }
    })
    const next = html.join('')
    if (next !== this.drawn) this.lanes.innerHTML = this.drawn = next
    if (this.hover) this.setHover(this.spans.find(s => s.a === this.hover?.a && s.name === this.hover.name) ?? null)
  }

  private clear(): void {
    this.spans = []
    if (this.drawn) this.lanes.innerHTML = this.drawn = ''
    this.setHover(null)
  }

  /** The lane under the pointer, if any (lanes are thin: a few px of slack). */
  private point(e: PointerEvent): void {
    if (!this.spans.length || e.pointerType === 'touch') return
    const r = this.layer.getBoundingClientRect()
    const x = e.clientX - r.left
    const y = e.clientY - r.top
    this.setHover(this.spans.find(s => x >= s.x1 && x <= s.x2 && y >= s.y - 2 && y <= s.y + LANE + 2) ?? null)
  }

  private setHover(s: Span | null): void {
    this.hover = s
    this.layer.classList.toggle('hovering', !!s)
    if (!s) {
      this.shade.hidden = this.tip.hidden = true
      return
    }
    const pane = this.chart.getSize('candle_pane', 'main')
    if (!pane) return
    Object.assign(this.shade.style, { left: `${s.x1}px`, width: `${s.x2 - s.x1}px`, top: `${pane.top}px`, height: `${s.y - pane.top - 2}px`, background: s.color })
    this.shade.hidden = false
    this.tip.textContent = `${s.name} · ${localHhmm(s.a)} – ${localHhmm(s.b)}`
    this.tip.style.color = s.color
    this.tip.style.top = `${s.y}px`
    this.tip.style.left = `${Math.max(pane.left + 4, Math.min((s.x1 + s.x2) / 2, pane.left + pane.width - 4))}px`
    this.tip.hidden = false
  }
}
