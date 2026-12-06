import type { Overlay } from 'klinecharts'
import type { DrawingManager, Look } from '../chart/drawings'
import { DEFAULT_TOOL_FAVORITES, TEXT_TOOLS, TOOL_GROUPS, TOOLS, toolByName, type ToolDef } from '../chart/overlays'
import { DRAW_COLORS } from '../chart/theme'
import { Favorites } from './favorites'
import { dialog } from './feedback'
import { icon } from './icons'
import { closeButton, panelHeader, placeBelow, Popup } from './popup'
import { num, t as tr } from '../i18n'
import { isTouchUi, onTouchUiChange } from './touchMode'

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T

const GROUPS_KEY = 'chartit:palette-groups'
const FOLD_KEY = 'chartit:rail-folded'

function vsep(): HTMLElement {
  const s = document.createElement('div')
  s.className = 'vsep'
  return s
}

/**
 * Bottom toolbar: on the left the "Dibujar" button, the cursor and the
 * starred tools; on the right magnet / undo / redo / hide / delete.
 * Plus the drawing palette (all tools by category) and the style bar of the
 * selected drawing.
 */
export class Dock {
  private tool = 'cursor'
  private favs = new Favorites('chartit:tool-favs', DEFAULT_TOOL_FAVORITES)
  private strip = $('tbTools')
  private actions = $('tbActions')
  private props = $('props')
  private palette = $('drawPalette')
  private paletteBody!: HTMLElement
  private paletteSearch!: HTMLInputElement
  private drawBtn!: HTMLButtonElement
  private popup!: Popup
  private countEl!: HTMLElement
  private hideBtn!: HTMLButtonElement
  /** Opens the selected drawing's settings (the gear). */
  onSettings: (() => void) | null = null
  private magnetBtn!: HTMLButtonElement
  /** Opens the list of drawings (wired in main). */
  listButton!: HTMLButtonElement
  private openGroups: Set<string>
  private propsDismissed = false
  /** Touch screens: opens the sheet with every tool (the rail's "+"). */
  private plusBtn!: HTMLButtonElement
  private paletteHint!: HTMLElement
  /** Called whenever the tool changes. */
  onToolChange: (() => void) | null = null
  /** Touch screens: the selected drawing's full menu, opened above a point. */
  onMore: ((o: Overlay, x: number, y: number) => void) | null = null
  private lastProps: [Overlay | null, Look | null] = [null, null]

  constructor(private dm: DrawingManager) {
    let saved: unknown = null
    try {
      saved = JSON.parse(localStorage.getItem(GROUPS_KEY) ?? 'null')
    } catch {
      /* defaults */
    }
    this.openGroups = new Set(Array.isArray(saved) ? (saved as string[]) : ['lines'])
    this.buildStrip()
    this.buildActions()
    this.buildPalette()
    this.favs.onChange(() => {
      this.renderStrip()
      this.renderPalette()
    })
    this.buildFold()
    onTouchUiChange(() => {
      if (this.popup.isOpen) this.popup.close()
      const [o, look] = this.lastProps
      this.showProps(o, look)
    })
  }

  get currentTool(): string {
    return this.tool
  }

  get paletteOpen(): boolean {
    return this.popup.isOpen
  }

  select(name: string): void {
    this.tool = name
    this.propsDismissed = false
    if (name === 'cursor') this.dm.cancelDrawing()
    else this.dm.startTool(name)
    this.renderStrip()
    if (this.popup.isOpen) this.renderPalette()
    if (!this.dm.selected) this.showProps(null, null)
    this.onToolChange?.()
  }

  setCount(n: number): void {
    this.countEl.innerHTML = tr('<b>{n}</b> dibujos · sin límite', { n: num(n) })
    this.hideBtn.innerHTML = icon(this.dm.allHidden() ? 'eyeOff' : 'eye', 20)
    this.hideBtn.classList.toggle('on', this.dm.allHidden())
  }

  // ------------------------------------------------------------ style bar --

  /** Selected drawing → its properties; no selection but a tool active → style of the next drawing. */
  showProps(o: Overlay | null, look: Look | null): void {
    this.lastProps = [o, look]
    if (o) this.propsDismissed = false
    if (!o && this.tool !== 'cursor') look = this.dm.look
    if (!look || this.propsDismissed) {
      this.props.hidden = true
      return
    }
    this.props.hidden = false
    this.props.innerHTML = ''
    const touch = isTouchUi()
    this.props.classList.toggle('sheet', touch)
    // On touch screens: colours and stroke on one row, what to do with the drawing on another.
    const styleRow = touch ? document.createElement('div') : this.props
    if (touch) {
      styleRow.className = 'props-row'
      this.props.appendChild(styleRow)
    }
    const add = (el: HTMLElement) => styleRow.appendChild(el)
    const sep = () => {
      const s = document.createElement('div')
      s.className = 'sep'
      add(s)
    }
    if (!o) {
      const hint = document.createElement('span')
      hint.className = 'label'
      hint.textContent = tr('Próximo dibujo')
      add(hint)
    }
    for (const c of DRAW_COLORS) {
      const b = document.createElement('button')
      b.className = 'swatch' + (c.toLowerCase() === look.color.toLowerCase() ? ' on' : '')
      b.style.background = c
      b.dataset.tip = tr('Color')
      b.onclick = () => this.dm.restyleSelected({ color: c })
      add(b)
    }
    const custom = document.createElement('label')
    custom.className = 'swatch custom' + (DRAW_COLORS.some(c => c.toLowerCase() === look.color.toLowerCase()) ? '' : ' on')
    custom.dataset.tip = tr('Otro color')
    const picker = document.createElement('input')
    picker.type = 'color'
    picker.value = look.color.length === 7 ? look.color : '#ffffff'
    picker.onchange = () => this.dm.restyleSelected({ color: picker.value })
    custom.appendChild(picker)
    add(custom)
    sep()
    for (const w of [1, 2, 3, 4]) {
      const b = this.pbtn(`<span class="weight" style="height:${w + 1}px"></span>`, tr('Grosor {w}', { w }), look.size === w)
      b.onclick = () => this.dm.restyleSelected({ size: w })
      add(b)
    }
    const dash = this.pbtn(icon('dash', 20), tr('Línea punteada'), look.dashed)
    dash.onclick = () => this.dm.restyleSelected({ dashed: !look.dashed })
    add(dash)
    const isText = o ? TEXT_TOOLS.has(o.name) : TEXT_TOOLS.has(this.tool)
    if (isText) {
      sep()
      for (const [px, label] of [[12, tr('Texto pequeño')], [14, tr('Texto mediano')], [18, tr('Texto grande')], [24, tr('Texto muy grande')]] as Array<[number, string]>) {
        const b = this.pbtn(`<span style="font-size:${Math.round(px * 0.75)}px;font-weight:700">A</span>`, label, (look.textSize ?? 14) === px)
        b.onclick = () => this.dm.restyleSelected({ textSize: px })
        add(b)
      }
    }
    if (o && touch) {
      this.props.appendChild(this.touchActions(o))
    } else if (o) {
      sep()
      if (this.onSettings) {
        const gear = this.pbtn(icon('gear', 20), tr('Ajustes de este dibujo (doble clic)'), false)
        gear.classList.add('gear')
        gear.onclick = () => this.onSettings?.()
        add(gear)
      }
      if (TEXT_TOOLS.has(o.name)) {
        const ed = this.pbtn(icon('edit', 20), tr('Editar texto'), false)
        ed.onclick = () => void this.dm.editSelectedText()
        add(ed)
      }
      const lock = this.pbtn(icon(o.lock ? 'lock' : 'unlock', 20), o.lock ? tr('Desbloquear') : tr('Bloquear'), o.lock)
      lock.onclick = () => this.dm.toggleLockSelected()
      add(lock)
      const del = this.pbtn(icon('trash', 20), tr('Borrar (Supr)'), false)
      del.classList.add('danger')
      del.onclick = () => this.dm.removeSelected()
      add(del)
    }
    sep()
    const x = closeButton(() => {
      this.propsDismissed = true
      this.props.hidden = true
    }, tr('Ocultar esta barra'))
    if (touch) {
      x.classList.add('props-x')
      this.props.appendChild(x)
      return
    }
    add(
      closeButton(() => {
        this.propsDismissed = true
        this.props.hidden = true
      }, tr('Ocultar esta barra'))
    )
  }

  /** Big labelled buttons for the drawing a finger selected. */
  private touchActions(o: Overlay): HTMLElement {
    const row = document.createElement('div')
    row.className = 'props-row props-acts'
    const act = (name: string, label: string, run: (b: HTMLButtonElement) => void, cls = '') => {
      const b = document.createElement('button')
      b.className = 'pact' + (cls ? ' ' + cls : '')
      b.innerHTML = `${icon(name, 20)}<span>${label}</span>`
      b.onclick = () => run(b)
      row.appendChild(b)
    }
    if (this.onSettings) act('gear', tr('Ajustes'), () => this.onSettings?.())
    if (TEXT_TOOLS.has(o.name)) act('edit', tr('Texto'), () => void this.dm.editSelectedText())
    act('copy', tr('Duplicar'), () => this.dm.duplicateSelected())
    act(o.lock ? 'lock' : 'unlock', o.lock ? tr('Desbloquear') : tr('Bloquear'), () => this.dm.toggleLockSelected(), o.lock ? 'on' : '')
    act('trash', tr('Borrar'), () => this.dm.removeSelected(), 'danger')
    if (this.onMore)
      act('more', tr('Más'), b => {
        const r = b.getBoundingClientRect()
        this.onMore?.(o, r.left + r.width / 2, r.top)
      })
    return row
  }

  private pbtn(html: string, tip: string, on: boolean): HTMLButtonElement {
    const b = document.createElement('button')
    b.className = 'pbtn' + (on ? ' on' : '')
    b.innerHTML = html
    b.dataset.tip = tip
    return b
  }

  // ---------------------------------------------------------- left strip --

  private toolButton(t: ToolDef): HTMLButtonElement {
    const b = document.createElement('button')
    b.className = 'tool'
    b.innerHTML = icon(t.name, 20)
    b.dataset.tool = t.name
    b.dataset.tip = t.label
    if (t.key) b.dataset.key = t.key
    b.onclick = () => this.select(this.tool === t.name && t.name !== 'cursor' ? 'cursor' : t.name)
    return b
  }

  private buildStrip(): void {
    this.drawBtn = $<HTMLButtonElement>('drawBtn')
    this.drawBtn.innerHTML = `${icon('draw', 18)}<span>${tr('Dibujos')}</span>`
    this.renderStrip()
  }

  private renderStrip(): void {
    this.strip.innerHTML = ''
    const cursor = toolByName('cursor') as ToolDef
    const list = this.favs.list().map(toolByName).filter((t): t is ToolDef => !!t)
    this.strip.appendChild(this.toolButton(cursor))
    this.strip.appendChild(vsep())
    for (const t of list) this.strip.appendChild(this.toolButton(t))
    // The tool in use is shown even if it is not starred.
    if (this.tool !== 'cursor' && !this.favs.has(this.tool)) {
      const t = toolByName(this.tool)
      if (t) {
        const b = this.toolButton(t)
        b.classList.add('temp')
        this.strip.appendChild(b)
      }
    }
    this.strip.querySelectorAll<HTMLElement>('[data-tool]').forEach(b => b.classList.toggle('on', b.dataset.tool === this.tool))
  }

  // ------------------------------------------------------------- actions --

  private actionBtn(name: string, tip: string, key?: string): HTMLButtonElement {
    const b = document.createElement('button')
    b.className = 'tool'
    b.innerHTML = icon(name, 20)
    b.dataset.tip = tip
    if (key) b.dataset.key = key
    this.actions.appendChild(b)
    return b
  }

  /** Lights the magnet button while it is on (also while Ctrl is held). */
  syncMagnet(): void {
    this.magnetBtn.classList.toggle('on', this.dm.magnetActive)
  }

  private buildActions(): void {
    this.countEl = document.createElement('div')
    this.countEl.className = 'count'
    this.actions.appendChild(this.countEl)
    this.actions.appendChild(vsep())
    this.plusBtn = this.actionBtn('plus', tr('Todas las herramientas'))
    this.plusBtn.classList.add('touch-only', 'all-tools')

    const magnet = this.actionBtn('magnet', tr('Imán: pega los puntos a las velas (o mantén Ctrl)'))
    magnet.classList.add('toggle')
    this.magnetBtn = magnet
    magnet.onclick = () => {
      this.dm.setMagnet(!this.dm.magnet)
      this.syncMagnet()
    }
    const stay = this.actionBtn('stay', tr('Seguir dibujando con la misma herramienta'))
    stay.classList.add('toggle')
    stay.onclick = () => {
      this.dm.stayInTool = !this.dm.stayInTool
      stay.classList.toggle('on', this.dm.stayInTool)
    }
    this.hideBtn = this.actionBtn('eye', tr('Ocultar / mostrar todos los dibujos'))
    this.hideBtn.classList.add('toggle')
    this.hideBtn.onclick = () => this.dm.setAllVisible(this.dm.allHidden())
    this.listButton = this.actionBtn('layers', tr('Lista de dibujos'))
    this.listButton.classList.add('toggle')
    this.actions.appendChild(vsep())
    this.actionBtn('undo', tr('Deshacer'), 'Ctrl+Z').onclick = () => this.dm.undo()
    this.actionBtn('redo', tr('Rehacer'), 'Ctrl+Y').onclick = () => this.dm.redo()
    this.actions.appendChild(vsep())
    const trash = this.actionBtn('trash', tr('Borrar todos los dibujos de este símbolo'))
    trash.classList.add('danger')
    trash.onclick = async () => {
      const n = this.dm.count()
      if (n === 0) return
      const ok = await dialog({
        title: tr('Borrar todos los dibujos'),
        message: tr('Se borrarán los {n} dibujos de este símbolo. Puedes recuperarlos con Deshacer (Ctrl+Z) mientras no cambies de símbolo.', { n }),
        ok: tr('Borrar todo'),
        danger: true
      })
      if (ok !== null) this.dm.clearAll()
    }
    this.setCount(0)
  }

  /** Touch screens: the rail folds away for a full-width chart; a pencil brings it back. */
  private buildFold(): void {
    const folded = localStorage.getItem(FOLD_KEY) === '1'
    document.body.classList.toggle('rail-folded', folded)
    const fold = this.actionBtn('fold', tr('Plegar la barra'))
    fold.classList.add('touch-only', 'rail-fold')
    const reopen = document.createElement('button')
    reopen.className = 'rail-open'
    reopen.innerHTML = icon('draw', 20)
    reopen.dataset.tip = tr('Mostrar las herramientas')
    this.strip.closest('.chart-wrap')?.appendChild(reopen)
    const set = (on: boolean) => {
      document.body.classList.toggle('rail-folded', on)
      try {
        localStorage.setItem(FOLD_KEY, on ? '1' : '0')
      } catch {
        /* this visit only */
      }
      window.dispatchEvent(new Event('resize'))
    }
    fold.onclick = () => set(true)
    reopen.onclick = () => set(false)
  }

  // ------------------------------------------------------------- palette --

  private buildPalette(): void {
    this.paletteSearch = document.createElement('input')
    this.paletteSearch.type = 'search'
    this.paletteSearch.placeholder = tr('Buscar herramienta…')
    this.paletteSearch.className = 'panel-search'
    this.paletteSearch.oninput = () => this.renderPalette()
    this.paletteSearch.onkeydown = e => {
      if (e.key === 'Enter') {
        const first = this.paletteBody.querySelector<HTMLElement>('.prow')
        first?.click()
      }
    }
    this.popup = new Popup(this.palette, [this.drawBtn, this.plusBtn], {
      onOpen: () => {
        this.paletteSearch.value = ''
        const touch = isTouchUi()
        this.palette.classList.toggle('sheet', touch)
        this.paletteHint.innerHTML = touch
          ? tr('Toca {star} para tenerla siempre en la barra lateral.', { star: icon('star', 13) })
          : tr('Toca {star} para tenerla siempre en la barra de abajo.', { star: icon('star', 13) })
        this.renderPalette()
        if (touch) {
          // A sheet from the bottom; no keyboard popping up over it.
          this.palette.style.top = this.palette.style.left = ''
        } else {
          placeBelow(this.palette, this.drawBtn)
          this.paletteSearch.focus()
        }
      }
    })
    this.palette.append(panelHeader(tr('Herramientas de dibujo'), () => this.popup.close()))
    const searchWrap = document.createElement('div')
    searchWrap.className = 'panel-search-wrap'
    searchWrap.innerHTML = icon('search', 16)
    searchWrap.appendChild(this.paletteSearch)
    const hint = document.createElement('div')
    hint.className = 'panel-hint'
    this.paletteHint = hint
    this.paletteBody = document.createElement('div')
    this.paletteBody.className = 'panel-body'
    this.palette.append(searchWrap, hint, this.paletteBody)
  }

  private renderPalette(): void {
    const q = this.paletteSearch.value.trim().toLowerCase()
    const body = this.paletteBody
    body.innerHTML = ''
    const touch = isTouchUi()
    for (const g of TOOL_GROUPS) {
      const tools = TOOLS.filter(t => t.group === g.id && (!q || t.label.toLowerCase().includes(q)))
      if (tools.length === 0) continue
      const open = q !== '' || touch || this.openGroups.has(g.id)
      const head = document.createElement('button')
      head.className = 'pgroup' + (open ? ' open' : '')
      const starred = tools.filter(t => this.favs.has(t.name)).length
      head.innerHTML = `${icon('caret', 14)}<span>${g.label}</span><small>${starred ? `${starred} ★` : ''}</small>`
      head.onclick = () => {
        if (isTouchUi()) return
        if (this.openGroups.has(g.id)) this.openGroups.delete(g.id)
        else this.openGroups.add(g.id)
        localStorage.setItem(GROUPS_KEY, JSON.stringify([...this.openGroups]))
        this.renderPalette()
      }
      body.appendChild(head)
      if (!open) continue
      const grid = document.createElement('div')
      grid.className = 'pgrid'
      for (const t of tools) grid.appendChild(this.paletteRow(t))
      body.appendChild(grid)
    }
    if (!body.childElementCount) {
      const none = document.createElement('div')
      none.className = 'panel-empty'
      none.textContent = tr('Ninguna herramienta se llama así.')
      body.appendChild(none)
    }
  }

  private paletteRow(t: ToolDef): HTMLElement {
    const row = document.createElement('div')
    row.className = 'prow' + (this.tool === t.name ? ' on' : '')
    row.tabIndex = 0
    row.innerHTML = `${icon(t.name, 18)}<span class="prow-label">${t.label}</span>${t.key ? `<kbd>${t.key.toUpperCase()}</kbd>` : ''}`
    const star = document.createElement('button')
    const fav = this.favs.has(t.name)
    star.className = 'star-btn' + (fav ? ' on' : '')
    star.innerHTML = icon('star', 15)
    star.dataset.tip = fav ? tr('Quitar de la barra') : tr('Tener siempre en la barra')
    star.onclick = e => {
      e.stopPropagation()
      this.favs.toggle(t.name)
    }
    row.appendChild(star)
    row.onclick = () => {
      this.popup.close()
      this.select(t.name)
    }
    row.onkeydown = e => {
      if (e.key === 'Enter') row.click()
    }
    return row
  }
}
