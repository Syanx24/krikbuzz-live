import { createRoot } from 'react-dom/client'
import { useEffect, useState } from 'react'
import { Bell, MessageCircle, Radio, Sparkles, Trophy, UserRound, X } from 'lucide-react'
import { api, read, save, useLive, wicketBannersEnabled } from './live.ts'
import { MatchFeed, Scoreboard } from './Match.tsx'
import { Board, Chat, Prediction } from './Fans.tsx'
import { Account, Alerts, Ask, Dialog } from './Dialogs.tsx'
import { teams, type Session } from '../shared/cricket.ts'
import './styles.css'

type Modal = 'Leaderboard' | 'Ask the match' | 'Wicket alerts' | 'Account'
function App() {
  const { feed, status, retry, wicket, dismissWicket } = useLive()
  const [session, setSession] = useState(() => read<Session | null>('session', null))
  const [modal, open] = useState<Modal>()
  const last = feed.balls.at(-1)
  const close = () => open(undefined)
  const signIn = () => open('Account')
  const change = (s: Session | null) => {
    setSession(s)
    save('session', s)
    close()
  }
  const online = status === 'Live'
  const props = { session, signIn, online }
  useEffect(() => {
    const expire = () => {
      setSession(null)
      save('session', null)
    }
    window.addEventListener('expired', expire)
    if (session) void api('/api/auth/me', undefined, session).catch(() => {})
    return () => window.removeEventListener('expired', expire)
  }, [session])
  useEffect(() => {
    if (last)
      document.title =
        teams[last.innings - 1].code +
        ' ' +
        last.score.runs +
        '/' +
        last.score.wickets +
        ' · Krikbuzz Live'
  }, [last])
  return (
    <>
      <a className="skip" href="#main">
        Skip to match
      </a>
      <header>
        <div className="bar wrap mx-auto max-w-[1184px]">
          <a href="#" className="brand" aria-label="Krikbuzz Live home">
            <img src="/ball.svg" width="43" height="36" alt="" />
            Krikbuzz<span>Live</span>
          </a>
          <nav aria-label="Main">
            <a href="#main" aria-current="page">
              <Radio />
              Match centre
            </a>
            <button onClick={() => open('Leaderboard')}>
              <Trophy />
              Leaderboard
            </button>
            <button onClick={() => open('Ask the match')}>
              <Sparkles />
              Ask the match
            </button>
            <a className="chatLink" href="#chat">
              <MessageCircle />
              Chat
            </a>
          </nav>
          <div className="actions">
            <button
              className="icon bell"
              aria-label="Wicket alerts"
              onClick={() => open('Wicket alerts')}
            >
              <Bell />
            </button>
            <button className="primary signin" onClick={signIn}>
              <UserRound />
              <span>{session?.user.name ?? 'Sign in'}</span>
            </button>
          </div>
        </div>
      </header>
      <main id="main" className="wrap mx-auto max-w-[1184px]">
        <h1 className="sr-only">India vs Pakistan · 2022 T20 World Cup replay</h1>
        {!online && status !== 'Connecting' && (
          <div className="notice" role="status">
            {last ? 'Showing saved scores. Reconnecting…' : 'Could not reach the match. Reconnecting…'}
            <button onClick={retry}>Retry</button>
          </div>
        )}
        {last ? (
          <>
            <Scoreboard balls={feed.balls} status={status} />
            <div className="columns">
              <MatchFeed feed={feed} offline={!online && !navigator.onLine} />
              <aside>
                <Prediction {...props} last={last} showBoard={() => open('Leaderboard')} />
                <Chat {...props} messages={feed.chat} />
              </aside>
            </div>
          </>
        ) : (
          <div className="loading" role="status">
            <Radio />
            Connecting to the match…
          </div>
        )}
      </main>
      {wicket && online && !modal && wicketBannersEnabled() && (
        <div
          className="wicketToast"
          key={wicket.seq}
          data-seq={wicket.seq}
          role="status"
          aria-atomic="true"
        >
          <span className="token token-W" aria-hidden="true">
            W
          </span>
          <div>
            <b>Wicket! {wicket.batter} is out</b>
            <p>
              {teams[wicket.innings - 1].code} {wicket.score.runs}/{wicket.score.wickets} ·{' '}
              {wicket.score.overs} overs
            </p>
          </div>
          <button className="icon" aria-label="Dismiss wicket alert" onClick={dismissWicket}>
            <X />
          </button>
        </div>
      )}
      {modal && (
        <Dialog
          key={modal}
          title={modal === 'Account' && !session ? 'Join Krikbuzz Live' : modal}
          close={close}
        >
          {modal === 'Account' ? (
            <Account change={change} session={session} />
          ) : modal === 'Ask the match' ? (
            <Ask />
          ) : modal === 'Wicket alerts' ? (
            <Alerts />
          ) : (
            <Board entries={feed.leaderboard} session={session} />
          )}
        </Dialog>
      )}
    </>
  )
}
createRoot(document.getElementById('root')!).render(<App />)
if (import.meta.env.PROD && 'serviceWorker' in navigator)
  void navigator.serviceWorker.register('/sw.js').catch(() => {})
