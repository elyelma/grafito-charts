/**
 * Phones and small tablets get their own drawing layout: a rail of tools on
 * the left, a loupe under the finger and big bottom sheets. It is on when the
 * screen is touch and at most 820 px wide; the body carries `touch-ui`.
 */

const narrow = window.matchMedia('(max-width: 820px)')
const coarse = window.matchMedia('(pointer: coarse)')
const listeners = new Set<(on: boolean) => void>()

function compute(): boolean {
  return narrow.matches && (coarse.matches || navigator.maxTouchPoints > 0)
}

let on = compute()
document.body.classList.toggle('touch-ui', on)

function recheck(): void {
  const next = compute()
  if (next === on) return
  on = next
  document.body.classList.toggle('touch-ui', on)
  for (const f of listeners) f(on)
}
narrow.addEventListener('change', recheck)
coarse.addEventListener('change', recheck)

export function isTouchUi(): boolean {
  return on
}

export function onTouchUiChange(f: (on: boolean) => void): void {
  listeners.add(f)
}
