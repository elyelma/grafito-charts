import { STRINGS } from './strings'

/**
 * The interface's language. Texts are written in Spanish in the code and
 * looked up here; the Spanish text is the key. Only the interface changes:
 * market data, tickers and the legal page stay as they are.
 *
 * The language is read once, when the page loads: changing it saves the
 * choice and reloads, so every panel is built again in the new language.
 */

export type LangId = 'es' | 'en' | 'ja' | 'zh' | 'ru' | 'pt' | 'ha'

export interface Lang {
  id: LangId
  /** What the language button shows. */
  code: string
  /** The language's own name. */
  name: string
  /** For numbers and dates. */
  locale: string
}

export const LANGS: Lang[] = [
  { id: 'es', code: 'ES', name: 'Español', locale: 'es-MX' },
  { id: 'en', code: 'EN', name: 'English', locale: 'en-US' },
  { id: 'ja', code: 'JP', name: '日本語', locale: 'ja-JP' },
  { id: 'zh', code: 'CN', name: '简体中文', locale: 'zh-CN' },
  { id: 'ru', code: 'RU', name: 'Русский', locale: 'ru-RU' },
  { id: 'pt', code: 'PT', name: 'Português', locale: 'pt-BR' },
  { id: 'ha', code: 'HA', name: 'Hausa', locale: 'ha-NG' }
]

const KEY = 'chartit:lang'
/** Column of each language in STRINGS (Spanish is the key, column 0). */
const COLUMN: Record<LangId, number> = { es: 0, en: 1, ja: 2, zh: 3, ru: 4, pt: 5, ha: 6 }

function isLang(x: unknown): x is LangId {
  return LANGS.some(l => l.id === x)
}

/** The saved choice, else the browser's language if we have it, else Spanish. */
export function detectLang(saved: string | null, browser: readonly string[]): LangId {
  if (isLang(saved)) return saved
  for (const tag of browser) {
    const base = tag.toLowerCase().split('-')[0]
    if (isLang(base)) return base
  }
  return 'es'
}

function readSaved(): string | null {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage.getItem(KEY)
  } catch {
    return null
  }
}

// Outside a browser (tests) there is no saved choice nor browser language: Spanish.
export const lang: LangId =
  typeof window === 'undefined' ? 'es' : detectLang(readSaved(), navigator.languages?.length ? navigator.languages : [navigator.language])
export const LANG: Lang = LANGS.find(l => l.id === lang) as Lang
/** BCP 47 tag for toLocaleString. */
export const locale = LANG.locale

const table = new Map<string, string>()
for (const row of STRINGS) {
  const text = row[COLUMN[lang]]
  if (text) table.set(row[0], text)
}

/**
 * The text in the interface's language. `{name}` in the text is filled from
 * `vars`. A text without a translation is shown in Spanish.
 */
export function t(es: string, vars?: Record<string, string | number>): string {
  const s = table.get(es) ?? es
  return vars ? s.replace(/\{(\w+)\}/g, (all, k: string) => (k in vars ? String(vars[k]) : all)) : s
}

/** A number written the way the interface's language writes it. */
export function num(n: number): string {
  return n.toLocaleString(locale)
}

/** Saves the language and reloads the page in it. */
export function setLang(id: LangId): void {
  try {
    localStorage.setItem(KEY, id)
  } catch {
    /* private mode: the choice lasts until the page closes */
  }
  location.reload()
}

/**
 * Market names come from the catalog in Spanish ("BTC (perpetuo)", "Oro").
 * They are translated when shown, so a catalog saved in one language still
 * reads right in another.
 */
export function marketName(name: string): string {
  const perp = / \(perpetuo\)$/.exec(name)
  if (perp) return t('{x} (perpetuo)', { x: name.slice(0, perp.index) })
  return t(name)
}

/**
 * Texts written in index.html: a text or a tooltip that is exactly a known
 * Spanish text is replaced. Runs once on load, before anything is typed.
 */
export function translatePage(root: HTMLElement): void {
  if (lang === 'es') return
  document.documentElement.lang = lang
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT)
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    const raw = n.nodeValue ?? ''
    const key = raw.trim()
    if (key && table.has(key)) n.nodeValue = raw.replace(key, t(key))
  }
  for (const el of root.querySelectorAll<HTMLElement>('[title],[placeholder],[data-tip],[aria-label]')) {
    for (const attr of ['title', 'placeholder', 'data-tip', 'aria-label']) {
      const v = el.getAttribute(attr)
      if (v && table.has(v)) el.setAttribute(attr, t(v))
    }
  }
}
