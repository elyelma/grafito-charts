import type { CandleType, Chart, DeepPartial, Styles } from 'klinecharts'
import { alpha, CHART_STYLES, COLORS } from './theme'

/**
 * How the chart looks: canvas and candle colours. Kept apart from the
 * interface theme; the person picks it, saves it as a template, and it
 * travels with the backup (it lives under a chartit: key).
 */
export interface Look {
  bg: string
  grid: boolean
  gridColor: string
  /** 0–1 */
  gridOpacity: number
  /** Numbers on the price and time scales */
  text: string
  upBody: string
  downBody: string
  upBorder: string
  downBorder: string
  upWick: string
  downWick: string
}

export interface Template {
  id: string
  name: string
  look: Look
  candle: CandleType
  /** Built in: cannot be deleted. */
  preset?: boolean
}

const LOOK_KEY = 'chartit:look'
const TEMPLATES_KEY = 'chartit:look-templates'
const MAX_TEMPLATES = 40

const candles = (up: string, down: string) => ({ upBody: up, downBody: down, upBorder: up, downBorder: down, upWick: up, downWick: down })

export const DEFAULT_LOOK: Look = {
  bg: '#0b0d12',
  grid: true,
  gridColor: '#ffffff',
  gridOpacity: 0.03,
  text: '#6e7584',
  ...candles('#33d6a6', '#f2566c')
}

/** Ready-made looks. Names are Spanish keys for tr(). */
export const PRESETS: Template[] = [
  { id: 'p:grafito', name: 'Grafito', look: DEFAULT_LOOK, candle: 'candle_solid', preset: true },
  {
    id: 'p:noche', name: 'Noche', candle: 'candle_solid', preset: true,
    look: { bg: '#05070b', grid: false, gridColor: '#ffffff', gridOpacity: 0.03, text: '#5b6271', ...candles('#4fc3ff', '#ff7a59') }
  },
  {
    id: 'p:claro', name: 'Claro', candle: 'candle_solid', preset: true,
    look: { bg: '#ffffff', grid: true, gridColor: '#1b1f27', gridOpacity: 0.06, text: '#5b6271', ...candles('#12a37c', '#e0435a') }
  },
  {
    id: 'p:papel', name: 'Papel', candle: 'candle_up_stroke', preset: true,
    look: { bg: '#f6f1e7', grid: true, gridColor: '#3b3326', gridOpacity: 0.07, text: '#6b6152', ...candles('#2f2a22', '#2f2a22') }
  },
  {
    id: 'p:mono', name: 'Monocromo', candle: 'candle_solid', preset: true,
    look: { bg: '#0b0d12', grid: true, gridColor: '#ffffff', gridOpacity: 0.03, text: '#6e7584', ...candles('#e8eaef', '#59606e') }
  },
  {
    // Inner Circle Trader's charts: light grey canvas, no grid, green up
    // candles and black down candles, black outlines and wicks.
    id: 'p:ict', name: 'ICT', candle: 'candle_solid', preset: true,
    look: {
      bg: '#d1d4dc', grid: false, gridColor: '#000000', gridOpacity: 0.06, text: '#000000',
      upBody: '#66bb6a', downBody: '#000000', upBorder: '#000000', downBorder: '#000000', upWick: '#000000', downWick: '#000000'
    }
  },
  {
    // Techriz: white canvas, pink up candles and light grey down candles,
    // darker outlines and grey wicks.
    id: 'p:techriz', name: 'Techriz', candle: 'candle_solid', preset: true,
    look: {
      bg: '#ffffff', grid: false, gridColor: '#000000', gridOpacity: 0.06, text: '#4b4f58',
      upBody: '#f69bb8', downBody: '#c4c3c9', upBorder: '#9c6072', downBorder: '#747477', upWick: '#7f7f7f', downWick: '#7f7f7f'
    }
  },
  {
    // Blue and orange read apart for people who confuse green and red.
    id: 'p:daltonico', name: 'Azul y naranja', candle: 'candle_solid', preset: true,
    look: { bg: '#0b0d12', grid: true, gridColor: '#ffffff', gridOpacity: 0.03, text: '#6e7584', ...candles('#3d9cff', '#ff9f1c') }
  }
]

const HEX = /^#[0-9a-f]{6}$/i
const CANDLE_TYPES: CandleType[] = ['candle_solid', 'candle_stroke', 'candle_up_stroke', 'candle_down_stroke', 'ohlc', 'area']

/** A look from storage or a file: anything missing or wrong falls back to the default. */
export function parseLook(raw: unknown): Look {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>
  const out = { ...DEFAULT_LOOK }
  for (const k of ['bg', 'gridColor', 'text', 'upBody', 'downBody', 'upBorder', 'downBorder', 'upWick', 'downWick'] as const) {
    const v = r[k]
    if (typeof v === 'string' && HEX.test(v)) out[k] = v.toLowerCase()
  }
  if (typeof r.grid === 'boolean') out.grid = r.grid
  if (typeof r.gridOpacity === 'number' && Number.isFinite(r.gridOpacity)) out.gridOpacity = Math.min(1, Math.max(0, r.gridOpacity))
  return out
}

export function sameLook(a: Look, b: Look): boolean {
  return (Object.keys(DEFAULT_LOOK) as Array<keyof Look>).every(k => a[k] === b[k])
}

/** Light backgrounds need dark text for the legend and the crosshair. */
export function isLight(hex: string): boolean {
  const n = parseInt(hex.slice(1), 16)
  const [r, g, b] = [(n >> 16) & 255, (n >> 8) & 255, n & 255]
  return 0.2126 * r + 0.7152 * g + 0.0722 * b > 150
}

/**
 * The colour that stands for up or down outside the candle itself (volume,
 * last price tag): the body's, unless the body is the background colour
 * (white candles on white), then the border's.
 */
export function markColor(l: Look, side: 'up' | 'down'): string {
  const body = side === 'up' ? l.upBody : l.downBody
  return body === l.bg ? (side === 'up' ? l.upBorder : l.downBorder) : body
}

/** The chart styles that carry a look. */
export function lookStyles(l: Look): DeepPartial<Styles> {
  const light = isLight(l.bg)
  const strong = light ? '#1b1f27' : COLORS.textStrong
  const soft = light ? '#4b5260' : COLORS.text2
  const gridColor = alpha(l.gridColor, l.gridOpacity)
  const axisLine = alpha(l.text, 0.25)
  const cross = light ? 'rgba(27,31,39,0.45)' : 'rgba(232,234,239,0.28)'
  const tickText = { color: l.text }
  const base = CHART_STYLES
  const up = markColor(l, 'up')
  const down = markColor(l, 'down')
  return {
    grid: { show: l.grid, horizontal: { color: gridColor }, vertical: { color: gridColor } },
    candle: {
      bar: {
        upColor: l.upBody, downColor: l.downBody, noChangeColor: l.text,
        upBorderColor: l.upBorder, downBorderColor: l.downBorder, noChangeBorderColor: l.text,
        upWickColor: l.upWick, downWickColor: l.downWick, noChangeWickColor: l.text
      },
      priceMark: {
        high: { color: l.text },
        low: { color: l.text },
        last: { upColor: up, downColor: down, noChangeColor: l.text }
      },
      tooltip: { title: { color: strong }, legend: { color: soft } }
    },
    indicator: {
      ohlc: { upColor: alpha(up, 0.55), downColor: alpha(down, 0.55), noChangeColor: l.text },
      bars: [{ ...(base.indicator?.bars?.[0] ?? {}), upColor: alpha(up, 0.4), downColor: alpha(down, 0.4), noChangeColor: l.text }],
      tooltip: { title: { color: strong }, legend: { color: soft } }
    },
    xAxis: { axisLine: { color: axisLine }, tickText },
    yAxis: { axisLine: { color: axisLine }, tickText },
    separator: { color: axisLine },
    crosshair: { horizontal: { line: { color: cross } }, vertical: { line: { color: cross } } }
  }
}

let current: Look = DEFAULT_LOOK

/** The look on screen (volume bars and the saved picture use it). */
export function currentLook(): Look {
  return current
}

export function applyLook(chart: Chart, l: Look): void {
  current = l
  document.documentElement.style.setProperty('--chart-bg', l.bg)
  chart.setStyles(lookStyles(l))
}

export function readLook(): Look {
  try {
    return parseLook(JSON.parse(localStorage.getItem(LOOK_KEY) ?? 'null'))
  } catch {
    return DEFAULT_LOOK
  }
}

export function saveLook(l: Look): void {
  try {
    localStorage.setItem(LOOK_KEY, JSON.stringify(l))
  } catch {
    /* full: it still applies for this visit */
  }
}

export function readTemplates(): Template[] {
  try {
    const raw = JSON.parse(localStorage.getItem(TEMPLATES_KEY) ?? '[]') as unknown
    if (!Array.isArray(raw)) return []
    return raw
      .filter((t): t is Record<string, unknown> => !!t && typeof t === 'object' && typeof t.id === 'string' && typeof t.name === 'string')
      .map(t => ({
        id: t.id as string,
        name: (t.name as string).slice(0, 40),
        look: parseLook(t.look),
        candle: CANDLE_TYPES.includes(t.candle as CandleType) ? (t.candle as CandleType) : 'candle_solid'
      }))
      .slice(0, MAX_TEMPLATES)
  } catch {
    return []
  }
}

function writeTemplates(list: Template[]): boolean {
  try {
    localStorage.setItem(TEMPLATES_KEY, JSON.stringify(list.map(({ id, name, look, candle }) => ({ id, name, look, candle }))))
    return true
  } catch {
    return false
  }
}

/** Saves under `name`; a template with the same name is replaced. */
export function saveTemplate(name: string, look: Look, candle: CandleType): Template | null {
  const clean = name.trim().slice(0, 40)
  if (!clean) return null
  const list = readTemplates()
  const same = list.find(t => t.name.toLowerCase() === clean.toLowerCase())
  const t: Template = { id: same?.id ?? 'u:' + Math.random().toString(36).slice(2, 10), name: clean, look, candle }
  const next = same ? list.map(x => (x.id === same.id ? t : x)) : [...list, t].slice(-MAX_TEMPLATES)
  return writeTemplates(next) ? t : null
}

export function deleteTemplate(id: string): void {
  writeTemplates(readTemplates().filter(t => t.id !== id))
}

/**
 * A new colour for one part. A body colour carries its border and wick along
 * when they were the same colour as the body, so one pick recolours the candle.
 */
export function withColor(l: Look, key: keyof Look, value: string): Look {
  const next = { ...l, [key]: value }
  if (key === 'upBody' || key === 'downBody') {
    const side = key === 'upBody' ? 'up' : 'down'
    for (const part of ['Border', 'Wick'] as const) {
      const k = `${side}${part}` as keyof Look
      if (l[k] === l[key]) Object.assign(next, { [k]: value })
    }
  }
  return next
}
