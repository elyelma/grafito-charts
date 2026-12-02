import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { detectLang, LANGS, marketName, t } from '../src/i18n'
import { STRINGS } from '../src/i18n/strings'

/** Interface languages: every text the interface shows exists in all of them. */

const root = join(__dirname, '..')
const placeholders = (s: string) => [...s.matchAll(/\{(\w+)\}/g)].map(m => m[1]).sort()

function sourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap(name => {
    const p = join(dir, name)
    return statSync(p).isDirectory() ? sourceFiles(p) : p.endsWith('.ts') ? [p] : []
  })
}

/** The Spanish texts the code asks to translate: tr('…') and tr(x ? '…' : '…'). */
function keysInCode(): string[] {
  const lit = String.raw`'((?:[^'\\\n]|\\.)*)'`
  const keys = new Set<string>()
  for (const f of sourceFiles(join(root, 'src'))) {
    if (f.includes('i18n')) continue
    const s = readFileSync(f, 'utf8')
    for (const m of s.matchAll(new RegExp(String.raw`\btr\(\s*` + lit, 'g'))) keys.add(m[1].replace(/\\'/g, "'"))
    for (const m of s.matchAll(new RegExp(String.raw`\btr\([^'()]*\?\s*` + lit + String.raw`\s*:\s*` + lit, 'g'))) {
      keys.add(m[1])
      keys.add(m[2])
    }
  }
  return [...keys]
}

describe('interface languages', () => {
  const byKey = new Map(STRINGS.map(r => [r[0], r]))

  it('has every text in all seven languages, once', () => {
    expect(byKey.size).toBe(STRINGS.length)
    for (const row of STRINGS) {
      expect(row, row[0]).toHaveLength(LANGS.length)
      for (const text of row) expect(text.trim(), row[0]).not.toBe('')
    }
  })

  it('keeps the {values} of each text in every translation', () => {
    for (const row of STRINGS) for (const text of row) expect(placeholders(text), `${row[0]} → ${text}`).toEqual(placeholders(row[0]))
  })

  it('keeps the markup of each text in every translation', () => {
    const tags = (s: string) => (s.match(/<\/?\w+>/g) ?? []).sort()
    for (const row of STRINGS) for (const text of row) expect(tags(text), text).toEqual(tags(row[0]))
  })

  it('translates every text the code shows', () => {
    const missing = keysInCode().filter(k => !byKey.has(k))
    expect(missing).toEqual([])
  })

  it('translates the texts written in the page itself', () => {
    const html = readFileSync(join(root, 'index.html'), 'utf8')
    const body = html.slice(html.indexOf('<body>'))
    const found = [
      ...[...body.matchAll(/(?:title|placeholder|data-tip|aria-label)="([^"]+)"/g)].map(m => m[1]),
      ...[...body.matchAll(/>([^<>]*[a-záéíóúñ][^<>]*)</g)].map(m => m[1].trim())
    ].filter(s => s && s !== 'Esc')
    expect(found.filter(k => !byKey.has(k))).toEqual([])
  })

  it('picks the saved language, else the browser one, else Spanish', () => {
    expect(detectLang('ru', ['en-US'])).toBe('ru')
    expect(detectLang(null, ['ja-JP', 'en'])).toBe('ja')
    expect(detectLang('xx', ['zh-CN'])).toBe('zh')
    expect(detectLang(null, ['de-DE', 'pt-BR'])).toBe('pt')
    expect(detectLang(null, ['ha-NG', 'en'])).toBe('ha')
    expect(detectLang(null, ['de-DE'])).toBe('es')
  })

  it('fills values in and falls back to Spanish', () => {
    expect(t('Grosor {w}', { w: 3 })).toBe('Grosor 3')
    expect(t('Un texto que nadie tradujo')).toBe('Un texto que nadie tradujo')
    expect(marketName('BTC (perpetuo)')).toBe('BTC (perpetuo)')
    expect(marketName('Oro')).toBe('Oro')
  })
})
