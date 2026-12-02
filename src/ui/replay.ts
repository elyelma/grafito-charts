import type { Chart, Coordinate, DataLoaderGetBarsParams, KLineData, Point } from 'klinecharts'
import { randomStart, ReplayTape } from '../chart/replay'
import { loadBars } from '../data/bars'
import type { Market, Timeframe } from '../data/types'
import { toast } from './feedback'
import { icon } from './icons'
import { locale, t as tr } from '../i18n'

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T

const PANE = 'candle_pane'
/** Candles revealed per second. */
const SPEEDS = [0.5, 1, 2, 4, 8, 16]
const SPEED_KEY = 'chartit:replay-speed'

export interface ReplayHost {
  chart: Chart
  market(): Market
  tf(): Timeframe
  /** The newest candle on screen changed (or the replay ended: null). */
  onBar(bar: KLineData | null): void
  /** Replay switched on or off. */
  onActive(active: boolean): void
  /** Reload the chart: from the replay tape while active, live otherwise. */
  reload(): void
  /** Before picking a start: put the cursor tool back. */
  beforePick(): void
  /** The replay starts at this moment (null: the replay is over). */
  onStart(clock: number | null): void
  /** Drawings the replay is keeping hidden. */
  hiddenDrawings(): number
}

type More = { forward: boolean; backward: boolean }

/**
 * Replay: the chart goes back to a past candle and the following ones are
 * revealed one by one, at the person's pace. Drawing keeps working, so a
 * setup can be planned and then checked against what really happened.
 */
export class Replay {
  private tape: ReplayTape | null = null
  private picking = false
  private timer: ReturnType<typeof setInterval> | null = null
  private push: ((bar: KLineData) => void) | null = null
  private speed = readSpeed()
  private bar = $('replayBar')
  private pick = $('replayPick')
  private btn = $<HTMLButtonElement>('replayBtn')
  private down: { x: number; y: number } | null = null

  constructor(private host: ReplayHost) {
    this.btn.innerHTML = `${icon('replay', 18)}<span>${tr('Replay')}</span>`
    this.btn.dataset.tip = tr('Replay: vuelve a una vela del pasado y avanza vela a vela (Shift R)')
    this.btn.onclick = () => this.toggle()
    this.pick.innerHTML = '<div class="rp-shade"></div><div class="rp-line"></div>'
    const chartEl = $('chart')
    chartEl.addEventListener('pointerdown', e => {
      if (this.picking && e.button === 0) this.down = { x: e.clientX, y: e.clientY }
    }, true)
    chartEl.addEventListener('pointermove', e => {
      if (this.picking) this.preview(e.clientX)
    }, { capture: true, passive: true })
    chartEl.addEventListener('pointerleave', () => {
      if (this.picking) this.pick.classList.remove('show')
    })
    // A click picks the candle; a drag still scrolls the chart to look further back.
    chartEl.addEventListener('pointerup', e => {
      const d = this.down
      this.down = null
      if (!this.picking || !d || Math.hypot(e.clientX - d.x, e.clientY - d.y) > 5) return
      const i = this.indexAt(e.clientX)
      if (i !== null) this.startAt(i)
    }, true)
  }

  get active(): boolean {
    return this.tape !== null
  }

  get isPicking(): boolean {
    return this.picking
  }

  get playing(): boolean {
    return this.timer !== null
  }

  toggle(): void {
    if (this.active || this.picking) this.exit()
    else this.beginPick()
  }

  /** Shows the cut line under the mouse: a click there starts the replay. */
  beginPick(): void {
    this.pause()
    this.host.beforePick()
    this.picking = true
    this.btn.classList.add('on')
    this.render()
  }

  cancelPick(): void {
    if (!this.picking) return
    this.picking = false
    this.pick.classList.remove('show')
    this.pick.hidden = true
    if (!this.active) this.btn.classList.remove('on')
    this.render()
  }

  /** Back to live prices. */
  exit(): void {
    const was = this.active
    this.pause()
    this.picking = false
    this.pick.hidden = true
    this.tape = null
    this.push = null
    this.btn.classList.remove('on')
    this.render()
    if (was) {
      this.host.onStart(null)
      this.host.onActive(false)
      this.host.reload()
    }
  }

  // ------------------------------------------------------------ the chart --

  /** The chart's data loader asks for candles while the replay is on. */
  async getBars(type: DataLoaderGetBarsParams['type'], timestamp: number | null): Promise<{ bars: KLineData[]; more: More }> {
    const m = this.host.market()
    const t = this.host.tf()
    const key = `${m.id}|${t.id}`
    if (type === 'backward') return { bars: [], more: { forward: true, backward: false } }
    if (type === 'forward') {
      const tape = this.tape
      const older = timestamp === null ? [] : (await loadBars(m, t, timestamp, 800)).filter(b => b.timestamp < timestamp)
      const added = tape && tape.key === key ? tape.prepend(older) : older
      return { bars: added, more: { forward: added.length > 0, backward: false } }
    }
    // Another market or timeframe: the replay stays at the same moment.
    if (this.tape && this.tape.key !== key) {
      const clock = this.tape.clock
      const fresh = new ReplayTape(key, t.ms, (before, limit) => loadBars(m, t, before, limit))
      this.tape = fresh
      await fresh.seek(clock)
      if (this.tape !== fresh) return { bars: [], more: { forward: false, backward: false } }
    }
    const bars = this.tape?.visible() ?? []
    this.after()
    return { bars, more: { forward: bars.length > 0, backward: false } }
  }

  /** The chart's live subscription while the replay is on: new candles come from here. */
  attach(push: (bar: KLineData) => void): void {
    this.push = push
  }

  detach(): void {
    this.push = null
  }

  // ------------------------------------------------------------- controls --

  /** Reveals the next candle. */
  step(): void {
    const tape = this.tape
    if (!tape) return
    if (tape.needsMore) void tape.refill().then(() => this.render())
    const bar = tape.next()
    if (!bar) {
      if (tape.finished) {
        this.pause()
        toast(tr('Llegaste al presente. Sal del replay para volver a los precios en vivo.'), 'info', 5000)
      }
      // Otherwise the next candles are still on their way: the next tick shows them.
      this.render()
      return
    }
    this.push?.(bar)
    this.after()
  }

  /** Hides the newest candle. */
  stepBack(): void {
    if (!this.tape?.back()) return
    this.host.reload()
  }

  play(): void {
    if (!this.tape || this.timer) return
    if (this.tape.finished) {
      toast(tr('No hay velas más nuevas: elige otro inicio o sal del replay.'), 'info')
      return
    }
    this.timer = setInterval(() => this.step(), 1000 / this.speed)
    this.render()
  }

  pause(): void {
    if (!this.timer) return
    clearInterval(this.timer)
    this.timer = null
    this.render()
  }

  togglePlay(): void {
    if (this.timer) this.pause()
    else this.play()
  }

  private cycleSpeed(): void {
    this.speed = SPEEDS[(SPEEDS.indexOf(this.speed) + 1) % SPEEDS.length]
    localStorage.setItem(SPEED_KEY, String(this.speed))
    if (this.timer) {
      this.pause()
      this.play()
    } else this.render()
  }

  /** A random past candle, so the next move is a surprise. */
  random(): void {
    const n = this.tape ? this.tape.bars.length : this.host.chart.getDataList().length
    if (n < 2) return
    this.startAt(randomStart(n))
  }

  /** Replay from the start of a calendar day. */
  async goToDate(value: string): Promise<void> {
    const [y, mo, d] = value.split('-').map(Number)
    if (!y || !mo || !d) return
    const t = this.host.tf()
    const daily = /[dwM]$/.test(t.id)
    const clock = daily ? Date.UTC(y, mo - 1, d) : new Date(y, mo - 1, d).getTime()
    if (clock > Date.now()) {
      toast(tr('Esa fecha todavía no llega.'), 'info')
      return
    }
    const m = this.host.market()
    const key = `${m.id}|${t.id}`
    const tape = this.tape?.key === key ? this.tape : this.fromChart(this.host.chart.getDataList().length)
    if (!tape) return
    this.pause()
    try {
      await tape.seek(clock)
    } catch {
      toast(tr('No se pudieron cargar las velas de esa fecha. Prueba de nuevo.'), 'error')
      return
    }
    if (tape.bars.length === 0) {
      toast(tr('No hay velas de {ticker} en {tf} para esa fecha en esta fuente.', { ticker: m.ticker, tf: t.label }), 'info', 6000)
      return
    }
    this.enter(tape)
  }

  /** Keys while the replay is on. Returns true when the key was used. */
  handleKey(e: KeyboardEvent): boolean {
    if (!this.tape || e.ctrlKey || e.metaKey || e.altKey) return false
    if (e.key === ' ') this.togglePlay()
    else if (e.key === 'ArrowRight' && !e.shiftKey) this.step()
    else if (e.key === 'ArrowLeft' && !e.shiftKey) this.stepBack()
    else return false
    e.preventDefault()
    return true
  }

  // ---------------------------------------------------------------- start --

  /** Starts at the candle with this index on the chart (the tape in hand keeps its newer candles). */
  private startAt(index: number): void {
    const tape = this.tape ?? this.fromChart(index + 1)
    if (!tape) return
    tape.cutAt(index)
    this.pause()
    this.enter(tape)
  }

  /** A tape from the candles the chart has loaded, live ones included. */
  private fromChart(shown: number): ReplayTape | null {
    const m = this.host.market()
    const t = this.host.tf()
    const data = this.host.chart.getDataList()
    if (!data.length) return null
    return ReplayTape.fromBars(`${m.id}|${t.id}`, t.ms, (before, limit) => loadBars(m, t, before, limit), data, shown)
  }

  private enter(tape: ReplayTape): void {
    const was = this.active
    this.tape = tape
    this.picking = false
    this.pick.hidden = true
    this.pick.classList.remove('show')
    this.btn.classList.add('on')
    this.host.onStart(tape.clock)
    if (!was) this.host.onActive(true)
    this.host.reload()
    if (tape.needsMore) void tape.refill().then(() => this.render())
  }

  /** Redraws the controls (e.g. after the drawings of another market loaded). */
  refresh(): void {
    if (this.active || this.picking) this.render()
  }

  private after(): void {
    this.host.onBar(this.tape?.current ?? null)
    this.render()
  }

  // ----------------------------------------------------------- cut picker --

  private indexAt(clientX: number): number | null {
    const chart = this.host.chart
    const box = $('chart').getBoundingClientRect()
    const x = clientX - box.left
    const main = chart.getSize(PANE, 'main')
    if (!main || x < 0 || x > main.left + main.width) return null
    const p = chart.convertFromPixel([{ x, y: 10 }], { paneId: PANE }) as Array<Partial<Point>>
    const n = this.tape ? this.tape.shown : chart.getDataList().length
    const i = p[0]?.dataIndex
    if (typeof i !== 'number' || n === 0) return null
    return Math.max(0, Math.min(n - 1, Math.round(i)))
  }

  private preview(clientX: number): void {
    const i = this.indexAt(clientX)
    const main = this.host.chart.getSize(PANE, 'main')
    if (i === null || !main) {
      this.pick.classList.remove('show')
      return
    }
    const c = this.host.chart.convertToPixel([{ dataIndex: i }], { paneId: PANE }) as Array<Partial<Coordinate>>
    const half = this.host.chart.getBarSpace().halfBar
    const x = (c[0]?.x ?? 0) + half
    this.pick.hidden = false
    this.pick.classList.add('show')
    this.pick.style.setProperty('--x', `${x}px`)
    this.pick.style.setProperty('--w', `${Math.max(0, main.left + main.width - x)}px`)
    this.pick.style.setProperty('--h', `${main.height}px`)
  }

  // ------------------------------------------------------------------- bar --

  private render(): void {
    document.body.classList.toggle('replaying', this.active || this.picking)
    const b = this.bar
    b.hidden = !this.active && !this.picking
    if (b.hidden) return
    b.innerHTML = ''
    const button = (name: string, tip: string, onClick: () => void, cls = '') => {
      const el = document.createElement('button')
      el.className = `rbtn ${cls}`.trim()
      el.innerHTML = icon(name, 20)
      el.dataset.tip = tip
      el.setAttribute('aria-label', tip)
      // Keep the keyboard focus on the page: Space must not press the button again.
      el.onmousedown = e => e.preventDefault()
      el.onclick = onClick
      b.appendChild(el)
      return el
    }
    const sep = () => {
      const s = document.createElement('div')
      s.className = 'sep'
      b.appendChild(s)
    }
    const label = document.createElement('span')
    label.className = 'rlabel'
    b.appendChild(label)

    if (this.picking) {
      label.innerHTML = `${icon('cut', 16)}<span>${tr('Haz clic en la vela donde empieza')}</span>`
      sep()
      const rnd = button('dice', tr('Una vela al azar'), () => this.random(), 'text')
      rnd.insertAdjacentHTML('beforeend', `<span>${tr('Al azar')}</span>`)
      const date = document.createElement('input')
      date.type = 'date'
      date.className = 'rdate'
      date.max = new Date().toISOString().slice(0, 10)
      date.title = tr('Empezar en una fecha')
      if (this.tape) date.value = isoDay(this.tape.clock)
      date.onchange = () => {
        if (date.value) void this.goToDate(date.value)
      }
      b.appendChild(date)
      sep()
      button('close', this.active ? tr('Cancelar (Esc)') : tr('Salir del replay (Esc)'), () => (this.active ? this.cancelPick() : this.exit()))
      return
    }

    const tape = this.tape as ReplayTape
    const cur = tape.current
    const t = this.host.tf()
    label.innerHTML = `<b>${tr('Replay')}</b><span class="rtime">${cur ? formatTime(cur.timestamp, t) : '—'}</span>`
    sep()
    button('cut', tr('Elegir otro inicio'), () => this.beginPick())
    button('stepBack', tr('Vela anterior (←)'), () => this.stepBack())
    button(this.timer ? 'pause' : 'play', this.timer ? tr('Pausa (Espacio)') : tr('Reproducir (Espacio)'), () => this.togglePlay(), 'play')
    const next = button('stepFwd', tr('Siguiente vela (→)'), () => this.step())
    if (tape.finished) next.disabled = true
    const sp = document.createElement('button')
    sp.className = 'rbtn speed'
    sp.textContent = `${this.speed.toLocaleString(locale)}×`
    sp.dataset.tip = tr('Velocidad: {speed} (clic para cambiar)', { speed: speedWords(this.speed) })
    sp.onmousedown = e => e.preventDefault()
    sp.onclick = () => this.cycleSpeed()
    b.appendChild(sp)
    const hidden = this.host.hiddenDrawings()
    if (hidden > 0) {
      const h = document.createElement('span')
      h.className = 'rhidden'
      h.innerHTML = `${icon('eyeOff', 16)}<span>${hidden}</span>`
      h.dataset.tip = hidden === 1
        ? tr('1 dibujo posterior al inicio está oculto. Vuelve a verse al salir del replay.')
        : tr('{n} dibujos posteriores al inicio están ocultos. Vuelven a verse al salir del replay.', { n: hidden })
      b.appendChild(h)
    }
    sep()
    button('close', tr('Salir del replay y volver al vivo (Shift R)'), () => this.exit(), 'exit')
  }
}

function readSpeed(): number {
  const v = Number(localStorage.getItem(SPEED_KEY))
  return SPEEDS.includes(v) ? v : 1
}

function speedWords(s: number): string {
  return s < 1 ? tr('una vela cada {n} segundos', { n: 1 / s }) : s === 1 ? tr('una vela por segundo') : tr('{n} velas por segundo', { n: s })
}

/** Daily and longer candles start at 00:00 UTC; shorter ones are shown in local time. */
function formatTime(ts: number, tf: Timeframe): string {
  const daily = /[dwM]$/.test(tf.id)
  return new Date(ts).toLocaleString(locale, daily
    ? { dateStyle: 'medium', timeZone: 'UTC' }
    : { dateStyle: 'medium', timeStyle: 'short' })
}

function isoDay(ts: number): string {
  const d = new Date(ts)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}
