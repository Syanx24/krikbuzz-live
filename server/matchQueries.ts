import {
  card,
  describe,
  fixture,
  maxOvers,
  onStrike,
  overs,
  teams,
  type Ball,
} from '../shared/cricket.ts'

type Values = Record<string, string | undefined>
type Lookup = { key: string; answer?: string }
const answer = (key: string, answer?: string): Lookup => ({ key, answer })
const n = (value: number, noun: string) => value + ' ' + noun + (value === 1 ? '' : 's')
const runs = (balls: Ball[]) => balls.reduce((sum, b) => sum + b.runs, 0)
const valid = (balls: Ball[]) => balls.filter((b) => b.legal).length
const team = (b: Ball) => teams[b.innings - 1].name
const score = (b: Ball) => b.score.runs + '/' + b.score.wickets
const stat = (r: number, count: number) => n(r, 'run') + ' from ' + n(count, 'ball')

// A first name or surname is valid only if unambiguous across both squads.
const names = teams.flatMap((t) => t.players)
const aliases = new Map<string, string>()
for (const full of names) {
  const words = full.toLowerCase().split(' ')
  aliases.set(full.toLowerCase(), full)
  for (const word of words)
    if (names.filter((p) => p.toLowerCase().split(' ').includes(word)).length === 1)
      aliases.set(word, full)
}
const playerPattern = new RegExp(
  '\\b(' + [...aliases.keys()].sort((a, b) => b.length - a.length).join('|') + ")\\b(?:'s)?",
  'g',
)

function dismissal(b: Ball) {
  const how =
    b.dismissal === 'run out'
      ? 'was run out'
      : b.dismissal
        ? 'was ' + b.dismissal + ' off ' + b.bowler
        : 'was dismissed by ' + b.bowler
  return b.batter + ' ' + how + ' at ' + score(b) + ' (' + b.score.overs + ' overs).'
}

function stand(balls: Ball[], best: boolean, names?: string[]) {
  const groups: Ball[][] = []
  for (const b of balls) {
    const prev = groups.at(-1)?.at(-1)
    if (!prev || prev.wicket || prev.innings !== b.innings) groups.push([])
    groups.at(-1)!.push(b)
  }
  const rows = names
    ? groups.find((g) => names.every((name) => [g[0].batter, g[0].partner].includes(name)))
    : best
      ? groups.sort((a, b) => runs(b) - runs(a))[0]
      : groups.at(-1)
  if (!rows) return
  const { batter, partner } = rows[0]
  const last = rows.at(-1)!
  const intro = best
    ? 'Highest partnership. '
    : last.wicket || last.endInnings
      ? 'Completed stand. '
      : 'Current stand. '
  return (
    intro +
    batter +
    ' and ' +
    partner +
    ' added ' +
    stat(runs(rows), valid(rows)) +
    ', including extras.'
  )
}

function playerFact(q: string, balls: Ball[], players: string[]): Lookup | undefined {
  const [first, second] = players
  if (second) {
    if (first === second || players.length > 2) return
    if (
      /^(?:(?:partnership|stand) (?:of|between) player and player|player and player (?:stand|partnership))$/.test(
        q,
      )
    )
      return answer('partnership', stand(balls, false, players))
    if (
      !/^(?:(?:runs did |runs has |how did )?player(?: score| do| perform| scored)? (?:vs|versus|off|against|from) player)$/.test(
        q,
      )
    )
      return
    const duel = balls.filter((b) => b.batter === first && b.bowler === second)
    if (!duel.length) return
    const batter = card(duel).batters.find((p) => p.name === first)!
    return answer(
      'matchup',
      first + ' scored ' + stat(batter.runs, batter.balls) + ' against ' + second + '.',
    )
  }
  const { batters, bowlers } = card(balls)
  const p = batters.find((v) => v.name === first)
  const bowler = bowlers.find((v) => v.name === first)
  const out = balls.find((b) => b.wicket && b.batter === first)
  if (
    /^(?:dismissed player|got player out|took player wicket|(?:when |how )?(?:was |did |is )?player (?:dismissed|get out|out)|player dismissal)$/.test(
      q,
    )
  ) {
    if (!p) return
    return answer('dismissal', out ? dismissal(out) : first + ' has not been dismissed.')
  }
  const bowlingQuery = [
    /^(?:bowling|bowling stats|bowling figures|figures|economy|economy rate) (?:of |for )?player$/,
    /^player (?:bowling|figures|economy(?: rate)?|bowling (?:stats|figures))$/,
    /^(?:runs|wickets|overs) (?:did|has) player (?:taken?|took|concede[d]?|bowl(?:ed)?)$/,
    /^(?:wickets (?:taken )?|runs conceded )by player$/,
    /^how (?:has|did) player bowl(?:ed)?$/,
  ]
  if (bowlingQuery.some((pattern) => pattern.test(q)) || (!p && /^player(?: stats)?$/.test(q))) {
    if (!bowler) return
    const eco = bowler.balls ? ' Economy ' + ((6 * bowler.runs) / bowler.balls).toFixed(2) + '.' : ''
    return answer(
      'bowling',
      first +
        ' has ' +
        n(bowler.wickets, 'wicket') +
        ' for ' +
        n(bowler.runs, 'run') +
        ' in ' +
        overs(bowler.balls) +
        ' overs.' +
        eco,
    )
  }
  if (!p) return
  const battingQuery = [
    /^player(?: (?:score|stats|runs|batting|batting stats|fours|sixes|boundaries|strike rate|balls faced|performance))?$/,
    /^(?:score|stats|runs|strike rate|batting figures) (?:of|for|by) player$/,
    /^(?:runs|balls|fours|sixes|4s|6s|boundaries) (?:did|has|does) player (?:hit|face[d]?|score[d]?|make|made|have|get)$/,
    /^(?:runs|sixes|fours|boundaries) (?:scored |hit )?by player$/,
    /^how (?:has|did|is) player (?:score[d]?|do|done|doing|bat(?:ted|ting)?|perform(?:ed|ing)?)$/,
    /^how much (?:has|did) player score[d]?$/,
  ]
  if (!battingQuery.some((pattern) => pattern.test(q))) return
  const rate = p.balls ? ' Strike rate ' + ((100 * p.runs) / p.balls).toFixed(2) + '.' : ''
  return answer(
    'player',
    first +
      ' scored ' +
      stat(p.runs, p.balls) +
      ', including ' +
      n(p.fours, 'four') +
      ' and ' +
      p.sixes +
      (p.sixes === 1 ? ' six' : ' sixes') +
      '.' +
      rate +
      (out ? ' Out.' : ' Not out.'),
  )
}

function overFact(q: string, balls: Ball[]): Lookup | undefined {
  const pos = q.match(
    /^(?:happened (?:on|at) |bowled |(?:runs (?:off|from) )?)?(?:ball )?(\d{1,2})\.([1-6])$/,
  )
  if (pos) {
    const group = balls.filter((b) => b.over === Number(pos[1]) + 1 && b.ball === Number(pos[2]))
    if (!group.length) return
    return answer(
      'delivery',
      group
        .map((b) => b.bowler + ' to ' + b.batter + '. ' + describe(b.outcome) + '. ' + score(b) + '.')
        .join(' '),
    )
  }
  const recent = q.match(
    /^(?:runs (?:were scored )?(?:in|from) (?:the )?)?(?:last|past) (\d{1,2}) (overs?|balls?)$/,
  )
  if (recent) {
    const count = Number(recent[1]),
      per = recent[2].startsWith('over') ? 6 : 1
    if (!count || valid(balls) < count * per) return
    const start = valid(balls) - count * per
    const slice = balls.slice(start ? balls.findIndex((b) => b.score.legalBalls === start) + 1 : 0)
    return answer(
      'recent',
      n(runs(slice), 'run') +
        ' and ' +
        n(slice.filter((b) => b.wicket).length, 'wicket') +
        ' in the last ' +
        n(valid(slice), 'legal ball') +
        '.',
    )
  }
  const at = q.match(
    /^(?:(?:score|total|wickets|runs) )?(?:after|at (?:the )?end of|at) (?:(\d{1,2}) overs?|over (\d{1,2}))$/,
  )
  if (at) {
    const b = balls.find((x) => x.over === Number(at[1] ?? at[2]) && x.endOver)
    if (b) return answer('after', team(b) + ' were ' + score(b) + ' after ' + b.score.overs + ' overs.')
    return
  }
  const over = q.match(
    /^(?:(?:happened|bowled|runs|wickets|score|runs were scored) (?:in |from )?(?:the )?)?(?:over (\d{1,2})|(first|second|third|\d{1,2}(?:st|nd|rd|th)?) over)$/,
  )
  if (!over) return
  const label = over[1] ?? over[2]
  const number = ['', 'first', 'second', 'third'].indexOf(label)
  const group = balls.filter((b) => b.over === (number > 0 ? number : parseInt(label, 10)))
  const last = group.at(-1)
  if (!last) return
  return answer(
    'numberedOver',
    'Over ' +
      last.over +
      (last.endOver ? ' ended with ' : ' has produced ') +
      n(last.overRuns, 'run') +
      '. ' +
      last.bowler +
      ' bowled. ' +
      n(group.filter((b) => b.wicket).length, 'wicket') +
      '. ' +
      team(last) +
      ' ' +
      score(last) +
      '.',
  )
}

// Each fact is built from a single validated scope. A question about a player
// or over cannot silently fall through to an unrelated live total.
export function queryFacts(
  q: string,
  balls: Ball[],
  facts: (values: Ball[]) => Values,
): Lookup | undefined {
  const b = balls.at(-1)!
  const current = balls.filter((v) => v.innings === b.innings)
  const scorecard = () =>
    balls
      .filter((x) => x.endInnings || x.seq === b.seq)
      .map((x) => team(x) + ' ' + score(x) + ' (' + x.score.overs + ' overs).')
      .join(' ')
  const meta: [RegExp, string | undefined][] = [
    [
      /^(?:match |the )?(?:venue|stadium|ground|location)$|^where (?:is|was) (?:the |this )?(?:match|game)(?: (?:being )?(?:played|held))?$/,
      fixture.venue,
    ],
    [
      /^(?:(?:match|start) )?(?:time|date)$|^when (?:was|is) (?:the |this )?(?:match|game)(?: played)?$/,
      fixture.date + ' · ' + fixture.time,
    ],
    [
      /^(?:teams|teams playing|playing today|playing in this match|competing teams|which teams are playing|match details|match info|tournament|series|competition|stage|which match is this)$/,
      teams.map((t) => t.name).join(' vs ') + ' · ' + fixture.competition + ' · ' + fixture.stage,
    ],
    [
      /^(?:won (?:the )?toss|toss(?: winner| result)?|elected to (?:field|bowl)|chose to (?:bowl|field))$/,
      fixture.toss,
    ],
    [/^(?:on field )?umpires?$/, fixture.umpires],
    [/^(?:third|3rd|tv) umpire$/, fixture.thirdUmpire],
    [/^(?:match )?referee$/, fixture.referee],
  ]
  const detail = meta.find(([pattern]) => pattern.test(q))
  if (detail?.[1]) return answer('fixture', detail[1] + '.')
  if (
    /^(?:match (?:summary|update|status|overview)|summary|brief|scorecard|scores?|both scores|how (?:is|has) (?:the |this )?(?:match|game) (?:going|gone)|what happened (?:so far|in this match)|how (?:is|are) (?:the )?teams doing)$/.test(
      q,
    )
  )
    return answer('summary', [scorecard(), facts(current).target].filter(Boolean).join(' '))

  const players: string[] = []
  const anonymous = q.replace(playerPattern, (_name, alias) => {
    players.push(aliases.get(alias)!)
    return 'player'
  })
  if (players.length) return playerFact(anonymous, balls, players)
  const teamToken = q.match(/\b(india|ind|pakistan|pak)\b(?:'s)?/g)
  if (teamToken && teamToken.length !== 1) return
  const selected = teamToken?.[0]
  const byInnings = q.match(/(?:in |of )?(?:the )?(first|1st|second|2nd) innings$/)
  if (selected && byInnings) return
  const innings = selected
    ? selected.startsWith('i')
      ? 2
      : 1
    : byInnings
      ? ['1st', 'first'].includes(byInnings[1])
        ? 1
        : 2
      : b.innings
  if (selected) {
    q = q
      .replace(selected, 'team')
      .replace(/^(sixes|fours|boundaries) (?:did|has|have) team (?:hit|scored?|made)$/, 'team $1')
      .replace(/^wickets (?:did|has|have) team (?:lose|lost)$/, 'team wickets')
    if (
      /^(?:team (?:best bowler|top bowler|leading wicket taker)|(?:best bowler|top bowler|took (?:the )?most wickets) for team)$/.test(
        q,
      )
    ) {
      const bowling = balls.filter((v) => v.innings !== innings)
      if (!bowling.length) return
      return answer('teamBowler', teams[innings - 1].name + ' bowling. ' + facts(bowling).bowler)
    }
    if (
      /^(?:team (?:lineup|line up|players|squad|playing (?:xi|11))|(?:players|squad|playing (?:xi|11)) (?:of|for) team)$/.test(
        q,
      )
    )
      return answer(
        'lineup',
        teams[innings - 1].name + ' XI. ' + teams[innings - 1].players.join(', ') + '.',
      )
    if (
      /^(?:runs (?:(?:do|does) )?team needs?(?: to win)?|team target|team need|target for team|runs (?:are )?(?:needed|required) (?:by|for) team(?: to win)?)$/.test(
        q,
      )
    )
      return innings === 2 ? answer('target', facts(current).target) : undefined
    if (
      /^(?:runs (?:did|have|has) team (?:score[d]?|make|made)|team (?:score|total|runs)|(?:score|total|runs) (?:of|by|for) team|how (?:is|are|did) team (?:do|doing))$/.test(
        q,
      )
    )
      q = 'score'
    else
      q = q
        .replace(
          /^(?:(?:did )?team score in (?:the )?|team |runs (?:did|has) team score[d]? (?:in (?:the )?|(?=after )))/,
          '',
        )
        .replace(/ (?:of|by|for) team$/, '')
  }
  if (byInnings) q = q.slice(0, byInnings.index).trim()
  const scope = balls.filter((v) => v.innings === innings)
  const last = scope.at(-1)
  if (!last) return
  const data = facts(scope)
  const scoped = selected || byInnings
  if (scoped) {
    if (q === 'final score' && !last.endInnings) return
    const scopedPatterns: [string, RegExp][] = [
      ['score', /^(?:score|runs|total|final score|)$/],
      [
        'top',
        /^(?:best batter|top scorer|highest (?:run )?scorer|scored (?:the )?most runs|leading run scorer)$/,
      ],
      ['sixes', /^(?:sixes|6s)$/],
      ['fours', /^(?:fours|4s)$/],
      ['boundaries', /^boundaries$/],
      ['extras', /^extras$/],
      ['rate', /^(?:run rate|crr)$/],
      ['requiredRate', /^(?:required run rate|rrr)$/],
      ['wickets', /^wickets(?: lost)?$/],
    ]
    const key = scopedPatterns.find(([, pattern]) => pattern.test(q))?.[0]
    if (key && data[key])
      return answer(key, key === 'score' ? data[key] : team(last) + ' innings. ' + data[key])
  }
  if (
    /^(?:power ?play(?: score| runs)?|(?:runs|score|wickets) (?:after |in |from )?(?:the )?power ?play|(?:runs (?:did|were) (?:scored )?in )?(?:the )?first (?:6|six) overs)$/.test(
      q,
    )
  ) {
    const pp = scope.findLast((v) => v.over <= 6)
    if (!pp) return
    return answer(
      'powerplay',
      team(pp) +
        ' powerplay' +
        (pp.score.legalBalls < 36 ? ' so far. ' : '. ') +
        score(pp) +
        ' after ' +
        pp.score.overs +
        ' overs.',
    )
  }
  if (/^(?:(?:current|highest|biggest|best|last) )?(?:stand|partnership)(?: runs)?$/.test(q)) {
    const best = /highest|biggest|best/.test(q)

    if (q.startsWith('last')) {
      const wicket = scope.findLastIndex((v) => v.wicket)
      return wicket < 0 ? undefined : answer('partnership', stand(scope.slice(0, wicket + 1), false))
    }
    if (!best && last.wicket && !last.endInnings) {
      const { batter, partner } = onStrike(last)
      return answer(
        'partnership',
        batter + ' and ' + partner + ' have just started a new stand at ' + score(last) + '.',
      )
    }
    return answer('partnership', stand(scope, best))
  }
  if (
    /^(?:highest scoring over|highest over|(?:which )?over (?:produced|had|scored) (?:the )?most runs|biggest over|most expensive over)$/.test(
      q,
    )
  ) {
    const ended = scope.filter((v) => v.endOver)
    if (!ended.length) return
    const max = Math.max(...ended.map((v) => v.overRuns))
    const tied = ended.filter((v) => v.overRuns === max)
    return answer(
      'bestOver',
      'Most runs in a completed over. ' +
        n(max, 'run') +
        ' in ' +
        tied.map((v) => 'over ' + v.over + ' (' + v.bowler + ')').join(' and ') +
        '.',
    )
  }
  if (/^(?:(?:has )?made a fifty|half centurions|scored fifties|fifties)$/.test(q)) {
    const scorers = card(scope).batters.filter((v) => v.runs >= 50)
    return answer(
      'milestones',
      scorers.length
        ? 'Reached fifty for ' +
            team(last) +
            '. ' +
            scorers.map((v) => v.name + ' (' + v.runs + ')').join(', ') +
            '.'
        : 'No batter has reached fifty for ' + team(last) + '.',
    )
  }
  if (/^(?:openers|opening (?:pair|batters|batsmen)|opened (?:the )?batting|opened)$/.test(q))
    return answer(
      'openers',
      scope[0].batter + ' and ' + scope[0].partner + ' opened for ' + team(scope[0]) + '.',
    )
  if (/^(?:fall of wickets|wickets list|all wickets|dismissals|was dismissed|got out)$/.test(q))
    return answer(
      'dismissals',
      scope
        .filter((v) => v.wicket)
        .map(dismissal)
        .join(' ') || 'No wickets have fallen.',
    )
  const wicketOrder = q.match(
    /^(?:(?:took|got|fell for) (?:the )?)?(first|second|third|\d{1,2}(?:st|nd|rd|th)) wicket$/,
  )
  if (wicketOrder) {
    const order = ['', 'first', 'second', 'third'].indexOf(wicketOrder[1])
    const i = order > 0 ? order : parseInt(wicketOrder[1], 10)
    const wicket = scope.find((v) => v.wicket && v.score.wickets === i)
    return wicket ? answer('wicketDetail', dismissal(wicket)) : undefined
  }
  if (/^(?:bowled (?:the )?(?:last|previous) over|(?:last|previous) over bowler)$/.test(q)) {
    const over = scope.findLast((v) => v.endOver)
    if (over)
      return answer(
        'previousBowler',
        over.bowler + ' bowled over ' + over.over + ' for ' + n(over.overRuns, 'run') + '.',
      )
    return
  }
  if (/^(?:dot balls?|dots|dots bowled|dot deliveries)$/.test(q))
    return answer(
      'dots',
      n(scope.filter((v) => v.legal && !v.runs).length, 'scoreless ball') +
        ' in ' +
        team(last) +
        '’s innings.',
    )
  if (/^(?:wides?|no balls?|byes|leg byes|extras breakdown|free hits?)$/.test(q)) {
    const sum = (outcomes: string[]) => runs(scope.filter((v) => outcomes.includes(String(v.outcome))))
    return answer(
      'breakdown',
      team(last) +
        ' extras. Wides ' +
        sum(['Wd', '3Wd']) +
        ', no-balls ' +
        scope.filter((v) => v.outcome === 'Nb' || v.outcome === 'Nb6').length +
        ', byes ' +
        sum(['2B', '3B']) +
        ', leg byes ' +
        sum(['Lb']) +
        '. ' +
        n(scope.filter((v) => v.freeHit && v.legal).length, 'completed free hit') +
        '.',
    )
  }
  const over = overFact(q, scope)
  if (over) return over
  if (/^(?:net run rate|nrr)$/.test(q)) {
    const first = balls.findLast((v) => v.innings === 1)
    if (!first?.score.legalBalls || !b.score.legalBalls || b.innings !== 2) return
    const delta =
      (innings === 2 ? 6 : -6) *
      (b.score.runs / b.score.legalBalls - first.score.runs / first.score.legalBalls)
    return answer(
      'net',
      team(last) +
        '’s provisional match NRR is ' +
        (delta > 0 ? '+' : '') +
        delta.toFixed(2) +
        ' runs per over. This compares the two batting rates so far.',
    )
  }
  if (scoped) return
  if (/^(?:batting first|batted first|bats first)$/.test(q))
    return answer('batting', team(balls[0]) + ' batted first.')
  if (/^(?:opened (?:the )?bowling|bowled (?:the )?first ball|opening bowler)$/.test(q))
    return answer('openingBowler', scope[0].bowler + ' opened the bowling against ' + team(last) + '.')
  if (/^wickets (?:are )?(?:left|in hand|remaining)$/.test(q))
    return answer('inHand', team(b) + ' have ' + n(10 - b.score.wickets, 'wicket') + ' in hand.')
  if (!b.endInnings) {
    const { batter, partner } = onStrike(b)
    if (
      /^(?:currently )?(?:on strike|at (?:the )?crease|(?:current )?(?:batters?|batsman|batsmen|striker|non striker)|batting(?: pair| now| first| side)?|facing(?: the ball)?)$/.test(
        q,
      )
    ) {
      return answer(
        'batting',
        team(b) + ' are batting. ' + batter + ' is on strike and ' + partner + ' is at the other end.',
      )
    }
    if (/^(?:currently )?(?:bowling(?: now)?|current bowler|bowled (?:the )?last ball|bowler)$/.test(q))
      return answer(
        'bowling',
        b.bowler + (b.endOver ? ' completed over ' : ' is bowling over ') + b.over + '.',
      )
    if (/^(?:balls|deliveries|overs) (?:are )?(?:left|remaining)$/.test(q))
      return answer(
        'remaining',
        n(maxOvers * 6 - b.score.legalBalls, 'legal ball') + ' remaining in this innings.',
      )
  }
}
