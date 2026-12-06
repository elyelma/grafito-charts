import type { Overlay } from 'klinecharts'
import type { DrawingManager } from '../chart/drawings'
import { TEXT_TOOLS, toolByName } from '../chart/overlays'
import { levelOf } from '../alerts/logic'
import { tfShowLabel } from './tfLabels'
import { icon } from './icons'
import { Popup } from './popup'
import { t as tr } from '../i18n'

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T

/** Right-click menu of a drawing. */
export class DrawingMenu {
  private el = $('drawingMenu')
  private popup = new Popup(this.el, [])
  private at = { x: 0, y: 0 }
  /** Opened from a button: the menu sits above that point. */
  private above = false

  constructor(
    private dm: DrawingManager,
    private onSettings?: () => void,
    /** Alerts on horizontal drawings: whether this one has one, make one, take it off. */
    private alerts?: { has(o: Overlay): boolean; create(o: Overlay): void; remove(o: Overlay): void }
  ) {
    const chart = $('chart')
    // Remember where the right click happened; the chart reports the drawing a moment later.
    chart.addEventListener('pointerdown', e => {
      if (e.button === 2) this.at = { x: e.clientX, y: e.clientY }
    }, true)
    chart.addEventListener('contextmenu', e => e.preventDefault())
  }

  get isOpen(): boolean {
    return this.popup.isOpen
  }

  /**
   * The chart reports the right click on pointerdown, before the mousedown that
   * closes open menus; open right after that so the menu stays.
   */
  open(o: Overlay): void {
    this.above = false
    setTimeout(() => this.show(o), 30)
  }

  /** Touch screens: the "Más" button of the drawing's bar opens it above itself. */
  openAbove(o: Overlay, x: number, y: number): void {
    this.at = { x, y }
    this.above = true
    setTimeout(() => this.show(o), 30)
  }

  private show(o: Overlay): void {
    const m = this.el
    m.innerHTML = ''
    const title = document.createElement('div')
    title.className = 'cm-title'
    title.textContent = toolByName(o.name)?.label ?? tr('Dibujo')
    m.appendChild(title)
    const item = (ic: string, label: string, run: () => void, key?: string, danger = false) => {
      const b = document.createElement('button')
      b.className = 'cm-item' + (danger ? ' danger' : '')
      b.innerHTML = `${icon(ic, 16)}<span>${label}</span>${key ? `<kbd>${key}</kbd>` : ''}`
      b.onclick = () => {
        this.popup.close()
        run()
      }
      m.appendChild(b)
    }
    const sep = () => {
      const s = document.createElement('div')
      s.className = 'cm-sep'
      m.appendChild(s)
    }
    if (this.onSettings) item('gear', tr('Ajustes…'), () => this.onSettings?.())
    if (TEXT_TOOLS.has(o.name)) item('edit', tr('Editar texto'), () => void this.dm.editSelectedText())
    if (this.alerts && levelOf(o) !== null) {
      const a = this.alerts
      if (a.has(o)) item('bell', tr('Quitar alerta'), () => a.remove(o))
      else item('bell', tr('Crear alerta…'), () => a.create(o))
    }
    item('copy', tr('Duplicar'), () => this.dm.duplicateSelected(), 'Ctrl D')
    item(o.lock ? 'unlock' : 'lock', o.lock ? tr('Desbloquear') : tr('Bloquear'), () => this.dm.toggleLockSelected())
    item('eyeOff', tr('Ocultar'), () => this.dm.hideSelected())
    // Timeframes it shows on, relative to the one on screen.
    const now = this.dm.timeframeNow
    if (now) {
      sep()
      const head = document.createElement('div')
      head.className = 'cm-title'
      head.textContent = tr('Mostrar en')
      m.appendChild(head)
      const rule = this.dm.tfRuleOf(o.id)
      const current = !rule ? null : rule.ms === now.ms ? rule.show : 'other'
      if (rule && current === 'other') {
        const note = document.createElement('div')
        note.className = 'cm-note'
        note.textContent = tr('Ahora: {rule}', { rule: tfShowLabel(rule.show, rule.label) })
        m.appendChild(note)
      }
      item(current === null ? 'check' : '', tr('Todas las temporalidades'), () => this.dm.setTfRuleSelected(null))
      for (const show of ['only', 'up', 'down'] as const) item(current === show ? 'check' : '', tfShowLabel(show, now.label), () => this.dm.setTfRuleSelected(show))
    }
    sep()
    item('front', tr('Traer al frente'), () => this.dm.reorderSelected(true))
    item('front', tr('Enviar atrás'), () => this.dm.reorderSelected(false))
    sep()
    item('trash', tr('Borrar'), () => this.dm.removeSelected(), tr('Supr'), true)

    this.popup.open()
    const w = m.offsetWidth
    const h = m.offsetHeight
    if (this.above) {
      m.style.left = `${Math.max(8, Math.min(this.at.x - w / 2, window.innerWidth - w - 8))}px`
      m.style.top = `${Math.max(8, this.at.y - h - 8)}px`
      return
    }
    m.style.left = `${Math.min(this.at.x, window.innerWidth - w - 8)}px`
    m.style.top = `${Math.min(this.at.y, window.innerHeight - h - 8)}px`
  }

  close(): void {
    this.popup.close()
  }
}

/**
 * Right click on the chart itself (not on a drawing): make an alert at the
 * price under the pointer.
 */
export class ChartMenu {
  private el = $('chartMenu')
  private popup = new Popup(this.el, [])

  constructor(
    /** The price at a point of the chart, or null outside the price pane. */
    private priceAt: (x: number, y: number) => { price: number; label: string } | null,
    private drawingMenuOpen: () => boolean,
    private onAlert: (price: number) => void,
    private onLook?: () => void
  ) {
    const chart = $('chart')
    chart.addEventListener('contextmenu', e => {
      const rect = chart.getBoundingClientRect()
      const x = e.clientX - rect.left
      const y = e.clientY - rect.top
      const at = { x: e.clientX, y: e.clientY }
      // A right click on a drawing opens that drawing's menu a moment later instead.
      setTimeout(() => {
        if (this.drawingMenuOpen()) return
        const p = this.priceAt(x, y)
        if (p) this.show(at, p)
      }, 60)
    })
  }

  private show(at: { x: number; y: number }, p: { price: number; label: string }): void {
    const m = this.el
    m.innerHTML = ''
    const b = document.createElement('button')
    b.className = 'cm-item'
    b.innerHTML = `${icon('bell', 16)}<span></span>`
    ;(b.lastChild as HTMLElement).textContent = tr('Crear alerta en {price}', { price: p.label })
    b.onclick = () => {
      this.popup.close()
      this.onAlert(p.price)
    }
    m.appendChild(b)
    if (this.onLook) {
      const look = document.createElement('button')
      look.className = 'cm-item'
      look.innerHTML = `${icon('palette', 16)}<span>${tr('Apariencia del gráfico…')}</span>`
      look.onclick = () => {
        this.popup.close()
        this.onLook?.()
      }
      m.appendChild(look)
    }
    this.popup.open()
    m.style.left = `${Math.min(at.x, window.innerWidth - m.offsetWidth - 8)}px`
    m.style.top = `${Math.min(at.y, window.innerHeight - m.offsetHeight - 8)}px`
  }
}
