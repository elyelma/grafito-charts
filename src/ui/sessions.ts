import { DEFAULT_SESSIONS, normalizeTime, readSessions, saveSessions, SESSION_INFO, type Session, type SessionSettings } from '../chart/sessions'
import { t as tr } from '../i18n'
import { panelHeader, Popup } from './popup'

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T

/**
 * "Sesiones de mercado": the lanes on or off, and for each session whether it
 * shows, its colour and its hours in the time of its city.
 */
export class SessionsPanel {
  private el = $('sessionsPanel')
  private popup: Popup
  private s: SessionSettings = readSessions()

  constructor(private onChange: () => void) {
    this.popup = new Popup(this.el, [], { onOpen: () => this.render() })
  }

  open(): void {
    this.s = readSessions()
    if (this.popup.isOpen) this.render()
    else this.popup.open()
  }

  private set(next: SessionSettings, rerender = true): void {
    this.s = next
    saveSessions(next)
    this.onChange()
    if (rerender) this.render()
  }

  private patch(id: Session['id'], p: Partial<Session>, rerender = true): void {
    this.set({ ...this.s, list: this.s.list.map(x => (x.id === id ? { ...x, ...p } : x)) }, rerender)
  }

  private render(): void {
    const p = this.el
    p.innerHTML = ''
    p.appendChild(panelHeader(tr('Sesiones de mercado'), () => this.popup.close()))
    const body = document.createElement('div')
    body.className = 'panel-body sessions-body'
    p.appendChild(body)

    body.appendChild(this.switchRow(tr('Mostrar las sesiones'), tr('Franjas bajo el volumen, en temporalidades de 4 horas o menos'), this.s.on, on => this.set({ ...this.s, on })))

    const list = document.createElement('div')
    list.className = 'session-rows' + (this.s.on ? '' : ' off')
    for (const s of this.s.list) {
      const info = SESSION_INFO[s.id]
      const row = document.createElement('div')
      row.className = 'session-row'
      const sw = document.createElement('button')
      sw.className = 'look-switch'
      sw.setAttribute('role', 'switch')
      sw.setAttribute('aria-checked', String(s.on))
      sw.setAttribute('aria-label', tr(info.name))
      sw.innerHTML = `<span class="switch${s.on ? ' on' : ''}"></span>`
      sw.onclick = () => this.patch(s.id, { on: !s.on })
      const color = document.createElement('input')
      color.type = 'color'
      color.className = 'look-color'
      color.value = s.color
      color.title = tr('Color')
      color.setAttribute('aria-label', `${tr(info.name)} · ${tr('Color')}`)
      color.oninput = () => this.patch(s.id, { color: color.value.toLowerCase() }, false)
      const name = document.createElement('span')
      name.className = 'session-row-name'
      name.innerHTML = `<span>${tr(info.name)}</span><small>${tr('Hora de {city}', { city: tr(info.city) })}</small>`
      const hours = document.createElement('span')
      hours.className = 'session-hours'
      hours.append(this.time(s, 'open', tr('Abre')), document.createTextNode('–'), this.time(s, 'close', tr('Cierra')))
      row.append(sw, color, name, hours)
      list.appendChild(row)
    }
    body.appendChild(list)

    const note = document.createElement('p')
    note.className = 'settings-note'
    note.textContent = tr('Solo de lunes a viernes. El horario de verano de cada ciudad se aplica solo. Pasa el ratón por una franja para ver sus horas en tu hora.')
    body.appendChild(note)

    const reset = document.createElement('button')
    reset.className = 'btn ghost look-reset'
    reset.textContent = tr('Volver a los horarios originales')
    reset.onclick = () => this.set({ ...DEFAULT_SESSIONS, on: this.s.on })
    body.appendChild(reset)
  }

  private time(s: Session, key: 'open' | 'close', label: string): HTMLInputElement {
    const input = document.createElement('input')
    // Plain 24-hour text: a time picker shows "09:00 a. m." in some languages and takes twice the room.
    input.className = 'session-time'
    input.value = s[key]
    input.inputMode = 'numeric'
    input.maxLength = 5
    input.placeholder = '00:00'
    input.spellcheck = false
    input.title = label
    input.setAttribute('aria-label', `${tr(SESSION_INFO[s.id].name)} · ${label}`)
    input.onchange = () => {
      const v = normalizeTime(input.value)
      if (v) {
        input.value = v
        this.patch(s.id, { [key]: v }, false)
      } else {
        input.value = this.s.list.find(x => x.id === s.id)?.[key] ?? s[key]
      }
    }
    input.onkeydown = e => {
      if (e.key === 'Enter') input.blur()
    }
    return input
  }

  private switchRow(title: string, sub: string, on: boolean, set: (on: boolean) => void): HTMLElement {
    const b = document.createElement('button')
    b.className = 'menu-item switch-item'
    b.setAttribute('role', 'switch')
    b.setAttribute('aria-checked', String(on))
    b.innerHTML = `<span class="mi-text"><span>${title}</span><small>${sub}</small></span><span class="switch${on ? ' on' : ''}"></span>`
    b.onclick = () => set(!on)
    return b
  }
}

