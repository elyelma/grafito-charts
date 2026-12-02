import { SUPPORT_EVM } from '../config'
import { toast } from './feedback'
import { icon } from './icons'
import { panelHeader, Popup } from './popup'
import { t as tr } from '../i18n'

/** The tip address, only if it really looks like one. */
export const supportAddress: string = /^0x[0-9a-fA-F]{40}$/.test(SUPPORT_EVM.trim()) ? SUPPORT_EVM.trim() : ''

let popup: Popup | null = null

/**
 * "Buy me a coffee", crypto style. The address is plain text (it can be
 * selected, not edited) with a copy button beside it. Closes with its ✕,
 * Esc or a click outside.
 */
export function openSupport(): void {
  if (!supportAddress) return
  ;(popup ??= build()).open()
}

function build(): Popup {
  const backdrop = document.createElement('div')
  backdrop.className = 'modal-backdrop'
  backdrop.hidden = true
  const box = document.createElement('div')
  box.className = 'modal support'
  box.setAttribute('role', 'dialog')
  box.setAttribute('aria-label', tr('Apoya Grafito ☕'))

  const msg = document.createElement('p')
  msg.className = 'support-msg'
  msg.textContent = tr('Grafito es gratis. Si te resulta útil, ayúdanos a mantenerlo así: agradecemos mucho cada donación.')

  const row = document.createElement('div')
  row.className = 'support-addr'
  const code = document.createElement('code')
  code.textContent = supportAddress
  const copyBtn = document.createElement('button')
  copyBtn.className = 'support-copy'
  copyBtn.innerHTML = icon('copy', 18)
  copyBtn.dataset.tip = tr('Copiar dirección')
  copyBtn.setAttribute('aria-label', tr('Copiar dirección'))
  let reset = 0
  copyBtn.onclick = async () => {
    if (await copy(supportAddress)) {
      toast(tr('Dirección copiada. ¡Gracias!'))
      copyBtn.classList.add('done')
      copyBtn.innerHTML = icon('check', 18)
      clearTimeout(reset)
      reset = window.setTimeout(() => {
        copyBtn.classList.remove('done')
        copyBtn.innerHTML = icon('copy', 18)
      }, 1600)
    } else {
      toast(tr('No se pudo copiar: selecciona la dirección y cópiala a mano.'), 'error')
    }
  }
  row.append(code, copyBtn)

  const note = document.createElement('p')
  note.className = 'support-note'
  note.textContent = tr('Puedes usar Monad, Arbitrum, Polygon o cualquier otra red EVM.')

  const p = new Popup(backdrop, [])
  box.append(panelHeader(tr('Apoya Grafito ☕'), () => p.close()), msg, row, note)
  backdrop.appendChild(box)
  // Clicks inside a backdrop are left to it, so a click on the dim area closes here.
  backdrop.addEventListener('mousedown', e => {
    if (e.target === backdrop) p.close()
  })
  document.body.appendChild(backdrop)
  return p
}

/** Clipboard API first; the old selection trick where it is blocked (embedded views, older Safari). */
async function copy(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text)
    return true
  } catch {
    const t = document.createElement('textarea')
    t.value = text
    t.setAttribute('readonly', '')
    t.style.cssText = 'position:fixed;opacity:0;pointer-events:none'
    document.body.appendChild(t)
    t.select()
    let ok = false
    try {
      ok = document.execCommand('copy')
    } catch {
      ok = false
    }
    t.remove()
    return ok
  }
}
