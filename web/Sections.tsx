import { useState } from 'react'
import { ArrowUpRight, ChartNoAxesColumn, MapPin, Newspaper, UsersRound } from 'lucide-react'
import { fixture, teams, type Ball, card } from '../shared/cricket.ts'
import { Flag, Portrait, Token } from './Match.tsx'
import { overEnd, partnerships } from './matchMath.ts'

const sources = {
  match: 'https://www.bcci.tv/matches/f7db94d0-6222-4b75-97ac-8b34caf4cb70/More/match-details',
  venue: 'https://www.mcg.org.au/plan-a-visit/seating-and-ticket-information/ticket-information',
  broadcast:
    'https://www.icc-cricket.com/news/broadcast-details-of-the-icc-mens-t20-world-cup-2022-announced',
  standings:
    'https://www.icc-cricket.com/news/group-2-final-standings-last-day-drama-sees-south-africa-crash-out-and-pakistan-progress',
  report:
    'https://www.icc-cricket.com/news/the-king-lives-kohli-masterclass-helps-india-beat-pakistan-in-mcg-thriller',
  cricket: 'https://www.cricket.com.au/news/3319263/kohli-masterclass-leads-india-to-unthinkable-wc-win',
}
function Credit({ url, label }: { url: string; label: string }) {
  return (
    <a className="credit" href={url} target="_blank" rel="noreferrer">
      {label}
      <ArrowUpRight size={15} />
    </a>
  )
}
export function Info() {
  const details = [
    ['Match', 'India vs Pakistan · Match 16'],
    ['Series', fixture.competition + ' 2022'],
    ['Stage', 'Super 12 · Group 2'],
    ['Date', 'Sunday, 23 October 2022'],
    ['Start', fixture.time],
    ['Toss', fixture.toss],
    ['Umpires', fixture.umpires],
    ['TV umpire', fixture.thirdUmpire],
    ['Referee', fixture.referee],
  ]
  const venue = [
    ['Stadium', fixture.venue],
    ['City', 'Melbourne, Australia'],
    ['Capacity', '100,024'],
    ['Ends', 'Members End and Great Southern Stand End'],
    ['Hosts', 'Australia and Victoria'],
    ['Also hosts', 'Australian rules football'],
  ]
  return (
    <div className="infoGrid">
      <section className="paper panel">
        <h2>Match info</h2>
        <dl>
          {details.map(([label, value]) => (
            <div key={label}>
              <dt>{label}</dt>
              <dd>{value}</dd>
            </div>
          ))}
        </dl>
        <Credit url={sources.match} label="Match details · BCCI" />
      </section>
      <section className="paper panel">
        <h2>
          <MapPin />
          Venue guide
        </h2>
        <dl>
          {venue.map(([label, value]) => (
            <div key={label}>
              <dt>{label}</dt>
              <dd>{value}</dd>
            </div>
          ))}
        </dl>
        <Credit url={sources.venue} label="Ground guide · MCG" />
        <h3>India broadcast in 2022</h3>
        <p>Star Sports on TV and Disney+ Hotstar online.</p>
        <Credit url={sources.broadcast} label="Broadcast details · ICC" />
      </section>
      <section className="paper panel terms">
        <h2>Reading this replay</h2>
        <p>
          CRR is the current run rate per six legal balls. RRR is the required rate for the chase. NRR
          here is the batting side’s provisional match rate minus the opposition’s rate. It appears once
          both teams have faced a legal ball. Tournament NRR is shown separately in Points table.
        </p>
        <p>
          The player in a faded kit has just been dismissed or finished bowling an over. An asterisk
          marks the next striker.
        </p>
        <p>
          Deliveries adapted from <Credit url="https://cricsheet.org/downloads/" label="Cricsheet" />{' '}
          under <Credit url="https://opendatacommons.org/licenses/by/1-0/" label="ODC-By 1.0" />.
        </p>
      </section>
    </div>
  )
}

export function Squads() {
  return (
    <div className="infoGrid">
      {teams.map((team, i) => (
        <section className="paper panel" key={team.code}>
          <h2>
            <Flag india={i === 1} />
            {team.name} · Playing XI
          </h2>
          <ol className="lineup">
            {team.players.map((name, index) => (
              <li key={name}>
                <small>{index + 1}</small>
                <Portrait name={name} india={i === 1} bowler={index >= 7} />
                <b>{name}</b>
                {['Rohit Sharma', 'Babar Azam'].includes(name) && <small>Captain</small>}
                {['Dinesh Karthik', 'Mohammad Rizwan'].includes(name) && <small>Keeper</small>}
              </li>
            ))}
          </ol>
        </section>
      ))}
    </div>
  )
}

const group = [
  ['India', 4, 1, 0, 8, '+1.319'],
  ['Pakistan', 3, 2, 0, 6, '+1.028'],
  ['South Africa', 2, 2, 1, 5, '+0.874'],
  ['Netherlands', 2, 3, 0, 4, '−0.849'],
  ['Bangladesh', 2, 3, 0, 4, '−1.176'],
  ['Zimbabwe', 1, 3, 1, 3, '−1.138'],
]
export function Standings() {
  return (
    <section className="paper panel">
      <h2>Super 12 · Group 2</h2>
      <p className="hint">
        Final tournament standings on 6 November 2022. Each team played five matches.
      </p>
      <table className="groupTable">
        <thead>
          <tr>
            {['Team', 'W', 'L', 'NR', 'Pts', 'NRR'].map((k) => (
              <th key={k}>{k}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {group.map(([name, ...stats]) => (
            <tr key={name}>
              <td>
                <b>{name}</b>
              </td>
              {stats.map((x, j) => (
                <td key={j}>{x}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
      <p className="hint">The top two qualified for the semi-finals. NR means no result.</p>
      <Credit url={sources.standings} label="Group 2 review · ICC" />
    </section>
  )
}

export function OverList({ balls }: { balls: Ball[] }) {
  const [pick, select] = useState<number>()
  const current = balls.at(-1)!
  const side = pick === 1 ? 1 : current.innings
  const history = balls.filter((b) => b.innings === side)
  return (
    <section className="paper panel">
      <div className="inningsChoice">
        {teams.map((team, i) => (
          <button
            key={team.code}
            onClick={() => select(i + 1)}
            disabled={current.innings < i + 1}
            aria-pressed={side === i + 1}
          >
            {team.name}
          </button>
        ))}
      </div>
      {overEnd(history)
        .reverse()
        .map((b) => {
          const over = history.filter((x) => x.over === b.over)
          return (
            <details key={b.game + '-' + side + '-' + b.over} className="overDetails">
              <summary>
                <strong>Over {b.over}</strong> · {b.bowler} · {b.overRuns}{' '}
                {b.overRuns === 1 ? 'run' : 'runs'}
                {!b.endOver ? ' · In play' : ''}
                <div className="tokens">
                  {over.map((x) => (
                    <Token key={x.seq} outcome={x.outcome} />
                  ))}
                </div>
              </summary>
              {over.map((x) => (
                <p key={x.seq}>
                  <b>
                    {x.over - 1}.{x.ball}
                  </b>{' '}
                  {x.commentary}
                </p>
              ))}
            </details>
          )
        })}
    </section>
  )
}

export function Headlines({ balls }: { balls: Ball[] }) {
  const b = balls.at(-1)!
  const team = teams[b.innings - 1]
  const history = balls.filter((x) => x.innings === b.innings)
  const player = card(history).batters.sort((a, c) => c.runs - a.runs)[0]
  const wicket = history.findLast((x) => x.wicket)
  return (
    <div className="infoGrid">
      <section className="paper panel news">
        <h2>
          <Newspaper />
          Latest from the replay
        </h2>
        <h3>
          {team.name} {b.score.runs}/{b.score.wickets} after {b.score.overs} overs
        </h3>
        <p>
          {player.name} has {player.runs} from {player.balls} balls. {b.commentary}
        </p>
        {wicket && (
          <>
            <h3>Last wicket · {wicket.batter}</h3>
            <p>{wicket.commentary}</p>
          </>
        )}
      </section>
      <section className="paper panel news">
        <h2>From the archive</h2>
        <p className="hint">These reports include the final result.</p>
        <Credit url={sources.report} label="ICC · How the MCG chase unfolded" />
        <Credit url={sources.cricket} label="Cricket Australia · Kohli at Melbourne" />
        <Credit url={sources.standings} label="ICC · The final day of Group 2" />
      </section>
    </div>
  )
}

export function Pulse({ balls, graphs }: { balls: Ball[]; graphs: () => void }) {
  const last = balls.at(-1)!
  const history = balls.filter((x) => x.innings === last.innings)
  const pair = partnerships(history).at(-1)!
  const overs = overEnd(history).slice(-6)
  const peak = Math.max(10, ...overs.map((o) => o.overRuns))
  return (
    <section className="panel pulse">
      <h2>
        <UsersRound />
        {pair.ended ? 'Last partnership' : 'Partnership'}
      </h2>
      <strong>
        {pair.runs} <small>off {pair.legal} balls</small>
      </strong>
      <p>{pair.names.join(' & ')}</p>
      <div className="recentRuns">
        {overs.map((o) => (
          <div key={o.over}>
            <b>{o.overRuns}</b>
            <i style={{ transform: 'scaleY(' + Math.max(0.03, o.overRuns / peak) + ')' }} />
            <small>{o.over}</small>
          </div>
        ))}
      </div>
      <button onClick={graphs}>
        <ChartNoAxesColumn size={18} /> Explore match graphs <ArrowUpRight size={16} />
      </button>
    </section>
  )
}
