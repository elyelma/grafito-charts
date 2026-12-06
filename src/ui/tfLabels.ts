import type { TfShow } from '../chart/tfVisibility'
import { t as tr } from '../i18n'

/** "Solo en 1H", "En 1H y mayores", "En 1H y menores". */
export function tfShowLabel(show: TfShow, tf: string): string {
  if (show === 'only') return tr('Solo en {tf}', { tf })
  if (show === 'up') return tr('En {tf} y mayores', { tf })
  return tr('En {tf} y menores', { tf })
}
