import { LANG, LANGS, setLang, t as tr } from '../i18n'
import { icon } from './icons'
import { panelHeader, placeBelow, Popup } from './popup'

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T

/** The language button (ES, EN, JP…) and its list. Only the interface changes. */
export class LanguagePicker {
  private panel = $('langPanel')
  private btn = $('langBtn')
  private popup: Popup

  constructor() {
    this.btn.textContent = LANG.code
    this.btn.dataset.tip = tr('Idioma')
    this.btn.setAttribute('aria-label', `${tr('Idioma')}: ${LANG.name}`)
    this.popup = new Popup(this.panel, [this.btn], {
      onOpen: () => {
        this.render()
        placeBelow(this.panel, this.btn)
        // Right-aligned with its button, like the other panels on that side.
        const r = this.btn.getBoundingClientRect()
        this.panel.style.left = `${Math.max(8, r.right - this.panel.offsetWidth)}px`
      }
    })
  }

  private render(): void {
    const p = this.panel
    p.innerHTML = ''
    p.appendChild(panelHeader(tr('Idioma'), () => this.popup.close()))
    const body = document.createElement('div')
    body.className = 'panel-body lang-list'
    for (const l of LANGS) {
      const b = document.createElement('button')
      b.className = 'lang-row' + (l.id === LANG.id ? ' on' : '')
      b.lang = l.id
      b.innerHTML = `<span class="lang-code"></span><span class="lang-name"></span>${l.id === LANG.id ? icon('check', 14) : ''}`
      ;(b.querySelector('.lang-code') as HTMLElement).textContent = l.code
      ;(b.querySelector('.lang-name') as HTMLElement).textContent = l.name
      b.onclick = () => {
        if (l.id === LANG.id) this.popup.close()
        else setLang(l.id)
      }
      body.appendChild(b)
    }
    const note = document.createElement('p')
    note.className = 'settings-note lang-note'
    note.textContent = tr('Cambia solo los textos de Grafito. Los datos de los mercados no cambian.')
    body.appendChild(note)
    p.appendChild(body)
  }
}
