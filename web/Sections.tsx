import { useState } from 'react'
import { ArrowUpRight, MapPin, Newspaper } from 'lucide-react'
import { fixture, teams, type Ball } from '../shared/cricket.ts'
import { Flag, Portrait, Token } from './Match.tsx'
import { overEnd } from './matchMath.ts'

const sources = {
  match: 'https://www.bcci.tv/matches/f7db94d0-6222-4b75-97ac-8b34caf4cb70/More/match-details',
  venue: 'https://www.mcg.org.au/plan-a-visit/seating-and-ticket-information/ticket-information',
  broadcast:
    'https://www.icc-cricket.com/news/broadcast-details-of-the-icc-mens-t20-world-cup-2022-announced',
  standings:
    'https://www.icc-cricket.com/news/group-2-final-standings-last-day-drama-sees-south-africa-crash-out-and-pakistan-progress',
  squads: 'https://www.icc-cricket.com/news/all-the-squads-for-icc-mens-t20-world-cup-2022',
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
    </div>
  )
}

// Match-day squads. The XI stays in the same batting order as the delivery log.
const bench = [
  ['Fakhar Zaman', 'Khushdil Shah', 'Mohammad Wasim Jr', 'Mohammad Hasnain'],
  ['Rishabh Pant', 'Deepak Hooda', 'Yuzvendra Chahal', 'Harshal Patel'],
]
const coaches = ['Saqlain Mushtaq', 'Rahul Dravid']
function playerRole(name: string) {
  if (coaches.includes(name)) return 'Head coach'
  if (['Mohammad Rizwan', 'Dinesh Karthik', 'Rishabh Pant'].includes(name)) return 'WK-batter'
  if (
    [
      'Iftikhar Ahmed',
      'Shadab Khan',
      'Mohammad Nawaz',
      'Axar Patel',
      'Hardik Pandya',
      'Deepak Hooda',
      'Khushdil Shah',
    ].includes(name)
  )
    return 'All-rounder'
  if (
    [
      'Shaheen Shah Afridi',
      'Haris Rauf',
      'Naseem Shah',
      'Ravichandran Ashwin',
      'Mohammed Shami',
      'Bhuvneshwar Kumar',
      'Arshdeep Singh',
      'Yuzvendra Chahal',
      'Harshal Patel',
      'Mohammad Wasim Jr',
      'Mohammad Hasnain',
    ].includes(name)
  )
    return 'Bowler'
  return 'Batter'
}

export function Squads() {
  const groups = [
    { title: 'Playing XI', members: teams.map((t) => t.players) },
    { title: 'Bench', members: bench },
    { title: 'Support staff', members: coaches.map((name) => [name]) },
  ]
  return (
    <section className="paper panel squads" aria-label="Squads">
      <div className="teamNames">
        {teams.map((team, index) => (
          <h2 key={team.code}>
            <Flag india={index === 1} />
            {team.name}
          </h2>
        ))}
      </div>
      {groups.map(({ title, members }) => (
        <div className="squadGroup" key={title}>
          <h3>{title}</h3>
          <ol>
            {members[0].map((_, row) => (
              <li key={row}>
                {members.map((names, index) => {
                  const name = names[row]
                  const captain = ['Babar Azam', 'Rohit Sharma'].includes(name)
                  const keeper = ['Mohammad Rizwan', 'Dinesh Karthik'].includes(name)
                  const role = playerRole(name)
                  return (
                    <div className="squadMember" key={name}>
                      <Portrait
                        name={name}
                        india={index === 1}
                        bowler={role === 'Bowler' || role === 'Head coach'}
                      />
                      <div>
                        <span className="sr-only">{teams[index].name} </span>
                        <b>
                          {name}
                          {captain && <abbr title="Captain"> (C)</abbr>}
                          {keeper && <abbr title="Wicketkeeper"> (WK)</abbr>}
                        </b>
                        <small>{role}</small>
                      </div>
                    </div>
                  )
                })}
              </li>
            ))}
          </ol>
        </div>
      ))}
      <Credit url={sources.squads} label="2022 World Cup squads · ICC" />
    </section>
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
            {['Rank', 'Team', 'W', 'L', 'NR', 'Pts', 'NRR'].map((k) => (
              <th key={k} scope="col">
                {k}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {group.map(([name, ...stats], index) => (
            <tr key={name}>
              <td>{index + 1}</td>
              <th scope="row">{name}</th>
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

export function Headlines() {
  return (
    <p className="news panel">
      <Newspaper aria-hidden size={18} />
      No news right now.
    </p>
  )
}
