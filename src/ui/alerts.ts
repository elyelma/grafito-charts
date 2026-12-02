import type { AlertCenter } from '../alerts/center'
import type { Alert, AlertCondition } from '../alerts/logic'
import { askToNotify, notifyState, primeSound } from '../alerts/notify'
import type { Market } from '../data/types'
import { locale, t as tr } from '../i18n'
import { toast } from './feedback'
import { icon } from './icons'
import { panelHeader, placeBelow, Popup } from './popup'
import { formatPrice } from './watchlist'

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T

/** What the "new alert" form starts with. */
export interface AlertDraft {
  price?: number
  /** The alert follows this horizontal drawing. */
  drawing?: { key: string; uid: string; price: number }
}

interface Host {
  /** The market on screen and its last price. */
  current(): { market: Market; price: number | null }
  openMarket(m: Market): void
}

const COND_ICON: Record<AlertCondition, string> = { cross: 'arrowsUpDown', up: 'arrowUp', down: 'arrowDown' }

/** Short words for a condition, as shown in lists. */
export function conditionLabel(c: AlertCondition): string {
  return c === 'up' ? tr('Sube') : c === 'down' ? tr('Baja') : tr('Cruza')
}

/**
 * The bell in the top bar and its panel: a form to make an alert on the
 * market on screen, every alert on every market, and the ones that fired.
 */
export class AlertsPanel {
  private panel = $('alertPanel')
  private btn = $('alertBtn')
  private popup: Popup
  private draft: AlertDraft = {}
  private form = { condition: 'cross' as AlertCondition, repeat: 'once' as 'once' | 'every', message: '', priceText: '' }

  constructor(private center: AlertCenter, private host: Host) {
    this.btn.innerHTML = `${icon('bell', 18)}<span class="alert-count" hidden></span>`
    this.popup = new Popup(this.panel, [this.btn], {
      onOpen: () => {
        this.render()
        placeBelow(this.panel, this.btn)
        const r = this.btn.getBoundingClientRect()
        this.panel.style.left = `${Math.max(8, r.right - this.panel.offsetWidth)}px`
      },
      onClose: () => {
        this.draft = {}
      }
    })
    center.onChange(() => {
      this.renderCount()
      if (this.popup.isOpen) this.renderList()
    })
    this.renderCount()
  }

  /** Opens the panel with the form ready for this price or drawing. */
  open(draft: AlertDraft = {}): void {
    this.draft = draft
    this.form.priceText = ''
    this.form.message = ''
    if (this.popup.isOpen) this.render()
    else this.popup.open()
    ;(this.panel.querySelector('.alert-price') as HTMLInputElement | null)?.focus()
  }

  /** Market changed while open: the form is for the new one. */
  refresh(): void {
    if (!this.popup.isOpen) return
    this.draft = {}
    this.render()
  }

  private renderCount(): void {
    const n = this.center.alerts.filter(a => a.active).length
    const badge = this.btn.querySelector('.alert-count') as HTMLElement
    badge.hidden = n === 0
    badge.textContent = String(n)
    this.btn.dataset.tip = n ? tr('Alertas · {n} activas', { n }) : tr('Alertas')
    this.btn.setAttribute('aria-label', this.btn.dataset.tip)
  }

  private render(): void {
    const p = this.panel
    p.innerHTML = ''
    p.appendChild(panelHeader(tr('Alertas'), () => this.popup.close()))
    const body = document.createElement('div')
    body.className = 'panel-body alerts'
    body.appendChild(this.renderForm())
    const list = document.createElement('div')
    list.className = 'alert-lists'
    body.appendChild(list)
    p.appendChild(body)
    this.renderList()
  }

  // -------------------------------------------------------------- the form --

  private renderForm(): HTMLElement {
    const { market, price } = this.host.current()
    const box = document.createElement('div')
    box.className = 'alert-form'

    const h = document.createElement('h4')
    h.textContent = tr('Nueva alerta · {ticker}', { ticker: market.ticker })
    box.appendChild(h)

    const linked = this.draft.drawing
    const start = linked?.price ?? this.draft.price ?? price
    const input = document.createElement('input')
    input.className = 'alert-price'
    input.inputMode = 'decimal'
    input.autocomplete = 'off'
    input.placeholder = tr('Precio')
    input.value = this.form.priceText || (start !== null && start !== undefined ? round(start, market.pricePrecision) : '')
    input.disabled = !!linked
    input.oninput = () => (this.form.priceText = input.value)
    const priceRow = document.createElement('label')
    priceRow.className = 'alert-field'
    priceRow.innerHTML = `<span>${tr('Precio')}</span>`
    priceRow.appendChild(input)
    box.appendChild(priceRow)
    if (linked) {
      const note = document.createElement('p')
      note.className = 'settings-note alert-linked'
      note.innerHTML = `${icon('link', 13)} `
      note.append(tr('Sigue a la línea: si la mueves, la alerta se mueve con ella.'))
      box.appendChild(note)
    }

    const seg = (options: Array<[string, string, string?, string?]>, value: string, set: (v: string) => void) => {
      const s = document.createElement('div')
      s.className = 'seg alert-seg'
      for (const [v, label, ic, tip] of options) {
        const b = document.createElement('button')
        b.className = v === value ? 'on' : ''
        b.innerHTML = `${ic ? icon(ic, 14) : ''}<span>${label}</span>`
        if (tip) b.title = tip
        b.onclick = () => {
          set(v)
          for (const x of s.children) x.classList.toggle('on', x === b)
        }
        s.appendChild(b)
      }
      return s
    }
    box.appendChild(seg(
      [
        ['cross', tr('Cruza'), COND_ICON.cross, tr('Cuando el precio cruza o toca el nivel, en cualquier dirección')],
        ['up', tr('Sube'), COND_ICON.up, tr('Cuando el precio sube hasta el nivel')],
        ['down', tr('Baja'), COND_ICON.down, tr('Cuando el precio baja hasta el nivel')]
      ],
      this.form.condition,
      v => (this.form.condition = v as AlertCondition)
    ))
    box.appendChild(seg(
      [
        ['once', tr('Una vez')],
        ['every', tr('Cada vez'), undefined, tr('Avisa cada vez que cruce, con al menos un minuto entre avisos')]
      ],
      this.form.repeat,
      v => (this.form.repeat = v as 'once' | 'every')
    ))

    const msg = document.createElement('input')
    msg.className = 'alert-msg'
    msg.maxLength = 120
    msg.placeholder = tr('Mensaje (opcional)')
    msg.value = this.form.message
    msg.oninput = () => (this.form.message = msg.value)
    box.appendChild(msg)

    const create = document.createElement('button')
    create.className = 'btn primary alert-create'
    create.innerHTML = `${icon('bell', 15)}<span>${tr('Crear alerta')}</span>`
    create.onclick = () => void this.create(input.value)
    const onEnter = (e: KeyboardEvent) => {
      if (e.key === 'Enter') void this.create(input.value)
    }
    input.onkeydown = onEnter
    msg.onkeydown = onEnter
    box.appendChild(create)
    return box
  }

  private async create(text: string): Promise<void> {
    const { market } = this.host.current()
    const linked = this.draft.drawing
    const price = linked ? linked.price : parsePrice(text)
    if (price === null) {
      toast(tr('Escribe un precio válido.'), 'error')
      return
    }
    primeSound()
    this.center.add({
      market,
      price,
      condition: this.form.condition,
      repeat: this.form.repeat,
      message: this.form.message.trim(),
      drawing: linked ? { key: linked.key, uid: linked.uid } : undefined
    })
    toast(tr('Alerta creada: {ticker} {cond} {price}', { ticker: market.ticker, cond: conditionLabel(this.form.condition).toLowerCase(), price: formatPrice(price, market.pricePrecision) }))
    this.draft = {}
    this.form.priceText = ''
    this.form.message = ''
    // Asked here because browsers only allow it right after a click.
    if (notifyState() === 'default') await askToNotify()
    this.render()
  }

  // ------------------------------------------------------------- the lists --

  private renderList(): void {
    const box = this.panel.querySelector('.alert-lists')
    if (!box) return
    box.innerHTML = ''
    const { market } = this.host.current()

    const h = document.createElement('h4')
    h.textContent = tr('Tus alertas')
    box.appendChild(h)
    // The market on screen first, then the rest by when they were made.
    const all = [...this.center.alerts].sort((a, b) =>
      Number(b.market.id === market.id) - Number(a.market.id === market.id) || Number(b.active) - Number(a.active) || a.created - b.created)
    if (!all.length) {
      const empty = document.createElement('p')
      empty.className = 'settings-note'
      empty.textContent = tr('Todavía no tienes alertas.')
      box.appendChild(empty)
    }
    for (const a of all) box.appendChild(this.row(a))

    if (this.center.hits.length) {
      const hh = document.createElement('h4')
      hh.textContent = tr('Recientes')
      box.appendChild(hh)
      for (const hit of this.center.hits.slice(0, 8)) {
        const r = document.createElement('div')
        r.className = 'alert-hit'
        const when = new Date(hit.at).toLocaleString(locale, { hour: '2-digit', minute: '2-digit', day: 'numeric', month: 'short' })
        const prec = this.center.alerts.find(a => a.id === hit.alertId)?.market.pricePrecision ?? 8
        r.innerHTML = `${icon(hit.last === hit.price ? 'bell' : hit.last > hit.price ? 'arrowUp' : 'arrowDown', 13)}<span></span><time></time>`
        ;(r.querySelector('span') as HTMLElement).textContent = hitText(hit.ticker, hit.price, hit.last, prec)
        ;(r.querySelector('time') as HTMLElement).textContent = when
        box.appendChild(r)
      }
    }

    const note = document.createElement('p')
    note.className = 'settings-note alert-note'
    const state = notifyState()
    note.textContent = tr('Avisan mientras Grafito esté abierto, aunque sea en otra pestaña o minimizado.')
    box.appendChild(note)
    if (state === 'denied' || state === 'unsupported') {
      const warn = document.createElement('p')
      warn.className = 'settings-note alert-note warn'
      warn.textContent = state === 'denied'
        ? tr('Las notificaciones están bloqueadas para Grafito en este navegador: verás el aviso dentro de Grafito.')
        : tr('Este navegador no muestra notificaciones: verás el aviso dentro de Grafito.')
      box.appendChild(warn)
    } else if (state === 'default' && this.center.alerts.length) {
      const ask = document.createElement('button')
      ask.className = 'btn alert-ask'
      ask.innerHTML = `${icon('bell', 14)}<span>${tr('Activar notificaciones')}</span>`
      ask.onclick = async () => {
        primeSound()
        await askToNotify()
        this.renderList()
      }
      box.appendChild(ask)
    }
  }

  private row(a: Alert): HTMLElement {
    const r = document.createElement('div')
    r.className = 'alert-row' + (a.active ? '' : ' off')
    const main = document.createElement('button')
    main.className = 'alert-main'
    main.title = tr('Ir al gráfico')
    main.innerHTML = `<span class="alert-ticker"></span><span class="alert-cond">${icon(COND_ICON[a.condition], 13)}<b></b>${a.drawing ? icon('link', 12) : ''}</span><small></small>`
    ;(main.querySelector('.alert-ticker') as HTMLElement).textContent = a.market.ticker
    ;(main.querySelector('b') as HTMLElement).textContent = formatPrice(a.price, a.market.pricePrecision)
    const state = a.active ? '' : a.fired ? tr('Disparada') : tr('Pausada')
    ;(main.querySelector('small') as HTMLElement).textContent = [state, a.message].filter(Boolean).join(' · ')
    main.onclick = () => {
      this.popup.close()
      this.host.openMarket(a.market)
    }
    const toggle = document.createElement('button')
    toggle.className = 'x-btn'
    toggle.innerHTML = icon(a.active ? 'pause' : 'play', 15)
    toggle.dataset.tip = a.active ? tr('Pausar') : tr('Reanudar')
    toggle.setAttribute('aria-label', toggle.dataset.tip)
    toggle.onclick = () => {
      primeSound()
      this.center.update(a.id, { active: !a.active, fired: a.active ? a.fired : undefined })
    }
    const del = document.createElement('button')
    del.className = 'x-btn'
    del.innerHTML = icon('trash', 15)
    del.dataset.tip = tr('Borrar alerta')
    del.setAttribute('aria-label', del.dataset.tip)
    del.onclick = () => this.center.remove(a.id)
    r.append(main, toggle, del)
    return r
  }
}

/** "BTC cruzó 60,000 hacia arriba". */
export function hitText(ticker: string, level: number, last: number, precision: number): string {
  const price = formatPrice(level, precision)
  if (last === level) return tr('{ticker} tocó {price}', { ticker, price })
  return last > level ? tr('{ticker} cruzó {price} hacia arriba', { ticker, price }) : tr('{ticker} cruzó {price} hacia abajo', { ticker, price })
}

/** "1.05274", "60,000.5" or "60000,5" → a number. */
export function parsePrice(text: string): number | null {
  let s = text.trim().replace(/\s/g, '')
  if (!s) return null
  // One comma and no dot: a decimal comma.
  if (/^[^.]*,[^,.]*$/.test(s) && !/^\d{1,3},\d{3}$/.test(s)) s = s.replace(',', '.')
  else s = s.replace(/,/g, '')
  const v = Number(s)
  return Number.isFinite(v) && v > 0 ? v : null
}

function round(v: number, precision: number): string {
  return v.toFixed(Math.max(0, Math.min(12, precision)))
}
