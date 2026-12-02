import type { Chart } from 'klinecharts'
import type { AlertCenter } from '../alerts/center'
import type { Market } from '../data/types'
import { t as tr } from '../i18n'
import { icon } from '../ui/icons'
import { formatPrice } from '../ui/watchlist'
import { priceAxisId } from './volume'

/**
 * The alerts of the market on screen, drawn over the chart: a bell tag on the
 * price scale at each level, and a thin dashed line for alerts typed by hand
 * (alerts on a drawing already have their line).
 */
export class AlertMarks {
  private layer = document.createElement('div')
  private drawn = ''

  constructor(private chart: Chart, private center: AlertCenter, private market: () => Market) {
    this.layer.className = 'alert-marks'
    ;(chart.getDom() ?? document.body).appendChild(this.layer)
    const redraw = () => this.update()
    for (const a of ['onZoom', 'onScroll', 'onVisibleRangeChange', 'onPaneDrag', 'onCrosshairChange'] as const) chart.subscribeAction(a, redraw)
    center.onChange(redraw)
    new ResizeObserver(redraw).observe(this.layer.parentElement as HTMLElement)
    // The price scale also moves with new candles.
    window.setInterval(redraw, 1000)
  }

  update(): void {
    const m = this.market()
    const alerts = this.center.forMarket(m.id).filter(a => a.active)
    const axis = this.chart.getSize('candle_pane', 'yAxis')
    const pane = this.chart.getSize('candle_pane', 'main')
    const data = this.chart.getDataList()
    const last = data[data.length - 1]
    if (!alerts.length || !axis || !pane || !last) {
      if (this.drawn) this.layer.innerHTML = this.drawn = ''
      return
    }
    const yAxisId = priceAxisId(this.chart)
    const html: string[] = []
    for (const a of alerts) {
      const y = (this.chart.convertToPixel({ timestamp: last.timestamp, value: a.price }, { paneId: 'candle_pane', yAxisId }) as { y?: number }).y
      if (y === undefined || !Number.isFinite(y) || y < 0 || y > pane.height) continue
      const top = pane.top + y
      if (!a.drawing) html.push(`<div class="alert-line" style="top:${top}px;left:${pane.left}px;width:${pane.width}px"></div>`)
      html.push(`<div class="alert-tag" style="top:${top}px;left:${axis.left + axis.width}px;min-width:${axis.width}px" title="${escapeAttr(a.message || tr('Alerta'))}">${icon('bell', 11)}<span>${formatPrice(a.price, m.pricePrecision)}</span></div>`)
    }
    const next = html.join('')
    if (next !== this.drawn) this.layer.innerHTML = this.drawn = next
  }
}

function escapeAttr(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;')
}
