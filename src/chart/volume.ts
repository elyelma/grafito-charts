import { registerIndicator, type Chart } from 'klinecharts'
import { alpha } from './theme'
import { currentLook, markColor } from './look'
import { t as tr } from '../i18n'

/**
 * Volume drawn inside the price pane: quiet bars along the bottom with their
 * own scale, while the candles keep the space above them.
 */

const NAME = 'CI_VOL'
const AXIS = 'ci_vol_axis'
/** Share of the pane height the tallest volume bar may use. */
const VOLUME_SHARE = 0.18
/** Price-axis padding (fraction of the candle range) with and without volume. */
const PRICE_GAP_WITH = { top: 0.1, bottom: 0.3 }
const PRICE_GAP_WITHOUT = { top: 0.1, bottom: 0.08 }

interface Vol {
  volume: number
  dir: 1 | 0 | -1
}

registerIndicator<Vol>({
  name: NAME,
  shortName: tr('Vol'),
  minValue: 0,
  precision: 0,
  shouldFormatBigNumber: true,
  figures: [
    {
      key: 'volume',
      title: '',
      type: 'bar',
      baseValue: 0,
      styles: ({ data }) => {
        const d = data.current?.dir ?? 0
        const l = currentLook()
        return { color: d > 0 ? alpha(markColor(l, 'up'), 0.3) : d < 0 ? alpha(markColor(l, 'down'), 0.3) : 'rgba(138,147,166,0.3)' }
      }
    }
  ],
  calc: list => list.map(k => ({ volume: k.volume ?? 0, dir: k.close > k.open ? 1 : k.close < k.open ? -1 : 0 })),
  // The candle legend already shows the volume: no second legend line.
  createTooltipDataSource: () => ({ name: '', calcParamsText: '', features: [], legends: [] })
})

export type PriceScale = 'normal' | 'logarithm' | 'percentage'

let volumeOn = false
let scale: PriceScale = 'normal'
/** Px kept free at the bottom of the price pane (the session lanes), or none. */
let room: number | null = null

export function priceAxisId(chart: Chart): string | undefined {
  return chart.getYAxes({ paneId: 'candle_pane' }).find(a => a.id !== AXIS)?.id
}

/** Scale type and padding of the price axis; the padding leaves room for the volume. */
function applyPriceAxis(chart: Chart): void {
  const id = priceAxisId(chart)
  // Without volume the candles stop above the lanes; with it the volume does.
  const gap = volumeOn ? PRICE_GAP_WITH : room ? { top: PRICE_GAP_WITHOUT.top, bottom: room + 16 } : PRICE_GAP_WITHOUT
  if (id) chart.overrideYAxis({ id, paneId: 'candle_pane', name: scale, gap })
  if (volumeOn) chart.overrideYAxis({ id: AXIS, paneId: 'candle_pane', gap: { top: 0.2, bottom: room ?? 0.1 } })
}

/** Keeps `px` free under the volume (null: the usual gap). */
export function setVolumeRoom(chart: Chart, px: number | null): void {
  if (px === room) return
  room = px
  applyPriceAxis(chart)
}

export function setPriceScale(chart: Chart, s: PriceScale): void {
  scale = s
  applyPriceAxis(chart)
}

export function showVolume(chart: Chart): void {
  chart.createYAxis({
    id: AXIS,
    paneId: 'candle_pane',
    needWidget: false,
    scrollZoomEnabled: false,
    gap: { top: 0.2, bottom: room ?? 0.1 },
    createRange: ({ defaultRange: r }) => {
      const to = Math.max(r.realTo, 1) / VOLUME_SHARE
      return { ...r, from: 0, to, range: to, realFrom: 0, realTo: to, realRange: to, displayFrom: 0, displayTo: to, displayRange: to }
    }
  })
  if (!chart.getIndicators({ name: NAME }).length) chart.createIndicator({ name: NAME, paneId: 'candle_pane', yAxisId: AXIS }, true)
  volumeOn = true
  applyPriceAxis(chart)
}

export function hideVolume(chart: Chart): void {
  chart.removeIndicator({ name: NAME })
  volumeOn = false
  applyPriceAxis(chart)
}
