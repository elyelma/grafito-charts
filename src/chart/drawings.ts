import { levelOf } from '../alerts/logic'
import { getSupportedOverlays, type Chart, type Coordinate, type DeepPartial, type Overlay, type OverlayCreate, type OverlayMode, type OverlayPerformEventParams, type OverlayStyle, type Point } from 'klinecharts'
import { drawingsDb } from '../store/db'
import { shiftPoints } from './nudge'
import { parseTfRule, tfAllows, type TfRule, type TfShow } from './tfVisibility'
import { FREEHAND_TOOLS, setActiveDrawing, POSITION_DEFAULT, POSITION_TOOLS, TEXT_TOOLS, withHandles } from './overlays'
import { DRAW_COLORS, drawingStyles } from './theme'

const GROUP = 'drawings'
/** Read lazily: our own overlays register when overlays.ts loads. */
const KNOWN_OVERLAYS = { has: (name: string) => getSupportedOverlays().includes(name) }
const TOOL_LOOKS_KEY = 'chartit:tool-looks'
const MERGED_KEY = 'chartit:merged-markets'

/** Markets whose own drawings were already merged into their shared asset. */
function readMerged(): Set<string> {
  try {
    const v = JSON.parse(localStorage.getItem(MERGED_KEY) ?? '[]') as unknown
    return new Set(Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [])
  } catch {
    return new Set()
  }
}

function writeMerged(set: Set<string>): void {
  try {
    localStorage.setItem(MERGED_KEY, JSON.stringify([...set]))
  } catch {
    /* storage full: merging again later is harmless (duplicates are skipped) */
  }
}

/** Identity of a drawing on the chart by what it is, not by its id (ids change on every load). */
function contentKey(o: Overlay): string {
  return JSON.stringify([o.name, o.points.map(p => [p.timestamp ?? 0, p.value ?? 0]), o.extendData ?? null])
}

/** Identity of a drawing for de-duplication when merging. */
function sameDrawing(d: SavedDrawing): string {
  return JSON.stringify([d?.name, d?.points, d?.extendData])
}

function readToolLooks(): Record<string, Look> {
  try {
    const raw = JSON.parse(localStorage.getItem(TOOL_LOOKS_KEY) ?? '{}') as Record<string, Look>
    const out: Record<string, Look> = {}
    for (const [k, v] of Object.entries(raw ?? {})) {
      if (v && typeof v.color === 'string' && typeof v.size === 'number') out[k] = { color: v.color, size: v.size, dashed: !!v.dashed, textSize: v.textSize }
    }
    return out
  } catch {
    return {}
  }
}
const FINISHED = -1

/** Tools whose first two points Shift lines up (flat, upright or at 45°). */
const ALIGN_TOOLS = new Set(['segment', 'rayLine', 'straightLine', 'ciArrow', 'parallelStraightLine', 'priceChannelLine', 'fibonacciLine', 'ciMeasure'])
const HISTORY_MAX = 200

export interface SavedDrawing {
  name: string
  points: Array<Pick<Point, 'timestamp' | 'value'>>
  styles: DeepPartial<OverlayStyle> | null
  extendData: unknown
  lock: boolean
  visible: boolean
  zLevel?: number
  /** Grafito's own style memo so the properties bar can show it */
  look?: Look
  /** Stable id: survives reloads and undo, so an alert can follow the drawing. */
  uid?: string
  /** Timeframes it shows on; none: all of them. */
  tf?: TfRule
}

export interface Look {
  color: string
  size: number
  dashed: boolean
  /** Font size of text drawings */
  textSize?: number
}

function styleOf(l: Look) {
  return drawingStyles(l.color, l.size, l.dashed, l.textSize ?? 14)
}

export interface DrawingEvents {
  onCountChange(count: number): void
  onSelect(overlay: Overlay | null, look: Look | null): void
  onToolDone(): void
  onTextRequest(current: string): Promise<string | null>
  /** Right click on a drawing (it is already selected). */
  onContextMenu?(overlay: Overlay): void
  /** Saving to the browser failed (disk full, private mode…). */
  onSaveError?(err: unknown): void
  /** Double click on a drawing that is not a text: open its settings. */
  onSettings?(overlay: Overlay): void
  /**
   * The drawings of list `key` were loaded or changed: the price of each
   * horizontal one, by its stable id.
   */
  onLevels?(key: string, levels: Map<string, number>): void
}

/**
 * Owns every drawing on the chart: creation, persistence per market (shared
 * across timeframes), undo/redo and bulk actions. There is no limit on how many.
 */
export class DrawingManager {
  private marketId: string | null = null
  private pendingRestore: SavedDrawing[] | null = null
  private undoStack: string[] = []
  private redoStack: string[] = []
  private lastSnapshot = '[]'
  private saveTimer: ReturnType<typeof setTimeout> | null = null
  private selectedId: string | null = null
  private looks = new Map<string, Look>()
  /** Overlay id → stable id. */
  private uids = new Map<string, string>()
  /**
   * Our own record of each drawing's stacking order. The library bumps a
   * hovered drawing to the top by rewriting its zLevel, so that field cannot
   * be trusted when saving.
   */
  private zs = new Map<string, number>()
  /** Saved drawings this version cannot show (e.g. from a newer backup): kept as-is. */
  private unknown: SavedDrawing[] = []
  /** While true, removals/creations we trigger ourselves are not recorded. */
  private muted = false

  /** Replay start: drawings made before the replay that reach past it stay hidden. */
  private replayClock: number | null = null
  /** Per list, the drawings it already had when the replay first showed it. */
  private replayBefore = new Map<string, Set<string>>()
  /**
   * Drawings hidden for now, by the replay or by their timeframes → the
   * visibility they really have (what gets saved).
   */
  private spoilers = new Map<string, boolean>()
  /** How many of those the replay hides. */
  private replayHidden = 0
  /** Drawings that show only on some timeframes. */
  private tfRules = new Map<string, TfRule>()
  /** The chart's timeframe. */
  private tfNow: { ms: number; label: string } | null = null

  private activeTool: string | null = null
  private toolLooks: Record<string, Look> = readToolLooks()

  magnet = false
  stayInTool = false
  /** Keys held right now: Ctrl = magnet, Shift = line up. */
  private held = { ctrl: false, shift: false }
  look: Look = { color: DRAW_COLORS[0], size: 2, dashed: false }

  constructor(private chart: Chart, private ev: DrawingEvents) {}

  // ---------------------------------------------------------------- market --

  /**
   * Loads the drawings stored under `id`. When drawings are shared by asset,
   * `seedIds` are the asset's markets on every exchange: drawings each of them
   * had on its own are merged in once (and the originals are left untouched).
   */
  async setMarket(id: string, seedIds: string[] = []): Promise<void> {
    this.flushSave()
    this.marketId = id
    this.silently(() => this.chart.removeOverlay({ groupId: GROUP }))
    this.looks.clear()
    this.uids.clear()
    this.zs.clear()
    this.tfRules.clear()
    this.unknown = []
    this.select(null)
    this.undoStack = []
    this.redoStack = []
    let stored = await drawingsDb.get<SavedDrawing[]>(this.key(id)).catch(() => undefined)
    const merged = readMerged()
    const pending = seedIds.filter(s => s !== id && !merged.has(s))
    if (pending.length) {
      const list: SavedDrawing[] = Array.isArray(stored) ? [...stored] : []
      const seen = new Set(list.map(sameDrawing))
      let added = 0
      for (const sid of pending) {
        const own = await drawingsDb.get<SavedDrawing[]>(this.key(sid)).catch(() => null)
        if (own === null) continue // read failed: try again next time
        merged.add(sid)
        for (const d of Array.isArray(own) ? own : []) {
          const k = sameDrawing(d)
          if (seen.has(k)) continue
          seen.add(k)
          list.push(d)
          added++
        }
      }
      writeMerged(merged)
      if (added) {
        stored = list
        drawingsDb.put(this.key(id), list).catch(err => this.ev.onSaveError?.(err))
      }
    }
    const saved = Array.isArray(stored) ? stored : []
    if (this.marketId !== id) return
    this.lastSnapshot = JSON.stringify(saved)
    this.savedSnap.set(this.key(id), this.lastSnapshot)
    this.pendingRestore = saved
    this.ev.onCountChange(saved.length)
  }

  /** Call once the first candles of the market are on screen. */
  dataReady(): void {
    if (!this.pendingRestore) return
    const list = this.pendingRestore
    this.pendingRestore = null
    this.apply(list)
  }

  // ----------------------------------------------------------------- tools --

  startTool(name: string): void {
    this.cancelDrawing()
    this.activeTool = name
    // Each tool remembers the style it was last given.
    const look = { ...(this.toolLooks[name] ?? this.look) }
    this.look = { ...look }
    const create: OverlayCreate = {
      name,
      groupId: GROUP,
      mode: this.mode(),
      styles: styleOf(look),
      ...this.handlers()
    }
    const id = this.chart.createOverlay(create)
    if (typeof id === 'string') {
      this.looks.set(id, look)
      this.decorate(id)
    }
  }

  /** The drawing being placed: the point that comes next and how many it takes. */
  drawingProgress(): { name: string; next: number; total: number } | null {
    const o = this.chart.getOverlays({ groupId: GROUP }).find(x => x.currentStep !== FINISHED)
    if (!o) return null
    const total = Math.max(1, o.totalStep - 1)
    return { name: o.name, next: Math.min(total, Math.max(1, o.currentStep)), total }
  }

  /** Removes a drawing that was started but not finished. */
  cancelDrawing(): void {
    for (const o of this.chart.getOverlays({ groupId: GROUP })) {
      if (o.currentStep !== FINISHED) this.chart.removeOverlay({ id: o.id })
    }
  }

  setMagnet(on: boolean): void {
    this.magnet = on
    this.applyMode()
  }

  /** Magnet on, by the button or by holding Ctrl. */
  get magnetActive(): boolean {
    return this.magnet || this.held.ctrl
  }

  /** Ctrl held: strong magnet. Shift held: lines snap flat, upright or to 45°. */
  setHeldKeys(keys: { ctrl?: boolean; shift?: boolean }): void {
    const ctrl = this.held.ctrl
    Object.assign(this.held, keys)
    if (ctrl !== this.held.ctrl) this.applyMode()
  }

  private mode(): OverlayMode {
    return this.held.ctrl ? 'strong_magnet' : this.magnet ? 'weak_magnet' : 'normal'
  }

  /** Every drawing, the one in progress too, so it applies mid-gesture. */
  private applyMode(): void {
    const mode = this.mode()
    for (const o of this.chart.getOverlays({ groupId: GROUP })) this.chart.overrideOverlay({ id: o.id, mode })
  }

  /** Hooks the line-up behaviour into a line drawing (the library calls these as points move). */
  private decorate(id: string): void {
    const o = this.chart.getOverlays({ id })[0] as (Overlay & Record<string, unknown>) | undefined
    if (!o || !ALIGN_TOOLS.has(o.name)) return
    for (const hook of ['performEventMoveForDrawing', 'performEventPressedMove'] as const) {
      const own = o[hook] as ((p: OverlayPerformEventParams) => void) | null
      o[hook] = (p: OverlayPerformEventParams) => {
        if (this.held.shift) this.align(o, p)
        own?.call(o, p)
      }
    }
  }

  /** Moves the point being dragged so the line from the other end is flat, upright or at 45° on screen. */
  private align(o: Overlay, p: OverlayPerformEventParams): void {
    const i = p.performPointIndex
    const other = i === 0 ? p.points[1] : i === 1 ? p.points[0] : undefined
    const me = p.performPoint
    if (!other || other.value === undefined || me.value === undefined) return
    const [a, b] = this.chart.convertToPixel([other, me], { paneId: o.paneId }) as Coordinate[]
    if (!a || !b) return
    const dx = b.x - a.x
    const dy = b.y - a.y
    const angle = Math.round(Math.atan2(dy, dx) / (Math.PI / 4)) * (Math.PI / 4)
    const cos = Math.round(Math.cos(angle))
    const sin = Math.round(Math.sin(angle))
    if (sin === 0) {
      me.value = other.value
    } else if (cos === 0) {
      me.timestamp = other.timestamp
      me.dataIndex = other.dataIndex
    } else {
      const y = a.y + sin * Math.abs(dx)
      const v = (this.chart.convertFromPixel([{ x: b.x, y }], { paneId: o.paneId }) as Array<Partial<Point>>)[0]?.value
      if (v !== undefined) me.value = v
    }
  }

  // -------------------------------------------------------------- selection --

  get selected(): string | null {
    return this.selectedId
  }

  private select(id: string | null): void {
    const was = this.selectedId
    this.selectedId = id
    setActiveDrawing(id)
    // Positions draw their tags only when selected: repaint the one that changed.
    for (const x of [was, id]) {
      const o = x ? this.chart.getOverlays({ id: x })[0] : undefined
      if (o && POSITION_TOOLS.has(o.name)) this.chart.overrideOverlay({ id: o.id, extendData: o.extendData })
    }
    const o = id ? this.chart.getOverlays({ id })[0] ?? null : null
    this.ev.onSelect(o, o ? this.looks.get(o.id) ?? this.look : null)
  }

  restyleSelected(patch: Partial<Look>): void {
    const id = this.selectedId
    if (!id) {
      // No selection: this becomes the style of the drawing in progress / the next one.
      this.look = { ...this.look, ...patch }
      if (this.activeTool) this.rememberToolLook(this.activeTool, this.look)
      for (const o of this.chart.getOverlays({ groupId: GROUP })) {
        if (o.currentStep === FINISHED) continue
        this.looks.set(o.id, { ...this.look })
        this.chart.overrideOverlay({ id: o.id, styles: styleOf(this.look) })
      }
      this.ev.onSelect(null, null)
      return
    }
    const look = { ...(this.looks.get(id) ?? this.look), ...patch }
    this.looks.set(id, look)
    this.look = { ...look }
    const name = this.chart.getOverlays({ id })[0]?.name
    if (name) this.rememberToolLook(name, look)
    this.chart.overrideOverlay({ id, styles: styleOf(look) })
    this.commit()
    this.select(id)
  }

  private rememberToolLook(name: string, look: Look): void {
    this.toolLooks[name] = { ...look }
    try {
      localStorage.setItem(TOOL_LOOKS_KEY, JSON.stringify(this.toolLooks))
    } catch {
      /* storage full: keep it for this session */
    }
  }

  // ----------------------------------------------------------- list panel --

  /** Finished drawings of this market, newest first. */
  list(): Overlay[] {
    return this.own().reverse()
  }

  lookOf(id: string): Look {
    return this.looks.get(id) ?? this.look
  }

  setVisible(id: string, visible: boolean): void {
    this.chart.overrideOverlay({ id, visible })
    this.commit()
  }

  setLocked(id: string, lock: boolean): void {
    this.chart.overrideOverlay({ id, lock })
    this.commit()
  }

  removeById(id: string): void {
    this.chart.removeOverlay({ id })
    if (this.selectedId === id) this.select(null)
  }

  /** Scrolls the chart so the drawing's first point is in view. */
  focus(id: string): void {
    const ts = this.chart.getOverlays({ id })[0]?.points[0]?.timestamp
    if (ts) this.chart.scrollToTimestamp(ts, 300)
  }

  toggleLockSelected(): void {
    const o = this.selectedId ? this.chart.getOverlays({ id: this.selectedId })[0] : undefined
    if (!o) return
    this.chart.overrideOverlay({ id: o.id, lock: !o.lock })
    this.commit()
    this.select(o.id)
  }

  removeSelected(): void {
    if (!this.selectedId) return
    this.chart.removeOverlay({ id: this.selectedId })
    this.select(null)
  }

  /**
   * Moves the selected drawing by whole candles (the arrow keys). Returns
   * false when there is nothing to move (none selected, or it is locked).
   */
  nudgeSelected(bars: number): boolean {
    const o = this.selectedOverlay()
    if (!o || o.lock) return false
    const data = this.chart.getDataList()
    if (data.length < 2) return false
    const points = shiftPoints(
      o.points,
      data.map(d => d.timestamp),
      bars
    )
    if (!points) return false
    this.chart.overrideOverlay({ id: o.id, points })
    this.commit()
    this.select(o.id)
    return true
  }

  /** Copy of the selected drawing, a little to the right and up. */
  duplicateSelected(): void {
    const o = this.selectedOverlay()
    if (!o) return
    const px = this.chart.convertToPixel(o.points, { paneId: o.paneId }) as Array<{ x?: number; y?: number }>
    const moved = this.chart.convertFromPixel(
      px.map(p => ({ x: (p.x ?? 0) + 24, y: (p.y ?? 0) - 24 })),
      { paneId: o.paneId }
    ) as Array<Partial<Point>>
    const look = { ...(this.looks.get(o.id) ?? this.look) }
    const id = this.chart.createOverlay({
      name: o.name,
      groupId: GROUP,
      points: moved.map(p => ({ timestamp: p.timestamp, value: p.value })),
      styles: o.styles,
      extendData: o.extendData,
      zLevel: this.zOf(o.id),
      mode: this.mode(),
      ...this.handlers()
    })
    if (typeof id === 'string') {
      this.decorate(id)
      this.looks.set(id, look)
      this.zs.set(id, this.zOf(o.id))
      const rule = this.tfRules.get(o.id)
      if (rule) this.tfRules.set(id, rule)
      this.commit()
      this.select(id)
    }
  }

  hideSelected(): void {
    const o = this.selectedOverlay()
    if (!o) return
    this.chart.overrideOverlay({ id: o.id, visible: false })
    this.select(null)
    this.commit()
  }

  /** Brings the selected drawing above (or below) every other one. */
  reorderSelected(front: boolean): void {
    const o = this.selectedOverlay()
    if (!o) return
    let z = 0
    for (const x of this.finished()) {
      if (x.id === o.id) continue
      const v = this.zOf(x.id)
      z = front ? Math.max(z, v + 1) : Math.min(z, v - 1)
    }
    this.zs.set(o.id, z)
    this.chart.overrideOverlay({ id: o.id, zLevel: z })
    // While hovered, the library restores this value when the mouse leaves.
    ;(o as unknown as { setPrevZLevel?: (z: number) => void }).setPrevZLevel?.(z)
    this.commit()
  }

  private zOf(id: string): number {
    return this.zs.get(id) ?? 0
  }

  /** The selected drawing, if any. */
  selectedOverlay(): Overlay | undefined {
    return this.selectedId ? this.chart.getOverlays({ id: this.selectedId })[0] : undefined
  }

  /** Changes the selected drawing's points or own settings (its gear panel), as one undo step. */
  updateSelected(patch: { points?: Array<Partial<Point>>; extendData?: unknown }): void {
    const o = this.selectedOverlay()
    if (!o) return
    const change: Partial<OverlayCreate> & { id: string } = { id: o.id }
    if (patch.points) {
      const pts = patch.points.map(p => ({ timestamp: p.timestamp, dataIndex: p.dataIndex, value: p.value }))
      change.points = withHandles(o.name, pts)
    }
    if ('extendData' in patch) change.extendData = patch.extendData
    this.chart.overrideOverlay(change)
    this.commit()
  }

  async editSelectedText(): Promise<void> {
    const o = this.selectedId ? this.chart.getOverlays({ id: this.selectedId })[0] : undefined
    if (!o || !TEXT_TOOLS.has(o.name)) return
    await this.editText(o)
  }

  // ------------------------------------------------------------ bulk / undo --

  count(): number {
    return this.finished().length
  }

  clearAll(): void {
    // In a replay, drawings it keeps hidden are not on screen, so they are not cleared.
    if (this.spoilers.size) this.silently(() => this.own().forEach(o => this.chart.removeOverlay({ id: o.id })))
    else this.silently(() => this.chart.removeOverlay({ groupId: GROUP }))
    this.select(null)
    this.commit()
  }

  setAllVisible(visible: boolean): void {
    for (const o of this.finished()) {
      if (this.spoilers.has(o.id)) this.spoilers.set(o.id, visible)
      else this.chart.overrideOverlay({ id: o.id, visible })
    }
    this.commit()
  }

  allHidden(): boolean {
    const list = this.own()
    return list.length > 0 && list.every(o => !o.visible)
  }

  // ---------------------------------------------------------------- replay --

  /**
   * Replay from `clock` (null: replay over). Drawings that existed before the
   * replay and touch any moment from `clock` on are hidden for the whole
   * replay, even once it reaches them; drawings made during the replay stay.
   * Nothing of this is saved: the hidden ones keep their own visibility.
   */
  setReplayClock(clock: number | null): void {
    this.replayClock = clock
    if (clock === null) this.replayBefore.clear()
    this.applySpoilers()
  }

  /** How many drawings the replay is hiding right now. */
  get hiddenByReplay(): number {
    return this.replayHidden
  }

  // ------------------------------------------------------------ timeframes --

  /** The chart changed timeframe: drawings meant for other timeframes step aside. */
  setTimeframe(ms: number, label: string): void {
    const prev = this.tfNow
    this.tfNow = { ms, label }
    // The first time (at start-up) there is nothing on the chart yet.
    if (prev && prev.ms !== ms) this.applySpoilers()
  }

  get timeframeNow(): { ms: number; label: string } | null {
    return this.tfNow
  }

  tfRuleOf(id: string): TfRule | null {
    return this.tfRules.get(id) ?? null
  }

  /** The selected drawing shows on every timeframe (null) or only relative to the current one. */
  setTfRuleSelected(show: TfShow | null): void {
    const o = this.selectedOverlay()
    if (!o || !this.tfNow) return
    if (show) this.tfRules.set(o.id, { ms: this.tfNow.ms, label: this.tfNow.label, show })
    else this.tfRules.delete(o.id)
    this.commit()
    this.select(o.id)
  }

  private applySpoilers(): void {
    if (this.pendingRestore) return // applied once the list is on the chart
    const clock = this.replayClock
    const real = new Map(this.spoilers)
    this.spoilers.clear()
    let before: Set<string> | null = null
    if (clock !== null && this.marketId) {
      before = this.replayBefore.get(this.marketId) ?? null
      if (!before) {
        before = new Set(this.finished().map(o => contentKey(o)))
        this.replayBefore.set(this.marketId, before)
      }
    }
    this.silently(() => {
      this.replayHidden = 0
      for (const o of this.finished()) {
        const visible = real.get(o.id) ?? o.visible
        const byReplay = before !== null && before.has(contentKey(o)) && o.points.some(p => (p.timestamp ?? 0) >= (clock as number))
        if (byReplay) this.replayHidden++
        const hide = byReplay || !tfAllows(this.tfRules.get(o.id), this.tfNow?.ms ?? null)
        if (hide) {
          this.spoilers.set(o.id, visible)
          if (o.visible) this.chart.overrideOverlay({ id: o.id, visible: false })
        } else if (o.visible !== visible) this.chart.overrideOverlay({ id: o.id, visible })
      }
    })
    if (this.selectedId && this.spoilers.has(this.selectedId)) this.select(null)
    this.ev.onCountChange(this.count())
  }

  /** Finished drawings on screen: all of them, except those a replay is hiding. */
  private own(): Overlay[] {
    return this.finished().filter(o => !this.spoilers.has(o.id))
  }

  undo(): void {
    const prev = this.undoStack.pop()
    if (prev === undefined) return
    this.redoStack.push(this.lastSnapshot)
    this.replaceWith(prev)
  }

  redo(): void {
    const next = this.redoStack.pop()
    if (next === undefined) return
    this.undoStack.push(this.lastSnapshot)
    this.replaceWith(next)
  }

  // --------------------------------------------------------------- internals --

  private key(id: string): string {
    return `market:${id}`
  }

  /** The list the drawings on screen belong to (a market or an asset). */
  get listKey(): string | null {
    return this.marketId
  }

  /** The stable id of a drawing on screen, made the first time it is asked for. */
  uidOf(overlayId: string): string {
    let uid = this.uids.get(overlayId)
    if (!uid) {
      uid = Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4)
      this.uids.set(overlayId, uid)
    }
    return uid
  }

  /**
   * A stable id that is already saved, so it is the same after a reload.
   * Drawings from before stable ids get one written now.
   */
  savedUidOf(overlayId: string): string {
    const had = this.savedUids().has(this.uids.get(overlayId) ?? '')
    const uid = this.uidOf(overlayId)
    if (!had && this.marketId && !this.pendingRestore) {
      const snap = JSON.stringify(this.serialize())
      this.lastSnapshot = snap
      this.scheduleSave(snap)
    }
    return uid
  }

  private savedUids(): Set<string> {
    try {
      return new Set((JSON.parse(this.lastSnapshot) as SavedDrawing[]).map(d => d.uid).filter((u): u is string => !!u))
    } catch {
      return new Set()
    }
  }

  /** Overlay on screen with this stable id. */
  overlayByUid(uid: string): Overlay | undefined {
    return this.finished().find(o => this.uids.get(o.id) === uid)
  }

  private emitLevels(): void {
    if (!this.marketId || !this.ev.onLevels) return
    const levels = new Map<string, number>()
    for (const o of this.finished()) {
      const v = levelOf(o)
      if (v !== null) levels.set(this.uidOf(o.id), v)
    }
    this.ev.onLevels(this.marketId, levels)
  }

  private finished(): Overlay[] {
    return this.chart.getOverlays({ groupId: GROUP }).filter(o => o.currentStep === FINISHED)
  }

  private handlers(): Partial<OverlayCreate> {
    return {
      onDrawEnd: ({ overlay }) => {
        const full = POSITION_TOOLS.has(overlay.name) ? this.positionPoints(overlay) : withHandles(overlay.name, overlay.points)
        if (full !== overlay.points) this.chart.overrideOverlay({ id: overlay.id, points: full })
        if (TEXT_TOOLS.has(overlay.name)) {
          void this.editText(overlay, true)
        } else {
          this.commit()
        }
        if (this.stayInTool || FREEHAND_TOOLS.has(overlay.name)) {
          // keep drawing with the same tool
          setTimeout(() => this.startTool(overlay.name), 0)
        } else {
          this.ev.onToolDone()
        }
      },
      onPressedMoveEnd: () => this.commit(),
      onRemoved: ({ overlay }) => {
        this.looks.delete(overlay.id)
        this.tfRules.delete(overlay.id)
        if (this.selectedId === overlay.id) this.select(null)
        // The library fires this before taking the overlay out of its list,
        // so record the new state right after. Our own bulk removals are muted.
        if (overlay.currentStep === FINISHED && !this.muted) setTimeout(() => this.commit(), 0)
      },
      onSelected: ({ overlay }) => this.select(overlay.id),
      onDeselected: ({ overlay }) => {
        if (this.selectedId === overlay.id) this.select(null)
      },
      onDoubleClick: ({ overlay }) => {
        if (TEXT_TOOLS.has(overlay.name)) void this.editText(overlay)
        else {
          this.select(overlay.id)
          this.ev.onSettings?.(overlay)
        }
      },
      onRightClick: event => {
        // Right click never deletes by accident: it selects instead.
        event.preventDefault?.()
        this.select(event.overlay.id)
        this.ev.onContextMenu?.(event.overlay)
      }
    }
  }

  /** A position is placed with one click: its target, stop and width start at a default size on screen. */
  private positionPoints(o: Overlay): Array<Partial<Point>> {
    const e = o.points[0]
    if (o.points.length !== 1 || !e) return o.points
    const px = (this.chart.convertToPixel([e], { paneId: o.paneId }) as Coordinate[])[0]
    if (!px) return o.points
    const dir = o.name === 'ciLong' ? -1 : 1
    const [t, st, r] = this.chart.convertFromPixel(
      [
        { x: px.x, y: px.y + dir * POSITION_DEFAULT.target },
        { x: px.x, y: px.y - dir * POSITION_DEFAULT.stop },
        { x: px.x + POSITION_DEFAULT.width, y: px.y }
      ],
      { paneId: o.paneId }
    ) as Array<Partial<Point>>
    const x = { timestamp: e.timestamp, dataIndex: e.dataIndex }
    return [
      { ...x, value: e.value },
      { ...x, value: t?.value },
      { ...x, value: st?.value },
      { timestamp: r?.timestamp, dataIndex: r?.dataIndex, value: e.value }
    ]
  }

  private async editText(o: Overlay, isNew = false): Promise<void> {
    const text = await this.ev.onTextRequest(typeof o.extendData === 'string' ? o.extendData : '')
    if (text === null || text.trim() === '') {
      if (isNew) this.chart.removeOverlay({ id: o.id })
      return
    }
    this.chart.overrideOverlay({ id: o.id, extendData: text })
    this.commit()
  }

  private serialize(): SavedDrawing[] {
    return this.finished().map<SavedDrawing>(o => ({
      name: o.name,
      points: o.points.map(p => ({ timestamp: p.timestamp ?? 0, value: p.value ?? 0 })),
      styles: o.styles,
      extendData: o.extendData,
      lock: o.lock,
      visible: this.spoilers.get(o.id) ?? o.visible,
      zLevel: this.zOf(o.id) || undefined,
      look: this.looks.get(o.id),
      uid: this.uidOf(o.id),
      tf: this.tfRules.get(o.id)
    })).concat(this.unknown)
  }

  private apply(list: SavedDrawing[]): void {
    this.muted = true
    try {
      this.applyUnmuted(list)
    } finally {
      this.muted = false
    }
    this.spoilers.clear()
    this.replayHidden = 0
    this.applySpoilers()
    this.ev.onCountChange(this.count())
    this.emitLevels()
  }

  private silently(fn: () => void): void {
    this.muted = true
    try {
      fn()
    } finally {
      this.muted = false
    }
  }

  private applyUnmuted(list: SavedDrawing[]): void {
    this.chart.removeOverlay({ groupId: GROUP })
    this.looks.clear()
    this.uids.clear()
    this.zs.clear()
    this.tfRules.clear()
    this.unknown = []
    for (const d of list) {
      // Skip broken entries (hand-edited or damaged backups) instead of failing the whole load.
      if (!d || typeof d.name !== 'string' || !Array.isArray(d.points)) continue
      if (!KNOWN_OVERLAYS.has(d.name)) {
        this.unknown.push(d)
        continue
      }
      // Repairs values saved while the library had a drawing raised on hover.
      const z = Number.isFinite(d.zLevel) && Math.abs(d.zLevel as number) < 1e6 ? (d.zLevel as number) : 0
      const id = this.chart.createOverlay({
        name: d.name,
        groupId: GROUP,
        points: withHandles(d.name, d.points),
        styles: d.styles,
        extendData: d.extendData,
        lock: d.lock,
        visible: d.visible,
        zLevel: z,
        mode: this.mode(),
        ...this.handlers()
      })
      if (typeof id !== 'string') continue
      this.decorate(id)
      this.zs.set(id, z)
      if (d.look) this.looks.set(id, d.look)
      if (typeof d.uid === 'string' && d.uid) this.uids.set(id, d.uid)
      const rule = parseTfRule(d.tf)
      if (rule) this.tfRules.set(id, rule)
    }
  }

  private replaceWith(snapshot: string): void {
    this.select(null)
    this.apply(JSON.parse(snapshot) as SavedDrawing[])
    this.lastSnapshot = snapshot
    this.scheduleSave(snapshot)
  }

  /** Records the current state: undo history + persistence. */
  private commit(): void {
    if (this.muted || !this.marketId || this.pendingRestore) return
    const snap = JSON.stringify(this.serialize())
    if (snap === this.lastSnapshot) return
    this.undoStack.push(this.lastSnapshot)
    if (this.undoStack.length > HISTORY_MAX) this.undoStack.shift()
    this.redoStack = []
    this.lastSnapshot = snap
    this.ev.onCountChange(this.count())
    this.scheduleSave(snap)
    this.emitLevels()
  }

  private pendingSave: { key: string; snap: string } | null = null
  /** What each key held when last read or written, for the safety copy. */
  private savedSnap = new Map<string, string>()

  private scheduleSave(snap: string): void {
    if (!this.marketId) return
    this.ev.onCountChange(this.count())
    const key = this.key(this.marketId)
    // Safety copy: a list that had drawings is about to be saved empty.
    if (snap === '[]' && this.savedSnap.get(key) && this.savedSnap.get(key) !== '[]') {
      drawingsDb.put(`${key}:antes-de-vaciar`, JSON.parse(this.savedSnap.get(key) as string)).catch(() => {})
    }
    this.savedSnap.set(key, snap)
    this.pendingSave = { key, snap }
    if (this.saveTimer) clearTimeout(this.saveTimer)
    this.saveTimer = setTimeout(() => this.flushSave(), 250)
  }

  flushSave(): void {
    if (this.saveTimer) clearTimeout(this.saveTimer)
    this.saveTimer = null
    const p = this.pendingSave
    this.pendingSave = null
    if (p) drawingsDb.put(p.key, JSON.parse(p.snap)).catch(err => this.ev.onSaveError?.(err))
  }
}
