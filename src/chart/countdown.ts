import type { Chart, KLineData } from 'klinecharts'
import type { Timeframe } from '../data/types'
import { bucketStart, candleEnd, formatCountdown } from '../data/timeframes'
import { t as tr } from '../i18n'
import { priceAxisId } from './volume'

/**
 * Time left on the open candle, shown on the price scale right under the
 * last price. Hidden in a replay (no candle is open there) and when the last
 * candle is not the current one (market closed, no data yet).
 */
export class CandleCountdown {
  private el = document.createElement('div')

  constructor(
    private chart: Chart,
    private host: { tf: () => Timeframe; live: () => boolean }
  ) {
    this.el.className = 'candle-countdown'
    this.el.hidden = true
    this.el.title = tr('Tiempo para que cierre la vela')
    ;(chart.getDom() ?? document.body).appendChild(this.el)
    window.setInterval(() => this.update(), 1000)
    const place = () => this.update()
    for (const a of ['onZoom', 'onScroll', 'onVisibleRangeChange', 'onPaneDrag', 'onCrosshairChange'] as const) chart.subscribeAction(a, place)
    new ResizeObserver(place).observe(this.el.parentElement as HTMLElement)
  }

  /** Text and place; cheap enough to run every second and on every scroll. */
  update(): void {
    const data = this.chart.getDataList()
    const bar: KLineData | undefined = data[data.length - 1]
    const tf = this.host.tf()
    const now = Date.now()
    const open = bucketStart(tf, now)
    // The open candle, or the one before while the new one has no trade yet.
    const current = bar && (bar.timestamp === open || bar.timestamp === bucketStart(tf, open - 1))
    if (!this.host.live() || !bar || !current) return this.hide()

    const axis = this.chart.getSize('candle_pane', 'yAxis')
    const pane = this.chart.getSize('candle_pane', 'main')
    const y = (this.chart.convertToPixel({ timestamp: bar.timestamp, value: bar.close }, { paneId: 'candle_pane', yAxisId: priceAxisId(this.chart) }) as { y?: number }).y
    if (!axis || !pane || y === undefined || !Number.isFinite(y)) return this.hide()

    this.el.textContent = formatCountdown(candleEnd(tf, open) - now)
    this.el.classList.toggle('up', bar.close > bar.open)
    this.el.classList.toggle('down', bar.close < bar.open)
    // Right under the last-price label (about 22px tall, centred on the price).
    const top = pane.top + y + 12
    if (top < pane.top || top > pane.top + pane.height - 16) return this.hide()
    this.el.style.left = `${axis.left}px`
    this.el.style.width = `${axis.width}px`
    this.el.style.top = `${top}px`
    this.el.hidden = false
  }

  private hide(): void {
    this.el.hidden = true
  }
}
