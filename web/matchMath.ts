import { type Ball } from '../shared/cricket.ts'

export function overEnd(history: Ball[]) {
  return history.filter((b, i) => b.endOver || i === history.length - 1)
}

export function partnerships(history: Ball[]) {
  const list: {
    names: string[]
    runs: number
    legal: number
    number: number
    ended: boolean
    bat: Record<string, number>
    extras: number
  }[] = []
  for (const b of history) {
    let p = list.at(-1)
    if (!p || p.ended) {
      p = {
        number: list.length + 1,
        names: [b.batter, b.partner],
        runs: 0,
        legal: 0,
        bat: { [b.batter]: 0, [b.partner]: 0 },
        extras: 0,
        ended: false,
      }
      list.push(p)
    }
    p.runs += b.runs
    p.bat[b.batter] += b.batRuns
    p.extras += b.runs - b.batRuns
    p.legal += Number(b.legal)
    p.ended = b.wicket || b.endInnings
  }
  return list
}

// A transparent in-match estimate, using no later deliveries or replay result.
// Both teams start level. Baseline 8 runs per over, 6 runs per wicket
// above/below expected attrition, with uncertainty shrinking late in the chase.
export function chanceIndia(b: Ball) {
  const { runs, wickets, legalBalls } = b.score
  if (b.endInnings && b.target) return runs >= b.target ? 100 : runs === b.target - 1 ? 50 : 0
  const remaining = 120 - legalBalls
  const par = (8 * remaining) / 6
  const cost = (wickets - legalBalls / 20) * 6
  const margin = b.target
    ? runs + par - b.target + 0.5 - (cost * remaining) / 120
    : 160 - runs - par + cost
  const scale = b.target ? 1 + Math.sqrt(remaining) * 1.8 : 19 + remaining * 0.055
  return Math.max(1, Math.min(99, Math.round(100 / (1 + Math.exp(-margin / scale)))))
}

// Zero-based delivery indices in the MCG fixture. Approximate, batter-relative
// boundary sectors from India Today (Pakistan) and NDTV (India), linked in the UI.
// The schematic never claims a measured angle or shot distance.
export const shots: Record<number, string> = {
  12: 'Fine leg',
  20: 'Fine leg',
  30: 'Mid-on',
  34: 'Point',
  43: 'Fine leg',
  60: 'Backward point',
  67: 'Long-on',
  69: 'Midwicket',
  71: 'Long-on',
  72: 'Long-off',
  78: 'Mid-off',
  95: 'Backward point',
  97: 'Extra cover',
  108: 'Third man',
  109: 'Mid-on',
  115: 'Deep midwicket',
  116: 'Mid-off',
  122: 'Deep midwicket',
  146: 'Mid-on',
  157: 'Midwicket',
  187: 'Long-on',
  192: 'Midwicket',
  195: 'Long-on',
  197: 'Long-on',
  201: 'Fine leg',
  204: 'Cover',
  213: 'Fine leg',
  229: 'Deep midwicket',
  232: 'Cover',
  235: 'Backward square leg',
  240: 'Straight',
  241: 'Backward square leg',
  245: 'Square leg',
}
export const bearings: Record<string, number> = {
  'Fine leg': 149,
  'Third man': -142,
  'Mid-on': 21,
  Point: -90,
  'Backward point': -115,
  'Long-on': 16,
  Midwicket: 58,
  'Long-off': -17,
  'Mid-off': -21,
  'Extra cover': -45,
  'Deep midwicket': 65,
  Cover: -61,
  'Backward square leg': 116,
  Straight: 0,
  'Square leg': 90,
}
