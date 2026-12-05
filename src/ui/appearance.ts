import type { CandleType, Chart } from 'klinecharts'
import {
  applyLook,
  deleteTemplate,
  PRESETS,
  readLook,
  readTemplates,
  sameLook,
  saveLook,
  saveTemplate,
  withColor,
  type Look,
  type Template
} from '../chart/look'
import { t as tr } from '../i18n'
import { dialog, toast } from './feedback'
import { icon } from './icons'
import { panelHeader, Popup } from './popup'
import { readPrefs, updatePrefs } from './settings'

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T

const TYPES: Array<[CandleType, string, string]> = [
  ['candle_solid', 'Velas', 'ctCandles'],
  ['candle_up_stroke', 'Huecas', 'ctHollow'],
  ['ohlc', 'Barras', 'ctBars'],
  ['area', 'Línea', 'ctArea']
]

/**
 * "Apariencia del gráfico": colours of the canvas and the candles, ready-made
 * looks, and the person's own templates (look + chart type) saved by name.
 */
export class AppearancePanel {
  private el = $('lookPanel')
  private popup: Popup
  private look: Look = readLook()

  constructor(private chart: Chart) {
    this.popup = new Popup(this.el, [], { onOpen: () => this.render() })
    applyLook(chart, this.look)
  }

  open(): void {
    this.look = readLook()
    if (this.popup.isOpen) this.render()
    else this.popup.open()
  }

  private set(next: Look, rerender = true): void {
    this.look = next
    applyLook(this.chart, next)
    saveLook(next)
    if (rerender) this.render()
    else this.markTemplates()
  }

  private apply(t: Template): void {
    updatePrefs(this.chart, { candle: t.candle })
    this.set(t.look)
  }

  private render(): void {
    const p = this.el
    const scroll = p.querySelector('.panel-body')?.scrollTop ?? 0
    p.innerHTML = ''
    p.appendChild(panelHeader(tr('Apariencia del gráfico'), () => this.popup.close()))
    const body = document.createElement('div')
    body.className = 'panel-body look-body'
    p.appendChild(body)
    const h = (text: string) => {
      const e = document.createElement('h4')
      e.textContent = text
      body.appendChild(e)
    }

    // ------------------------------------------------------------ templates --
    h(tr('Plantillas'))
    const list = document.createElement('div')
    list.className = 'look-templates'
    const mine = readTemplates()
    for (const t of [...PRESETS, ...mine]) list.appendChild(this.templateChip(t))
    body.appendChild(list)
    const save = document.createElement('button')
    save.className = 'btn look-save'
    save.innerHTML = `${icon('download', 15)}<span>${tr('Guardar como plantilla…')}</span>`
    save.onclick = () => void this.saveAs()
    body.appendChild(save)

    // --------------------------------------------------------------- candles --
    h(tr('Tipo de gráfico'))
    const candle = readPrefs().candle
    const types = document.createElement('div')
    types.className = 'seg-grid'
    for (const [id, label, ic] of TYPES) {
      const b = document.createElement('button')
      b.className = 'seg-tile' + (candle === id ? ' on' : '')
      b.innerHTML = `${icon(ic, 20)}<span>${tr(label)}</span>`
      b.onclick = () => {
        updatePrefs(this.chart, { candle: id })
        this.render()
      }
      types.appendChild(b)
    }
    body.appendChild(types)

    h(tr('Velas'))
    const grid = document.createElement('div')
    grid.className = 'look-grid'
    grid.innerHTML = `<span></span><span class="look-col">${tr('Sube')}</span><span class="look-col">${tr('Baja')}</span>`
    const row = (label: string, up: keyof Look, down: keyof Look) => {
      const name = document.createElement('span')
      name.className = 'look-label'
      name.textContent = label
      grid.append(name, this.colorInput(up, `${label} · ${tr('Sube')}`), this.colorInput(down, `${label} · ${tr('Baja')}`))
    }
    row(tr('Cuerpo'), 'upBody', 'downBody')
    row(tr('Borde'), 'upBorder', 'downBorder')
    row(tr('Mecha'), 'upWick', 'downWick')
    body.appendChild(grid)
    const same = document.createElement('button')
    same.className = 'btn ghost look-link'
    same.innerHTML = `${icon('link', 14)}<span>${tr('Borde y mecha del color del cuerpo')}</span>`
    same.onclick = () => this.set({ ...this.look, upBorder: this.look.upBody, upWick: this.look.upBody, downBorder: this.look.downBody, downWick: this.look.downBody })
    body.appendChild(same)

    // ----------------------------------------------------------------- canvas --
    h(tr('Lienzo'))
    const canvas = document.createElement('div')
    canvas.className = 'look-rows'
    canvas.append(
      this.line(tr('Fondo'), this.colorInput('bg', tr('Fondo'))),
      this.line(tr('Texto de las escalas'), this.colorInput('text', tr('Texto de las escalas')))
    )
    // Grid: on/off, colour and how strong.
    const gridSwitch = document.createElement('button')
    gridSwitch.className = 'look-switch'
    gridSwitch.setAttribute('role', 'switch')
    gridSwitch.setAttribute('aria-checked', String(this.look.grid))
    gridSwitch.setAttribute('aria-label', tr('Cuadrícula'))
    gridSwitch.innerHTML = `<span class="switch${this.look.grid ? ' on' : ''}"></span>`
    gridSwitch.onclick = () => this.set({ ...this.look, grid: !this.look.grid })
    const strength = document.createElement('input')
    strength.type = 'range'
    strength.min = '0.01'
    strength.max = '0.3'
    strength.step = '0.01'
    strength.value = String(this.look.gridOpacity)
    strength.disabled = !this.look.grid
    strength.className = 'look-range'
    strength.title = tr('Intensidad')
    strength.setAttribute('aria-label', tr('Intensidad de la cuadrícula'))
    strength.oninput = () => this.set({ ...this.look, gridOpacity: Number(strength.value) }, false)
    const gridColor = this.colorInput('gridColor', tr('Color de la cuadrícula'))
    ;(gridColor as HTMLInputElement).disabled = !this.look.grid
    canvas.append(this.line(tr('Cuadrícula'), gridSwitch, gridColor, strength))
    body.appendChild(canvas)

    const reset = document.createElement('button')
    reset.className = 'btn ghost look-reset'
    reset.textContent = tr('Volver a los colores de Grafito')
    reset.onclick = () => this.apply(PRESETS[0])
    body.appendChild(reset)

    this.markTemplates()
    body.scrollTop = scroll
  }

  private line(label: string, ...controls: HTMLElement[]): HTMLElement {
    const r = document.createElement('div')
    r.className = 'look-row'
    const l = document.createElement('span')
    l.className = 'look-label'
    l.textContent = label
    const c = document.createElement('div')
    c.className = 'look-controls'
    c.append(...controls)
    r.append(l, c)
    return r
  }

  private colorInput(key: keyof Look, label: string): HTMLElement {
    const input = document.createElement('input')
    input.type = 'color'
    input.className = 'look-color'
    input.value = String(this.look[key])
    input.title = label
    input.setAttribute('aria-label', label)
    // Live while dragging in the picker; the panel redraws once it is closed.
    input.oninput = () => this.set(withColor(this.look, key, input.value.toLowerCase()), false)
    input.onchange = () => this.render()
    return input
  }

  private templateChip(t: Template): HTMLElement {
    const chip = document.createElement('div')
    chip.className = 'look-tpl'
    chip.dataset.id = t.id
    const b = document.createElement('button')
    b.className = 'look-tpl-main'
    const sw = document.createElement('span')
    sw.className = 'look-tpl-sw'
    sw.style.background = t.look.bg
    sw.innerHTML = `<i style="background:${t.look.upBody}"></i><i style="background:${t.look.downBody}"></i>`
    const name = document.createElement('span')
    name.textContent = t.preset ? tr(t.name) : t.name
    b.append(sw, name)
    b.title = t.preset ? tr('Aplicar') : tr('Aplicar «{name}»', { name: t.name })
    b.onclick = () => this.apply(t)
    chip.appendChild(b)
    if (!t.preset) {
      const del = document.createElement('button')
      del.className = 'look-tpl-del'
      del.innerHTML = icon('close', 13)
      del.dataset.tip = tr('Borrar plantilla')
      del.setAttribute('aria-label', del.dataset.tip)
      del.onclick = async () => {
        const ok = await dialog({ title: tr('Borrar plantilla'), message: tr('¿Borrar la plantilla «{name}»?', { name: t.name }), ok: tr('Borrar') })
        if (ok === null) return
        deleteTemplate(t.id)
        this.render()
      }
      chip.appendChild(del)
    }
    return chip
  }

  /** Highlights the template that matches what is on screen. */
  private markTemplates(): void {
    const candle = readPrefs().candle
    const all = [...PRESETS, ...readTemplates()]
    for (const chip of this.el.querySelectorAll<HTMLElement>('.look-tpl')) {
      const t = all.find(x => x.id === chip.dataset.id)
      chip.classList.toggle('on', !!t && t.candle === candle && sameLook(t.look, this.look))
    }
  }

  private async saveAs(): Promise<void> {
    const name = await dialog({ title: tr('Guardar como plantilla'), message: tr('Guarda estos colores y el tipo de gráfico con un nombre.'), input: '', ok: tr('Guardar') })
    if (name === null) return
    if (!name.trim()) {
      toast(tr('Escribe un nombre para la plantilla.'), 'error')
      return
    }
    const t = saveTemplate(name, this.look, readPrefs().candle)
    if (!t) {
      toast(tr('No se pudo guardar la plantilla en este navegador.'), 'error')
      return
    }
    toast(tr('Plantilla guardada: {name}', { name: t.name }))
    this.render()
  }
}
