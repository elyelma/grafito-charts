import { adapterOf, PROVIDERS, providerOf, searchMarkets, type ProviderId } from '../data/registry'
import type { Market } from '../data/types'
import { CATEGORY_LABEL } from '../data/util'
import { icon } from './icons'
import { marketName, num, t as tr } from '../i18n'

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T

const CHIPS: Array<[string, string]> = [['all', tr('Todo')], ...Object.entries(CATEGORY_LABEL)]
const PROVIDER_KEY = 'chartit:search-provider'

export class SymbolSearch {
  private markets: Market[] = []
  private results: Market[] = []
  private active = 0
  private category = 'all'
  private provider: ProviderId | 'all' = PROVIDERS.some(p => p.id === localStorage.getItem(PROVIDER_KEY))
    ? (localStorage.getItem(PROVIDER_KEY) as ProviderId)
    : 'all'
  private root = $('searchModal')
  private input = $<HTMLInputElement>('searchInput')
  private list = $('searchResults')

  constructor(
    private onPick: (m: Market) => void,
    /** "Mi lista": the star on each result adds or removes the market. */
    private list_: { has: (id: string) => boolean; toggle: (m: Market) => void }
  ) {
    $('searchIcon').innerHTML = icon('search')
    $('searchClose').innerHTML = icon('close', 18)
    $('searchClose').onclick = () => this.close()
    const chips = $('searchChips')
    for (const [id, label] of CHIPS) {
      const b = document.createElement('button')
      b.textContent = label
      b.dataset.cat = id
      b.onclick = () => {
        this.category = id
        this.render()
        this.input.focus()
      }
      chips.appendChild(b)
    }
    // Which exchange: remembered, since people tend to stick to theirs.
    const provs = $('searchProviders')
    const lab = document.createElement('span')
    lab.className = 'chips-label'
    lab.textContent = tr('Proveedor')
    provs.appendChild(lab)
    for (const [id, label] of [['all', tr('Todos')], ...PROVIDERS.map(p => [p.id, p.label])] as Array<[ProviderId | 'all', string]>) {
      const b = document.createElement('button')
      b.textContent = label
      b.dataset.prov = id
      if (id !== 'all') b.className = `prov ${id}`
      b.onclick = () => {
        this.provider = id
        localStorage.setItem(PROVIDER_KEY, id)
        this.active = 0
        this.render()
        this.input.focus()
      }
      provs.appendChild(b)
    }
    this.input.addEventListener('input', () => {
      this.active = 0
      this.render()
    })
    this.input.addEventListener('keydown', e => {
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault()
        this.move(e.key === 'ArrowDown' ? 1 : -1)
      } else if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
        // Ctrl+Enter stars the highlighted market without leaving the search.
        e.preventDefault()
        const m = this.results[this.active]
        if (m) {
          this.list_.toggle(m)
          this.render()
          this.highlight()
        }
      } else if (e.key === 'Enter') {
        e.preventDefault()
        const m = this.results[this.active]
        if (m) this.pick(m)
      } else if (e.key === 'Escape') {
        this.close()
      }
    })
    this.root.addEventListener('mousedown', e => {
      if (e.target === this.root) this.close()
    })
  }

  private unavailable: string[] = []

  /** Sources that did not answer (blocked in this region or down). */
  setUnavailable(labels: string[]): void {
    this.unavailable = labels
    this.setMarkets(this.markets, false)
  }

  setMarkets(ms: Market[], loading: boolean): void {
    this.markets = ms
    $('searchFoot').textContent = loading
      ? tr('Cargando catálogo de símbolos…')
      : tr('{n} mercados · ↑↓ para moverte, Enter para abrir', { n: num(ms.length) }) +
        (this.unavailable.length ? ' · ' + tr('No disponible desde aquí: {list}', { list: this.unavailable.join(', ') }) : '')
    if (!this.root.hidden) this.render()
  }

  open(initial = ''): void {
    this.root.hidden = false
    this.input.value = initial
    this.active = 0
    this.render()
    this.input.focus()
  }

  close(): void {
    this.root.hidden = true
  }

  get isOpen(): boolean {
    return !this.root.hidden
  }

  private pick(m: Market): void {
    this.close()
    this.onPick(m)
  }

  private move(d: number): void {
    if (this.results.length === 0) return
    this.active = (this.active + d + this.results.length) % this.results.length
    this.highlight()
  }

  private highlight(): void {
    this.list.querySelectorAll('.result').forEach((el, i) => el.classList.toggle('active', i === this.active))
    this.list.querySelector('.result.active')?.scrollIntoView({ block: 'nearest' })
  }

  private render(): void {
    $('searchChips').querySelectorAll<HTMLButtonElement>('button').forEach(b => b.classList.toggle('on', b.dataset.cat === this.category))
    $('searchProviders').querySelectorAll<HTMLButtonElement>('button').forEach(b => b.classList.toggle('on', b.dataset.prov === this.provider))
    this.results = searchMarkets(this.markets, this.input.value, this.category, this.provider)
    this.list.innerHTML = ''
    if (this.results.length === 0) {
      const div = document.createElement('div')
      div.className = 'no-results'
      div.textContent = this.markets.length === 0 ? tr('Cargando…') : tr('Sin resultados. Prueba con otro nombre (ej. "oro", "nasdaq", "EURUSD").')
      this.list.appendChild(div)
      return
    }
    const frag = document.createDocumentFragment()
    let group = ''
    this.results.forEach((m, i) => {
      // A heading where each exchange's markets begin.
      const p = providerOf(m.source)
      if (p !== group) {
        group = p
        const h = document.createElement('div')
        h.className = `r-group ${p}`
        h.textContent = PROVIDERS.find(x => x.id === p)?.label ?? p
        frag.appendChild(h)
      }
      const row = document.createElement('div')
      row.className = 'result' + (i === this.active ? ' active' : '')
      const star = document.createElement('button')
      const paint = () => {
        const on = this.list_.has(m.id)
        star.className = 'star-btn r-star' + (on ? ' on' : '')
        star.dataset.tip = on ? tr('Quitar de la lista') : tr('Añadir a la lista')
        star.setAttribute('aria-label', star.dataset.tip)
        star.setAttribute('aria-pressed', String(on))
      }
      star.innerHTML = icon('star', 16)
      paint()
      star.onclick = e => {
        e.stopPropagation()
        this.list_.toggle(m)
        paint()
        this.input.focus()
      }
      const left = document.createElement('div')
      const t = document.createElement('span')
      t.className = 'r-ticker'
      t.textContent = m.ticker
      const n = document.createElement('span')
      n.className = 'r-name'
      n.textContent = marketName(m.name)
      left.append(t, n)
      const cat = document.createElement('span')
      cat.className = 'r-cat'
      cat.textContent = CATEGORY_LABEL[m.category] + (m.kind === 'perp' ? ' · perp' : '')
      const src = document.createElement('span')
      src.className = `r-src ${m.source}`
      src.textContent = adapterOf(m.source).label
      row.append(star, left, cat, src)
      row.onmouseenter = () => {
        this.active = i
        this.highlight()
      }
      row.onclick = () => this.pick(m)
      frag.appendChild(row)
    })
    this.list.appendChild(frag)
  }
}
