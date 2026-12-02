/**
 * How a fired alert reaches the person: a system notification (when the
 * browser allows it), a short chime and a bell in the tab title until they
 * look. Grafito keeps no server, so this works while a Grafito tab is open.
 */

export type NotifyState = 'granted' | 'denied' | 'default' | 'unsupported'

export function notifyState(): NotifyState {
  return typeof Notification === 'undefined' ? 'unsupported' : Notification.permission
}

/** Asks once, from a click (browsers only allow asking then). */
export async function askToNotify(): Promise<NotifyState> {
  if (typeof Notification === 'undefined') return 'unsupported'
  if (Notification.permission !== 'default') return Notification.permission
  try {
    return await Notification.requestPermission()
  } catch {
    return notifyState()
  }
}

/**
 * A system notification. Through the service worker when there is one (the
 * only way on Android), else straight from the page. `tag` makes two open
 * tabs show one notification, not two.
 */
export async function showNotification(title: string, body: string, tag: string, onClick: () => void): Promise<void> {
  if (notifyState() !== 'granted') return
  const opts: NotificationOptions = { body, tag, icon: '/icon-192.png', badge: '/icon-192.png', requireInteraction: true }
  try {
    const reg = 'serviceWorker' in navigator ? await navigator.serviceWorker.getRegistration() : undefined
    if (reg?.active) {
      clickHandlers.set(tag, onClick)
      await reg.showNotification(title, { ...opts, data: { tag } })
      return
    }
  } catch {
    /* fall back to a page notification */
  }
  try {
    const n = new Notification(title, opts)
    n.onclick = () => {
      window.focus()
      onClick()
      n.close()
    }
  } catch {
    /* some mobile browsers only allow the service worker path */
  }
}

const clickHandlers = new Map<string, () => void>()
// The service worker tells the page which notification was clicked.
if (typeof navigator !== 'undefined' && 'serviceWorker' in navigator) {
  navigator.serviceWorker.addEventListener('message', e => {
    const d = e.data as { type?: string; tag?: string } | null
    if (d?.type !== 'notification-click' || !d.tag) return
    clickHandlers.get(d.tag)?.()
    clickHandlers.delete(d.tag)
  })
}

let audio: AudioContext | null = null

/** Browsers start sound only after a click: call this from one. */
export function primeSound(): void {
  try {
    audio ??= new AudioContext()
    if (audio.state === 'suspended') void audio.resume()
  } catch {
    audio = null
  }
}

/** Two short rising tones. */
export function chime(): void {
  if (!audio) return
  try {
    if (audio.state === 'suspended') void audio.resume()
    const t0 = audio.currentTime + 0.02
    for (const [i, freq] of [880, 1320].entries()) {
      const osc = audio.createOscillator()
      const gain = audio.createGain()
      osc.type = 'sine'
      osc.frequency.value = freq
      const t = t0 + i * 0.16
      gain.gain.setValueAtTime(0.0001, t)
      gain.gain.exponentialRampToValueAtTime(0.22, t + 0.02)
      gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.3)
      osc.connect(gain).connect(audio.destination)
      osc.start(t)
      osc.stop(t + 0.32)
    }
  } catch {
    /* no sound is fine */
  }
}

let baseTitle = ''
/** "🔔 BTC 60,000 · …" in the tab until the page is looked at again. */
export function flagTitle(text: string): void {
  if (!document.hidden) return
  if (!baseTitle) baseTitle = document.title
  document.title = `🔔 ${text} · ${baseTitle}`
}

if (typeof document !== 'undefined') {
  document.addEventListener('visibilitychange', () => {
    if (document.hidden || !baseTitle) return
    document.title = baseTitle
    baseTitle = ''
  })
}
