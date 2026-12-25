import { result, teams, type Ball, type Pick } from '../shared/cricket.ts'

type ReplayNote = { text: string; detailOnly?: boolean }

// One transient window per interruption. Keep exact totals even if the fan was
// away for hours, without retaining an unbounded copy of the replay stream.
export function startRecap(history: Ball[] = [], disconnectedAt?: number) {
  const before = history.at(-1)
  const batting = new Map<string, number>()
  for (const b of history) {
    if (b.game === before?.game && b.innings === before.innings)
      batting.set(b.batter, (batting.get(b.batter) ?? 0) + b.batRuns)
  }
  return {
    before,
    disconnectedAt,
    seconds: undefined as number | undefined,
    total: 0,
    runs: 0,
    wickets: 0,
    fours: 0,
    sixes: 0,
    batting,
    recent: [] as Ball[],
    notes: new Map<number, ReplayNote[]>(),
  }
}

export type Recap = ReturnType<typeof startRecap>

export function recordMissed(recap: Recap, ball: Ball) {
  const previous = recap.recent.at(-1) ?? recap.before
  if (previous?.game !== ball.game || previous.innings !== ball.innings) recap.batting.clear()
  recap.total++
  recap.runs += ball.runs
  recap.wickets += Number(ball.wicket)
  recap.fours += Number(ball.batRuns === 4)
  recap.sixes += Number(ball.batRuns === 6)
  if (recap.recent.length === 60) recap.notes.delete(recap.recent.shift()!.seq)
  recap.recent.push(ball)

  const notes: ReplayNote[] = []
  if (previous && previous.game !== ball.game)
    notes.push({ text: 'New replay · Pakistan batting first' })
  else if (previous && previous.innings !== ball.innings)
    notes.push({ text: 'India began the chase for ' + ball.target })
  const prior = recap.batting.get(ball.batter) ?? 0
  const runs = prior + ball.batRuns
  recap.batting.set(ball.batter, runs)
  const milestone = Math.floor(runs / 25) * 25
  if (prior < milestone) notes.push({ text: ball.batter + ' reached ' + milestone + ' runs' })
  if (ball.wicket) {
    const how = ball.dismissal ?? 'dismissed'
    const by = how === 'run out' || !ball.dismissal ? '' : ' off ' + ball.bowler
    notes.push({ text: ball.batter + ' ' + how + by + ' for ' + runs, detailOnly: true })
  }
  if (ball.endInnings) {
    const score = ball.score.runs + '/' + ball.score.wickets
    notes.push({ text: result(ball) ?? teams[ball.innings - 1].name + ' finished on ' + score })
  }
  if (notes.length) recap.notes.set(ball.seq, notes)
}

// Only server-settled over picks qualify. Practice picks never enter this list.
export function missedPicks(recap: Recap, picks: Pick[]) {
  return recap.recent.flatMap((ball) => {
    if (!ball.endOver) return []
    const pick = picks.find(
      (p) => p.game === ball.game && p.innings === ball.innings && p.over === ball.over,
    )
    return pick ? [{ ball, pick }] : []
  })
}

export function turningPoint({ total, recent }: Recap) {
  const finish = recent.findLast((ball) => ball.endInnings)
  if (finish) {
    if (finish.innings === 2) {
      return finish.game === recent.at(-1)?.game ? result(finish) : 'Previous replay · ' + result(finish)
    }
    return 'Pakistan finished on ' + finish.score.runs + '/' + finish.score.wickets + '.'
  }
  const out = recent.findLast((ball) => ball.wicket)
  if (out) return out.batter + ' was dismissed.'
  const boundary = recent.findLast((ball) => ball.batRuns >= 4)
  if (!boundary) return
  const count = recent.filter((b) => b.batter === boundary.batter && b.batRuns >= 4).length
  if (count > 1 && total === recent.length) return boundary.batter + ' hit ' + count + ' boundaries.'
  return boundary.batter + (boundary.batRuns === 6 ? ' hit a six.' : ' hit a four.')
}
