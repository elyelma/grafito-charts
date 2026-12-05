import { beforeEach, describe, expect, it, vi } from 'vitest'

// The chart library needs a browser; these tests only need its style shapes.
vi.mock('klinecharts', () => ({ registerLocale: () => {} }))

const store = new Map<string, string>()
vi.stubGlobal('localStorage', {
  getItem: (k: string) => store.get(k) ?? null,
  setItem: (k: string, v: string) => void store.set(k, String(v)),
  removeItem: (k: string) => void store.delete(k)
})

const { DEFAULT_LOOK, PRESETS, deleteTemplate, isLight, lookStyles, parseLook, readLook, readTemplates, sameLook, saveLook, saveTemplate } =
  await import('../src/chart/look')

beforeEach(() => store.clear())

describe('chart look', () => {
  it('keeps valid colours and falls back on anything else', () => {
    const l = parseLook({ bg: '#FFFFFF', upBody: 'red', gridOpacity: 7, grid: false, text: '#123' })
    expect(l.bg).toBe('#ffffff')
    expect(l.upBody).toBe(DEFAULT_LOOK.upBody)
    expect(l.text).toBe(DEFAULT_LOOK.text)
    expect(l.gridOpacity).toBe(1)
    expect(l.grid).toBe(false)
    expect(parseLook(null)).toEqual(DEFAULT_LOOK)
  })

  it('is remembered', () => {
    saveLook({ ...DEFAULT_LOOK, bg: '#101010' })
    expect(readLook().bg).toBe('#101010')
    store.set('chartit:look', '{broken')
    expect(readLook()).toEqual(DEFAULT_LOOK)
  })

  it('knows light from dark backgrounds and darkens the legend on light ones', () => {
    expect(isLight('#ffffff')).toBe(true)
    expect(isLight('#0b0d12')).toBe(false)
    const light = PRESETS.find(p => p.id === 'p:claro')!.look
    expect(lookStyles(light).candle?.tooltip?.title?.color).toBe('#1b1f27')
    expect(lookStyles(DEFAULT_LOOK).grid?.show).toBe(true)
  })

  it('saves, replaces by name and deletes templates', () => {
    const a = saveTemplate('  Mi tema ', { ...DEFAULT_LOOK, bg: '#222222' }, 'candle_up_stroke')!
    expect(a.name).toBe('Mi tema')
    const b = saveTemplate('mi TEMA', { ...DEFAULT_LOOK, bg: '#333333' }, 'ohlc')!
    expect(b.id).toBe(a.id)
    expect(readTemplates()).toHaveLength(1)
    expect(readTemplates()[0]).toMatchObject({ name: 'mi TEMA', candle: 'ohlc', look: { bg: '#333333' } })
    expect(saveTemplate('   ', DEFAULT_LOOK, 'ohlc')).toBeNull()
    deleteTemplate(a.id)
    expect(readTemplates()).toEqual([])
  })

  it('ignores broken saved templates', () => {
    store.set('chartit:look-templates', JSON.stringify([null, { id: 'x' }, { id: 'u:1', name: 'Ok', look: { bg: '#000000' }, candle: 'nope' }]))
    expect(readTemplates()).toEqual([{ id: 'u:1', name: 'Ok', look: { ...DEFAULT_LOOK, bg: '#000000' }, candle: 'candle_solid' }])
  })

  it('every preset is a complete, valid look', () => {
    for (const p of PRESETS) expect(sameLook(parseLook(p.look), p.look)).toBe(true)
  })

  it('a body colour carries border and wick that matched it', async () => {
    const { withColor } = await import('../src/chart/look')
    const a = withColor(DEFAULT_LOOK, 'upBody', '#0000ff')
    expect([a.upBody, a.upBorder, a.upWick, a.downBody]).toEqual(['#0000ff', '#0000ff', '#0000ff', DEFAULT_LOOK.downBody])
    const b = withColor({ ...DEFAULT_LOOK, downWick: '#ffffff' }, 'downBody', '#000000')
    expect([b.downBorder, b.downWick]).toEqual(['#000000', '#ffffff'])
  })

  it('white candles on white still show up in volume and the price tag', async () => {
    const { markColor } = await import('../src/chart/look')
    const white = { ...DEFAULT_LOOK, bg: '#ffffff', upBody: '#ffffff', upBorder: '#000000', upWick: '#000000' }
    expect(markColor(white, 'up')).toBe('#000000')
    expect(markColor(DEFAULT_LOOK, 'up')).toBe(DEFAULT_LOOK.upBody)
    expect(lookStyles(white).candle?.priceMark?.last?.upColor).toBe('#000000')
  })

  it('Techriz: pink and grey candles on white', () => {
    const tz = PRESETS.find(p => p.name === 'Techriz')!.look
    expect([tz.bg, tz.upBody, tz.downBody, tz.upWick, tz.grid]).toEqual(['#ffffff', '#f69bb8', '#c4c3c9', '#7f7f7f', false])
  })

  it('ICT: green and black candles on light grey', () => {
    const ict = PRESETS.find(p => p.name === 'ICT')!.look
    expect([ict.bg, ict.upBody, ict.downBody, ict.upBorder, ict.downWick, ict.grid]).toEqual(['#d1d4dc', '#66bb6a', '#000000', '#000000', '#000000', false])
  })
})
