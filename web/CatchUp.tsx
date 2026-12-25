import { useState } from 'react'
import { ChevronRight, History, X } from 'lucide-react'
import { describe, teams } from '../shared/cricket.ts'
import { Dialog } from './Dialogs.tsx'
import { outlook, Token } from './Match.tsx'
import { turningPoint, type Recap } from './missed.ts'
import './catchUp.css'

export function CatchUp({ recap, dismiss }: { recap: Recap; dismiss: () => void }) {
  const [open, setOpen] = useState(false)
  const { total, runs, wickets, recent } = recap
  const last = recent.at(-1)!
  const moment = turningPoint(recap)
  return (
    <section className="catchUp" aria-label="What did I miss?">
      <History className="catchClock" aria-hidden />
      <div className="catchSummary" role="status" aria-atomic="true">
        <h2>What did I miss?</h2>
        <p className="catchTotals">
          <span>
            <b>{total}</b> {total === 1 ? 'delivery' : 'deliveries'}
          </span>
          <span aria-hidden> · </span>
          <span>
            <b>{runs}</b> {runs === 1 ? 'run' : 'runs'}
          </span>
          <span aria-hidden> · </span>
          <span>
            <b>{wickets}</b> {wickets === 1 ? 'wicket' : 'wickets'}
          </span>
        </p>
        {moment && <p className="catchMoment">{moment}</p>}
      </div>
      <button className="catchView" aria-haspopup="dialog" onClick={() => setOpen(true)}>
        View missed deliveries <ChevronRight size={17} aria-hidden />
      </button>
      <button className="icon catchClose" aria-label="Dismiss recap" onClick={dismiss}>
        <X size={18} aria-hidden />
      </button>
      {open && (
        <Dialog title="Missed deliveries" close={() => setOpen(false)}>
          <div className="catchScore">
            <small>At reconnect</small>
            <b>
              {teams[last.innings - 1].code} {last.score.runs}/{last.score.wickets} · {last.score.overs}{' '}
              ov
            </b>
            {(last.target || last.endInnings) && <p>{outlook(last)}</p>}
          </div>
          {total > recent.length && (
            <p>
              Showing the last {recent.length} of {total} deliveries.
            </p>
          )}
          <ol className="catchList" tabIndex={0} aria-label="Missed deliveries, oldest first">
            {recent.map((ball, i) => {
              const previous = recent[i - 1]
              const newGame = previous && previous.game !== ball.game
              return (
                <li key={ball.seq} data-seq={ball.seq}>
                  {(!previous || newGame || previous.innings !== ball.innings) && (
                    <h3>
                      {newGame && 'New replay · '}
                      {teams[ball.innings - 1].name} · {ball.innings === 1 ? '1st' : '2nd'} innings
                    </h3>
                  )}
                  <div className="catchRow">
                    <span>
                      {ball.over - 1}.{ball.ball}
                    </span>
                    <Token outcome={ball.outcome} />
                    <div>
                      <b>{ball.batter}</b>
                      <p>
                        {ball.dismissal ?? describe(ball.outcome)} · {ball.bowler}
                      </p>
                    </div>
                    <b>
                      {ball.score.runs}/{ball.score.wickets}
                    </b>
                  </div>
                </li>
              )
            })}
          </ol>
        </Dialog>
      )}
    </section>
  )
}
