import { card, describe, maxOvers, teams, result, type Ball } from '../shared/cricket.ts'
import type { Complete } from './ai.ts'

const count = (n: number, noun: string, plural = noun + 's') => n + ' ' + (n === 1 ? noun : plural)

function leaders(rows: { name: string; value: number }[], unit: string, scope: string) {
  const best = Math.max(...rows.map((r) => r.value))
  if (!best) return 'No ' + unit + 's have been recorded ' + scope + '.'
  const names = rows.filter((r) => r.value === best).map((r) => r.name)
  const action = names.length === 1 ? ' leads ' : ' share the lead '
  return names.join(', ') + action + scope + ' with ' + count(best, unit) + '.'
}

function chase(b: Ball) {
  if (!b.target) return b.endInnings ? 'India’s target is ' + (b.score.runs + 1) + '.' : undefined
  const needed = b.target - b.score.runs
  if (!b.endInnings)
    return `The target is ${b.target}. India need ${count(needed, 'run')} from ${count(maxOvers * 6 - b.score.legalBalls, 'ball')}.`
  return 'The target was ' + b.target + '. ' + result(b) + '.'
}

function overTotal(b?: Ball) {
  if (b)
    return `Over ${b.over} ${b.endOver ? 'ended with' : 'has produced'} ${count(b.overRuns, 'run')}.`
}

export function facts(balls: Ball[]) {
  const b = balls.at(-1)!
  const current = balls.filter((x) => x.innings === b.innings)
  const { batters, bowlers, extras } = card(current)
  const team = teams[b.innings - 1].name
  const wicket = current.findLast((x) => x.wicket)
  const remaining = maxOvers * 6 - b.score.legalBalls
  const top = (stat: 'runs' | 'sixes' | 'fours') => {
    const value = Math.max(...batters.map((p) => p[stat]))
    const tied = batters.filter((p) => p[stat] === value)
    if (!value) return 'No batter has scored any ' + stat + ' in this innings.'
    const total = stat === 'sixes' ? count(value, 'six', 'sixes') : count(value, stat.slice(0, -1))
    if (tied.length > 1)
      return tied.map((p) => p.name).join(', ') + ' share the lead with ' + total + ' each.'
    const player = tied[0]
    return (
      player.name + ' leads this innings with ' + total + ' from ' + count(player.balls, 'ball') + '.'
    )
  }
  return {
    score: `${team} are ${b.score.runs}/${b.score.wickets} after ${b.score.overs} overs.`,
    result: result(b),
    top: top('runs'),
    mostSixes: top('sixes'),
    mostFours: top('fours'),
    rate: 'The current run rate is ' + b.score.runRate.toFixed(2) + ' runs per over.',
    wickets: team + ' have lost ' + count(b.score.wickets, 'wicket') + '.',
    bowler: leaders(
      bowlers.map((p) => ({ name: p.name, value: p.wickets })),
      'wicket',
      'in this innings',
    ),
    lastWicket: wicket
      ? wicket.dismissal === 'run out'
        ? wicket.batter + ' was run out in over ' + wicket.over + '.'
        : wicket.bowler + ' dismissed ' + wicket.batter + ' in over ' + wicket.over + '.'
      : 'No wickets have fallen in this innings.',
    last: `${b.bowler} to ${b.batter} on the last ball. ${describe(b.outcome)}.`,
    extras: 'Extras have added ' + count(extras, 'run') + ' this innings.',
    sixes:
      'This innings has seen ' +
      count(current.filter((x) => x.batRuns === 6).length, 'six', 'sixes') +
      '.',
    fours: 'This innings has seen ' + count(current.filter((x) => x.batRuns === 4).length, 'four') + '.',
    boundaries:
      'This innings has seen ' +
      count(current.filter((x) => x.batRuns >= 4).length, 'boundary', 'boundaries') +
      '.',
    over: overTotal(b),
    previous: overTotal(current.findLast((x) => x.endOver)),
    target: chase(b),
    requiredRate:
      b.target && !b.endInnings && remaining > 0
        ? 'The required run rate is ' +
          (((b.target - b.score.runs) * 6) / remaining).toFixed(2) +
          ' runs per over.'
        : undefined,
    overs:
      b.score.overs +
      ' overs completed, ' +
      count(b.score.legalBalls, 'legal delivery', 'legal deliveries') +
      '.',
  }
}

// A model may select a stored fact. It cannot introduce a team, player, period or figure.
// Require the whole normalized question to fit the fact's scope, including during outages.
const supported: [keyof ReturnType<typeof facts>, RegExp][] = [
  [
    'top',
    /^(?:top (?:run )?scorer|highest (?:run )?scorer|leading (?:batter|batsman|run scorer)|best batter|(?:has |has scored |scored )?(?:the )?most runs)$/,
  ],
  ['top', /^(?:has |has scored |scored )(?:the )?highest (?:score|runs)$/],
  [
    'bowler',
    /^(?:best bowler|top bowler|leading wicket taker|(?:has |has taken |took )?(?:the )?most wickets)$/,
  ],
  ['result', /^(?:won(?: (?:the|this) match)?|winner|match result|result)$/],
  ['lastWicket', /^(?:took |got )?(?:the )?last wicket$/],
  ['mostSixes', /^(?:has hit |hit |scored )?(?:the )?most sixes$/],
  ['mostFours', /^(?:has hit |hit |scored )?(?:the )?most fours$/],
  ['rate', /^(?:current )?(?:run rate|crr)$/],
  ['requiredRate', /^(?:required run rate|rrr)$/],
  ['last', /^(?:happened (?:on )?(?:the )?)?last (?:ball|delivery)$/],
  ['previous', /^(?:runs (?:were scored )?(?:in |from )?(?:the )?)?(?:last|previous) over$/],
  ['over', /^(?:runs (?:were scored )?(?:in |from )?(?:the )?)?(?:this|current) over$/],
  [
    'target',
    /^(?:target|runs (?:are )?(?:needed|required)(?: to win)?|runs do (?:they|we) need(?: to win)?)$/,
  ],
  ['wickets', /^wickets(?: (?:have fallen|lost|down|so far))?$/],
  ['fours', /^(?:fours|4s)(?: (?:have been )?hit)?$/],
  ['sixes', /^(?:sixes|6s)(?: (?:have been )?hit)?$/],
  ['boundaries', /^boundaries(?: (?:have been )?hit)?$/],
  ['extras', /^extras$/],
  ['overs', /^(?:overs|legal balls|legal deliveries)(?: (?:have been )?(?:bowled|completed))?$/],
  ['score', /^(?:current |live |match )?(?:score|total|runs(?: (?:have been )?scored)?)$/],
]

export async function ask(question: string, balls: Ball[], model: Complete) {
  const b = balls.at(-1)
  const refusal = {
    answer:
      'I can’t answer that from the recorded deliveries. Try asking about the current score or top scorer.',
    seq: b?.seq ?? 0,
    source: 'local',
  }
  if (!b) return refusal
  const q = question
    .toLowerCase()
    .replace(/’/g, "'")
    .replace(/^(who|what)'s\b/, '$1 is')
    .replace(/[?.,!-]/g, ' ')
    .trim()
    .replace(/\s+/g, ' ')
    .replace(
      /^(?:please )?(?:tell me |show me |give me |name |how many |what (?:is |are |was )?|who (?:is )?|which (?:batter|bowler|player) )?(?:the )?/,
      '',
    )
    .replace(/^(?:current|currently) (?=(?:top|leading|highest) )/, '')
    .replace(/ (?:so far|right now|now|currently)$/, '')
    .replace(/ (?:in |of )?(?:this|the current) innings$/, '')
  const current = balls.filter((x) => x.innings === b.innings)
  const data: Record<string, string | undefined> = facts(current)
  const wholeMatch = / (?:in|of) (?:the|this) match$/.test(q)
  const core = wholeMatch ? q.replace(/ (?:in|of) (?:the|this) match$/, '') : q
  let intent: string | undefined = supported.find(([, pattern]) => pattern.test(core))?.[0]
  if (wholeMatch && intent === 'top') {
    data.top = leaders(
      card(balls).batters.map((p) => ({ name: p.name, value: p.runs })),
      'run',
      'across the match',
    )
  } else if (wholeMatch && intent !== 'result' && !/^(?:current |live )?score$/.test(core))
    return refusal
  const team = teams[b.innings - 1]
  if (
    b.innings === 2 &&
    /^(?:pak(?:istan)?(?:'s)? (?:score|total)|(?:score|total) of pak(?:istan)?)$/.test(q)
  ) {
    const first = balls.findLast((x) => x.innings === 1)
    if (!first) return refusal
    data.firstInnings =
      'Pakistan scored ' +
      first.score.runs +
      '/' +
      first.score.wickets +
      ' in ' +
      first.score.overs +
      ' overs.'
    intent = 'firstInnings'
  }
  if (
    [team.code.toLowerCase(), team.name.toLowerCase()].some(
      (t) => q === t + "'s score" || q === t + ' score' || q === 'score of ' + t,
    )
  )
    intent = 'score'

  const player = q.match(/^(?:runs did (.+) score|(.+)'s score)$/)
  if (player && !intent) {
    const name = player[1] ?? player[2]
    const matches = card(current).batters.filter((p) => {
      const full = p.name.toLowerCase().replace('.', '')
      return full === name || full.split(' ').at(-1) === name
    })
    if (matches.length === 1) {
      const p = matches[0]
      data.player = p.name + ' scored ' + count(p.runs, 'run') + ' from ' + count(p.balls, 'ball') + '.'
      intent = 'player'
    }
  }
  const over = q.match(
    /^(?:runs (?:were scored )?(?:in |from )?(?:the )?)?(?:over (\d+)|(first|second|third|\d+(?:st|nd|rd|th)?) over)$/,
  )
  if (over) {
    const part = over[1] ?? over[2]
    const number = ['', 'first', 'second', 'third'].indexOf(part)
    data.numberedOver = overTotal(
      current.findLast((x) => x.over === (number > 0 ? number : parseInt(part, 10))),
    )
    intent = 'numberedOver'
  }
  if (!intent || !data[intent]) return refusal
  const key = (
    await model(
      'Select the fact key that answers this cricket question. Return only the key or unknown if no fact answers it.',
      { question, facts: data },
    )
  )
    ?.trim()
    .toLowerCase()
  const matched = key === intent.toLowerCase()
  if (key === 'unknown' || (!matched && Object.keys(data).some((k) => k.toLowerCase() === key)))
    return refusal
  return { answer: data[intent]!, seq: b.seq, source: matched ? 'ai' : 'local' }
}
