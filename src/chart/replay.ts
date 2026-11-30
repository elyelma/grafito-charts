import type { KLineData } from 'klinecharts'

/**
 * The candles of a replay: everything fetched for one market and timeframe,
 * of which only the first `shown` are on screen. Stepping reveals the next
 * one; newer candles are fetched ahead of time, older ones when the person
 * scrolls back.
 */

/** Candles strictly older than `before` (or the newest ones), oldest first. */
export type FetchBars = (before: number | null, limit: number) => Promise<KLineData[]>

const PAGE = 1000
/** Fetch more candles once fewer than this many are left to reveal. */
const LOW_WATER = 150
const HISTORY = 600

export class ReplayTape {
  bars: KLineData[] = []
  /** How many candles, from the oldest, are on screen. */
  shown = 0
  /** No newer candles exist (the last one is the one forming right now). */
  ended = false
  /** Replay time when the tape holds no candles yet. */
  private anchor = 0
  private filling: Promise<void> | null = null

  constructor(
    readonly key: string,
    private tfMs: number,
    private fetch: FetchBars,
    private now: () => number = Date.now
  ) {}

  /** Starts from candles already loaded: the first `shown` stay on screen. */
  static fromBars(key: string, tfMs: number, fetch: FetchBars, bars: KLineData[], shown: number, now?: () => number): ReplayTape {
    const t = new ReplayTape(key, tfMs, fetch, now)
    t.bars = [...bars].sort((a, b) => a.timestamp - b.timestamp)
    t.shown = Math.max(1, Math.min(shown, t.bars.length))
    t.anchor = t.clock
    return t
  }

  /** The end of the last candle on screen: what "now" is in the replay. */
  get clock(): number {
    const last = this.bars[this.shown - 1]
    return last ? last.timestamp + this.tfMs : this.anchor
  }

  get current(): KLineData | null {
    return this.bars[this.shown - 1] ?? null
  }

  visible(): KLineData[] {
    return this.bars.slice(0, this.shown)
  }

  /** Every fetched candle is on screen and there are no newer ones. */
  get finished(): boolean {
    return this.ended && this.shown >= this.bars.length
  }

  get needsMore(): boolean {
    return !this.ended && this.bars.length - this.shown < LOW_WATER
  }

  /** Reveals the next candle, if it was already fetched. */
  next(): KLineData | null {
    if (this.shown >= this.bars.length) return null
    this.shown++
    return this.bars[this.shown - 1]
  }

  /** Hides the newest candle on screen (one always stays). */
  back(): boolean {
    if (this.shown <= 1) return false
    this.shown--
    return true
  }

  /** Puts the replay at the candle with this index (0 = oldest fetched). */
  cutAt(index: number): void {
    this.shown = Math.max(1, Math.min(index + 1, this.bars.length))
  }

  /** Older candles the chart loaded while scrolling back. Returns the ones that were new. */
  prepend(older: KLineData[]): KLineData[] {
    const first = this.bars[0]?.timestamp ?? Infinity
    const add = older.filter(b => b.timestamp < first).sort((a, b) => a.timestamp - b.timestamp)
    if (add.length) {
      this.bars = add.concat(this.bars)
      this.shown += add.length
    }
    return add
  }

  /**
   * Moves the replay to `clock`: only candles that had closed by then are
   * shown. Uses the candles in hand when it can, else fetches around that time.
   */
  async seek(clock: number): Promise<void> {
    const first = this.bars[0]
    const last = this.bars[this.bars.length - 1]
    if (first && last && clock >= first.timestamp + this.tfMs && clock <= last.timestamp + this.tfMs) {
      let n = 0
      while (n < this.bars.length && this.bars[n].timestamp + this.tfMs <= clock) n++
      this.shown = Math.max(1, n)
      return
    }
    await this.filling
    this.anchor = clock
    this.ended = false
    const history = await this.fetch(clock - this.tfMs + 1, HISTORY)
    this.bars = history.filter(b => b.timestamp + this.tfMs <= clock).sort((a, b) => a.timestamp - b.timestamp)
    this.shown = this.bars.length
    await this.refill()
  }

  /** Fetches the candles that come next, unless that is already under way. */
  refill(): Promise<void> {
    if (this.ended) return Promise.resolve()
    this.filling ??= this.fillOnce().finally(() => {
      this.filling = null
    })
    return this.filling
  }

  private async fillOnce(): Promise<void> {
    const now = this.now()
    let from = this.bars.length ? this.bars[this.bars.length - 1].timestamp : this.anchor - this.tfMs
    // A long stretch without candles (a market that was closed) is skipped a page at a time.
    for (let tries = 0; tries < 5; tries++) {
      if (from + this.tfMs > now) {
        this.ended = true
        return
      }
      const before = Math.min(from + (PAGE + 1) * this.tfMs, now + this.tfMs)
      const page = (await this.fetch(before, PAGE)).filter(b => b.timestamp > from).sort((a, b) => a.timestamp - b.timestamp)
      if (page.length) {
        this.bars.push(...page)
        if (page[page.length - 1].timestamp + this.tfMs > now) this.ended = true
        return
      }
      if (before >= now) {
        this.ended = true
        return
      }
      from = before - this.tfMs
    }
  }
}

/** A start candle for a surprise replay: not too close to either end of what is loaded. */
export function randomStart(count: number, rand: () => number = Math.random): number {
  if (count <= 2) return count - 1
  const lo = Math.min(150, Math.floor(count / 3))
  const hi = Math.max(lo, count - Math.min(80, Math.floor(count / 4)))
  return Math.floor(lo + rand() * (hi - lo))
}
