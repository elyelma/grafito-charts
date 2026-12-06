import type { Chart } from 'klinecharts'
import { FREEHAND_TOOLS, toolByName } from '../chart/overlays'
import { t as tr } from '../i18n'
import { icon } from './icons'
import { isTouchUi, onTouchUiChange } from './touchMode'

/** Loupe size in px and how much it magnifies. */
const LOUPE = 116
const ZOOM = 2
/** A finger must move this much before a freehand stroke starts (a second finger may still be coming). */
const SLOP = 4

type Pt = { x: number; y: number }

/**
 * Drawing with a finger. While a tool is active on a touch screen, one finger
 * aims (a loupe above it shows what is under it, magnified, with the price)
 * and lifting it places the point; freehand tools draw as the finger moves.
 * Two fingers always move and zoom the chart. With the cursor the chart
 * keeps its own touch handling.
 */
export class TouchDraw {
  private dom: HTMLElement
  private loupe = document.createElement('div')
  private canvas = document.createElement('canvas')
  private priceEl = document.createElement('span')
  private pill = document.createElement('div')
  private mode: 'none' | 'aim' | 'pinch' = 'none'
  private pos: Pt = { x: 0, y: 0 }
  private start: Pt = { x: 0, y: 0 }
  private pressed = false
  private freehand = false
  private mid: Pt = { x: 0, y: 0 }
  private dist = 0
  private frame = 0

  constructor(
    private chart: Chart,
    private wrap: HTMLElement,
    private hooks: {
      tool: () => string
      progress: () => { next: number; total: number } | null
      priceAt: (x: number, y: number) => { label: string } | null
      done: () => void
    }
  ) {
    this.dom = chart.getDom() as HTMLElement
    this.loupe.className = 'touch-loupe'
    this.loupe.hidden = true
    this.priceEl.className = 'touch-loupe-price'
    this.loupe.append(this.canvas, this.priceEl)
    this.pill.className = 'touch-pill'
    this.pill.hidden = true
    wrap.append(this.loupe, this.pill)
    const opts = { capture: true, passive: false }
    wrap.addEventListener('touchstart', e => this.onStart(e), opts)
    wrap.addEventListener('touchmove', e => this.onMove(e), opts)
    wrap.addEventListener('touchend', e => this.onEnd(e, false), opts)
    wrap.addEventListener('touchcancel', e => this.onEnd(e, true), opts)
    onTouchUiChange(() => this.refresh())
  }

  private get active(): boolean {
    return isTouchUi() && this.hooks.tool() !== 'cursor'
  }

  /** The bar at the top: which tool, which point comes next, and a way out. */
  refresh(): void {
    if (!this.active) {
      this.pill.hidden = true
      return
    }
    const tool = this.hooks.tool()
    const p = this.hooks.progress()
    const free = FREEHAND_TOOLS.has(tool)
    const step = free ? tr('Dibuja con el dedo') : tr('Punto {n} de {total}', { n: p?.next ?? 1, total: p?.total ?? 1 })
    const started = !free && !!p && p.next > 1
    this.pill.innerHTML = `${icon(tool, 18)}<span class="tp-text"><b>${toolByName(tool)?.label ?? ''}</b><span>${step}</span>${
      started || free ? '' : `<small>${tr('Dos dedos: mover y zoom')}</small>`
    }</span>`
    const btn = document.createElement('button')
    btn.className = 'tp-done'
    btn.textContent = started ? tr('Cancelar') : tr('Listo')
    btn.onclick = () => this.hooks.done()
    this.pill.appendChild(btn)
    this.pill.hidden = false
  }

  // ---------------------------------------------------------------- touch --

  private ours(e: TouchEvent): boolean {
    return this.dom.contains(e.target as Node)
  }

  private onStart(e: TouchEvent): void {
    if (this.mode === 'none' && (!this.active || !this.ours(e))) return
    e.preventDefault()
    e.stopPropagation()
    if (e.touches.length >= 2) {
      this.endAim()
      this.mode = 'pinch'
      this.pinchFrom(e.touches)
      return
    }
    if (this.mode === 'pinch') return
    const t = e.touches[0]
    this.mode = 'aim'
    this.freehand = FREEHAND_TOOLS.has(this.hooks.tool())
    this.pressed = false
    this.start = this.pos = { x: t.clientX, y: t.clientY }
    this.fire('mousemove', this.pos)
    this.showLoupe()
  }

  private onMove(e: TouchEvent): void {
    if (this.mode === 'none') return
    e.preventDefault()
    e.stopPropagation()
    if (this.mode === 'pinch') {
      if (e.touches.length >= 2) this.pinchMove(e.touches)
      return
    }
    const t = e.touches[0]
    this.pos = { x: t.clientX, y: t.clientY }
    if (this.freehand) {
      if (!this.pressed && Math.hypot(this.pos.x - this.start.x, this.pos.y - this.start.y) > SLOP) {
        this.fire('mousedown', this.start, 1)
        this.pressed = true
      }
      if (this.pressed) this.fire('mousemove', this.pos, 1)
    } else {
      this.fire('mousemove', this.pos)
    }
    this.showLoupe()
  }

  private onEnd(e: TouchEvent, cancelled: boolean): void {
    if (this.mode === 'none') return
    e.preventDefault()
    e.stopPropagation()
    if (this.mode === 'pinch') {
      if (e.touches.length === 0) this.mode = 'none'
      else if (e.touches.length >= 2) this.pinchFrom(e.touches)
      return
    }
    if (e.touches.length > 0) return
    if (this.freehand) {
      if (this.pressed) {
        this.fire('mouseup', this.pos)
        this.placed()
      }
    } else if (!cancelled) {
      this.fire('mousedown', this.pos, 1)
      this.fire('mouseup', this.pos)
      this.placed()
    }
    this.pressed = false
    this.mode = 'none'
    this.hideLoupe()
  }

  /** A second finger came: stop aiming (a stroke already under way ends where it is). */
  private endAim(): void {
    if (this.mode !== 'aim') return
    if (this.pressed) {
      this.fire('mouseup', this.pos)
      this.placed()
    }
    this.pressed = false
    this.hideLoupe()
  }

  private placed(): void {
    try {
      navigator.vibrate?.(8)
    } catch {
      /* not allowed here */
    }
    window.setTimeout(() => this.refresh(), 40)
  }

  // ---------------------------------------------------------------- pinch --

  private pinchFrom(ts: TouchList): void {
    this.mid = { x: (ts[0].clientX + ts[1].clientX) / 2, y: (ts[0].clientY + ts[1].clientY) / 2 }
    this.dist = Math.hypot(ts[0].clientX - ts[1].clientX, ts[0].clientY - ts[1].clientY)
  }

  /** Two fingers: the chart follows their middle and zooms as they spread. */
  private pinchMove(ts: TouchList): void {
    const mid = { x: (ts[0].clientX + ts[1].clientX) / 2, y: (ts[0].clientY + ts[1].clientY) / 2 }
    const dist = Math.hypot(ts[0].clientX - ts[1].clientX, ts[0].clientY - ts[1].clientY)
    const dx = mid.x - this.mid.x
    if (Math.abs(dx) >= 0.5) this.chart.scrollByDistance(dx)
    if (this.dist > 10 && dist > 10) {
      const scale = dist / this.dist
      if (Math.abs(scale - 1) > 0.005) {
        const box = this.dom.getBoundingClientRect()
        const pane = this.chart.getSize('candle_pane', 'main')
        this.chart.zoomAtCoordinate(scale, { x: mid.x - box.left - (pane?.left ?? 0), y: mid.y - box.top })
      }
    }
    this.mid = mid
    this.dist = dist
  }

  // ---------------------------------------------------------------- mouse --

  /** The chart understands the mouse: the finger speaks to it as one. */
  private fire(type: 'mousemove' | 'mousedown' | 'mouseup', p: Pt, buttons = 0): void {
    const init: MouseEventInit & { sourceCapabilities?: unknown } = {
      bubbles: true,
      cancelable: true,
      view: window,
      clientX: p.x,
      clientY: p.y,
      screenX: p.x,
      screenY: p.y,
      button: 0,
      buttons
    }
    // Marks the event as not coming from a touch, which the chart would ignore.
    const Caps = (window as unknown as { InputDeviceCapabilities?: new (o: { firesTouchEvents: boolean }) => unknown }).InputDeviceCapabilities
    if (Caps) init.sourceCapabilities = new Caps({ firesTouchEvents: false })
    this.dom.dispatchEvent(new MouseEvent(type, init))
  }

  // ---------------------------------------------------------------- loupe --

  private showLoupe(): void {
    const w = this.wrap.getBoundingClientRect()
    const x = this.pos.x - w.left
    const y = this.pos.y - w.top
    // Above the finger; beside it near the top edge.
    let left = x - LOUPE / 2
    let top = y - LOUPE - 58
    if (top < 6) {
      top = Math.max(6, y - LOUPE / 2)
      left = x + 54 + LOUPE <= w.width - 6 ? x + 54 : x - 54 - LOUPE
    }
    left = Math.max(6, Math.min(left, w.width - LOUPE - 6))
    this.loupe.style.left = `${left}px`
    this.loupe.style.top = `${top}px`
    this.loupe.hidden = false
    const box = this.dom.getBoundingClientRect()
    this.priceEl.textContent = this.hooks.priceAt(this.pos.x - box.left, this.pos.y - box.top)?.label ?? ''
    // The chart repaints on its next frame: copy it after that.
    cancelAnimationFrame(this.frame)
    this.frame = requestAnimationFrame(() => {
      this.frame = requestAnimationFrame(() => this.paint())
    })
  }

  private hideLoupe(): void {
    cancelAnimationFrame(this.frame)
    this.loupe.hidden = true
  }

  private paint(): void {
    if (this.loupe.hidden) return
    const dpr = window.devicePixelRatio || 1
    const px = Math.round(LOUPE * dpr)
    if (this.canvas.width !== px) this.canvas.width = this.canvas.height = px
    const ctx = this.canvas.getContext('2d')
    if (!ctx) return
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
    ctx.fillStyle = getComputedStyle(this.wrap).backgroundColor || '#0b0d12'
    ctx.fillRect(0, 0, LOUPE, LOUPE)
    ctx.save()
    ctx.translate(LOUPE / 2, LOUPE / 2)
    ctx.scale(ZOOM, ZOOM)
    ctx.translate(-this.pos.x, -this.pos.y)
    for (const c of this.dom.querySelectorAll('canvas')) {
      const r = c.getBoundingClientRect()
      if (r.width && r.height) ctx.drawImage(c, r.left, r.top, r.width, r.height)
    }
    ctx.restore()
    // The exact spot.
    ctx.strokeStyle = 'rgba(255,255,255,0.9)'
    ctx.lineWidth = 1
    ctx.beginPath()
    ctx.arc(LOUPE / 2, LOUPE / 2, 5, 0, Math.PI * 2)
    ctx.stroke()
    ctx.strokeStyle = 'rgba(0,0,0,0.55)'
    ctx.beginPath()
    ctx.arc(LOUPE / 2, LOUPE / 2, 6, 0, Math.PI * 2)
    ctx.stroke()
  }
}
