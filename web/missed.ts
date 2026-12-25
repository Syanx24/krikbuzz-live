import { result, type Ball } from '../shared/cricket.ts'

// One transient window per interruption. Keep exact totals even if the fan was
// away for hours, without retaining an unbounded copy of the replay stream.
export function startRecap() {
  return { total: 0, runs: 0, wickets: 0, recent: [] as Ball[] }
}

export type Recap = ReturnType<typeof startRecap>

export function recordMissed(recap: Recap, ball: Ball) {
  recap.total++
  recap.runs += ball.runs
  recap.wickets += Number(ball.wicket)
  if (recap.recent.length === 60) recap.recent.shift()
  recap.recent.push(ball)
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
