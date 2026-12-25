import { createRoot } from 'react-dom/client'
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import {
  ArrowUpRight,
  Bell,
  MessageCircle,
  Radio,
  Sparkles,
  Trophy,
  UserRound,
  X,
  ChevronRight,
} from 'lucide-react'
import { api, read, save, useLive, wicketBannersEnabled } from './live.ts'
import { MatchFeed, Scoreboard, Scorecard } from './Match.tsx'
import { Recaps, useLastFinish } from './Highlights.tsx'
import { CatchUp } from './CatchUp.tsx'
import { Board, Chat, Prediction } from './Fans.tsx'
import { Alerts, Ask, Dialog } from './Dialogs.tsx'
import { Account } from './Profile.tsx'
import { avatarFor, FanAvatar } from './FanAvatar.tsx'
import { Markets } from './Markets.tsx'
import { Graphs } from './Graphs.tsx'
import { Info, Squads, Standings, OverList, Headlines } from './Sections.tsx'
import { teams, type Session } from '../shared/cricket.ts'
import './styles.css'
import './centre.css'
import './highlights.css'

type Modal = 'Leaderboard' | 'Ask the match' | 'Wicket alerts' | 'Account'

const sections = [
  'Info',
  'Live',
  'Scorecard',
  'Predictions',
  'Graphs',
  'Overs',
  'Highlights',
  'Squads',
  'Points table',
  'Full commentary',
  'News',
] as const
type Section = (typeof sections)[number]
function sectionFromHash(): Section {
  return (
    sections.find((tab) => '#' + tab.toLowerCase().replace(' ', '-') === location.hash) ??
    (navigator.onLine ? 'Live' : 'Scorecard')
  )
}

function MatchTabs({ selected, change }: { selected: Section; change: (tab: Section) => void }) {
  const strip = useRef<HTMLDivElement>(null)
  const [end, setEnd] = useState(false)
  useLayoutEffect(() => {
    const rail = strip.current!
    function check() {
      setEnd(rail.scrollWidth - rail.clientWidth - rail.scrollLeft < 3)
    }
    const el = rail.querySelector<HTMLElement>('[aria-pressed=true]')!
    function revealSelected() {
      const left = el.offsetLeft - rail.scrollLeft
      if (left < 0 || left + el.offsetWidth > rail.clientWidth - 36)
        rail.scrollLeft = el.offsetLeft - rail.clientWidth / 2 + el.offsetWidth / 2
      check()
    }
    const observer = new ResizeObserver(revealSelected)
    observer.observe(rail)
    for (const button of rail.querySelectorAll('button')) observer.observe(button)
    rail.addEventListener('scroll', check)
    revealSelected()
    return () => {
      observer.disconnect()
      rail.removeEventListener('scroll', check)
    }
  }, [selected])
  return (
    <div className="sectionStrip">
      <div role="group" aria-label="Match sections" ref={strip} className="matchTabs">
        {sections.map((tab) => (
          <button
            key={tab}
            className={tab === 'Predictions' ? 'pickTab' : ''}
            aria-pressed={tab === selected}
            onClick={() => change(tab)}
          >
            <span className="tabLabel">
              {tab}
              {tab === selected && <span aria-hidden className="tabMarker" />}
            </span>
          </button>
        ))}
      </div>
      {!end && (
        <button
          className="nextTabs"
          aria-label="More match sections"
          onClick={() => {
            const el = strip.current!
            el.scrollLeft += el.clientWidth * 0.74
          }}
        >
          <ChevronRight />
        </button>
      )}
    </div>
  )
}

const compactView = matchMedia('(max-width: 740px)')

function App() {
  const { feed, liveSeq, status, retry, wicket, dismissWicket, recap, dismissRecap } = useLive()
  const [session, setSession] = useState(() => read<Session | null>('session', null))
  const [retryProfile, requestProfile] = useState(0)
  const [profileError, setProfileError] = useState(false)
  const [modal, open] = useState<Modal>()
  const [chatActive, setChatActive] = useState(location.hash === '#chat')
  const [tab, pick] = useState<Section>(sectionFromHash)
  const [chatDraft, writeChat] = useState('')
  const [compact, setCompact] = useState(compactView.matches)
  const [inlineChat, setInlineChat] = useState(false)
  const panels = useRef<HTMLDivElement>(null)
  const revealChat = useRef(false)
  useEffect(() => {
    function resize() {
      if (compactView.matches && document.activeElement?.closest('.pulseRail .chat')) setInlineChat(true)
      setCompact(compactView.matches)
    }
    compactView.addEventListener('change', resize)
    return () => compactView.removeEventListener('change', resize)
  }, [])
  useLayoutEffect(() => {
    if (revealChat.current && inlineChat) {
      panels.current?.scrollIntoView({
        block: 'nearest',
        behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth',
      })
    }
    revealChat.current = false
  }, [inlineChat])
  useEffect(() => {
    const route = () => {
      setChatActive(location.hash === '#chat')
      if (location.hash !== '#chat') pick(sectionFromHash())
    }
    window.addEventListener('hashchange', route)
    return () => window.removeEventListener('hashchange', route)
  }, [])
  const changeTab = (next: Section) => {
    pick(next)
    setChatActive(false)
    history.replaceState(null, '', '#' + next.toLowerCase().replace(' ', '-'))
  }
  const active =
    modal === 'Leaderboard' || modal === 'Ask the match' ? modal : chatActive ? 'Chat' : 'Match centre'
  const last = feed.balls.at(-1)
  const finish = useLastFinish(feed)
  const close = () => open(undefined)
  const signIn = () => open('Account')
  const change = (s: Session | null) => {
    setSession(s)
    // Keep optional profile answers out of the persistent client cache.
    save(
      'session',
      s && {
        token: s.token,
        user: { id: s.user.id, name: s.user.name, role: s.user.role, avatar: avatarFor(s.user) },
      },
    )
    if (!s) writeChat('')
    close()
  }
  const online = status === 'Live'
  const props = { session, signIn, online }
  const token = session?.token
  useEffect(() => {
    let active = true
    const expire = () => {
      setSession(null)
      save('session', null)
      writeChat('')
    }
    const expired = (e: Event) => {
      if (token && (e as CustomEvent).detail === token) expire()
    }
    let attempt = 0
    const refresh = () => {
      if (!session) return
      setProfileError(false)
      const request = ++attempt
      void api<{ user: Session['user'] }>('/api/auth/me', undefined, session)
        .then((r) => {
          if (active && request === attempt && r.user)
            setSession((s) => (s && s.token === token ? { ...s, user: r.user } : s))
        })
        .catch(() => {
          if (active && request === attempt) setProfileError(true)
        })
    }
    const profile = (event: Event) => {
      const e = (event as CustomEvent).detail
      if (e.userId === session?.user.id) {
        if (e.deleted) expire()
        else refresh()
      }
    }
    window.addEventListener('expired', expired)
    window.addEventListener('fan-profile', profile)
    window.addEventListener('online', refresh)
    refresh()
    return () => {
      active = false
      window.removeEventListener('expired', expired)
      window.removeEventListener('fan-profile', profile)
      window.removeEventListener('online', refresh)
    }
  }, [token, retryProfile])
  const predictions = tab === 'Predictions'
  const live = tab === 'Live'
  const full = tab === 'Full commentary'
  const showInlineChat = compact && inlineChat && live
  const chat = (
    <Chat
      {...props}
      messages={feed.chat}
      entries={feed.leaderboard}
      text={chatDraft}
      update={writeChat}
      embedded={!chatActive}
    />
  )
  const home = () => {
    setChatActive(false)
    pick('Live')
  }
  const brandHome = (event: React.MouseEvent<HTMLAnchorElement>) => {
    home()
    // Restart the sequence together so the main ball waits for the dot to land.
    for (const motion of event.currentTarget.getAnimations({ subtree: true })) {
      if (!(motion instanceof CSSAnimation)) continue
      motion.currentTime = 0
      motion.play()
    }
  }
  const showBoard = () => open('Leaderboard')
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
        <div className="bar wrap mx-auto max-w-[1240px]">
          <a href="#" onClick={brandHome} className="brand" aria-label="Krikbuzz Live home">
            <img src="/ball.svg" width="43" height="36" alt="" />
            Krikbuzz
            <span className="brandLive">
              L
              <span className="brandI">
                <span>i</span>
              </span>
              ve
            </span>
          </a>
          <nav aria-label="Main">
            <a href="#main" onClick={home} aria-current={active === 'Match centre' ? 'page' : undefined}>
              <Radio className={online ? 'liveSignal' : undefined} />
              Match centre
            </a>
            <button
              aria-haspopup="dialog"
              aria-current={active === 'Leaderboard' ? 'page' : undefined}
              onClick={() => open('Leaderboard')}
            >
              <Trophy />
              Leaderboard
            </button>
            <button
              aria-haspopup="dialog"
              className="askNav"
              aria-current={active === 'Ask the match' ? 'page' : undefined}
              onClick={() => open('Ask the match')}
            >
              <Sparkles />
              Ask the match
            </button>
            <a
              className="chatLink"
              href="#chat"
              onClick={() => setChatActive(true)}
              aria-current={active === 'Chat' ? 'page' : undefined}
            >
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
            <button
              className="primary signin"
              onClick={signIn}
              aria-label={session?.user.name}
              title={session?.user.name}
              data-member={session ? true : undefined}
            >
              {session ? <FanAvatar id={avatarFor(session.user)} /> : <UserRound />}
              <span>{session?.user.name ?? 'Sign in'}</span>
            </button>
          </div>
        </div>
      </header>
      <main
        id="main"
        tabIndex={-1}
        className="wrap mx-auto max-w-[1240px]"
        data-feed={last && !chatActive && (live || full) ? (full ? 'full' : 'live') : undefined}
      >
        <h1 className="sr-only">India vs Pakistan · 2022 T20 World Cup replay</h1>
        {!online && status !== 'Connecting' && (
          <div className="notice" role="status">
            {last ? 'Showing saved scores. Reconnecting…' : 'Could not reach the match. Reconnecting…'}
            <button onClick={retry}>Retry</button>
          </div>
        )}
        {online && recap && <CatchUp recap={recap} dismiss={dismissRecap} session={session} />}

        {last ? (
          <>
            {!chatActive && <MatchTabs selected={tab} change={changeTab} />}
            {!chatActive && (live || tab === 'Scorecard') ? (
              <Scoreboard balls={feed.balls} status={status} liveSeq={liveSeq} />
            ) : (
              <div className="miniScore">
                <span className="live">
                  {online && <i />}
                  {status}
                </span>
                <b>
                  {teams[last.innings - 1].code} {last.score.runs}/{last.score.wickets}
                </b>{' '}
                {last.score.overs} ov
                <button
                  onClick={() => {
                    changeTab('Live')
                  }}
                >
                  Live score <ArrowUpRight />
                </button>
              </div>
            )}
            <div className="panelArea" hidden={chatActive}>
              <div
                ref={panels}
                className={live ? 'liveColumns' : 'fullFeed'}
                data-inline-chat={showInlineChat || undefined}
                hidden={!live && !full}
              >
                {compact && live && !chatActive && (
                  <div className="feedSwitch" role="radiogroup" aria-label="Live panel">
                    {['Commentary', 'Chat'].map((name) => (
                      <label key={name}>
                        <input
                          type="radio"
                          name="live-panel"
                          value={name}
                          checked={inlineChat === (name === 'Chat')}
                          onChange={() => {
                            revealChat.current = name === 'Chat'
                            setInlineChat(name === 'Chat')
                          }}
                        />
                        {name === 'Chat' && <MessageCircle size={15} aria-hidden />}
                        {name}
                      </label>
                    ))}
                  </div>
                )}
                <MatchFeed feed={feed} liveSeq={liveSeq} full={full} />
                {live && !chatActive && (!compact || inlineChat) && (
                  <aside className="pulseRail">
                    <button
                      className="askShortcut panel"
                      aria-label="Open Ask the match"
                      aria-haspopup="dialog"
                      onClick={() => open('Ask the match')}
                    >
                      <Sparkles />
                      <span>Ask the match</span>
                      <ArrowUpRight />
                    </button>
                    {chat}
                  </aside>
                )}
              </div>
              {tab === 'Scorecard' && (
                <div className="panel matchFeed">
                  <Scorecard key={last.game} balls={feed.balls} />
                </div>
              )}
              <div hidden={!predictions} className="pickZone">
                <Prediction key={session?.user.id} {...props} last={last} />
                {predictions && (
                  <Markets
                    key={session?.user.id}
                    {...props}
                    balls={feed.balls}
                    standings={feed.leaderboard}
                    showBoard={showBoard}
                  />
                )}
              </div>
              {tab === 'Graphs' && <Graphs balls={feed.balls} preferred={session?.user.profile?.team} />}
              {tab === 'Info' && <Info />}
              {tab === 'Squads' && <Squads />}
              {tab === 'Overs' && <OverList balls={feed.balls} />}
              {tab === 'Highlights' && <Recaps feed={feed} finish={finish} />}
              {tab === 'News' && <Headlines />}
              {tab === 'Points table' && <Standings />}
            </div>
            {chatActive && chat}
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
          <img src="/ball.svg" width="46" alt="" />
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
          title={modal === 'Account' ? (session ? 'Profile settings' : 'Join Krikbuzz Live') : modal}
          close={close}
        >
          {modal === 'Account' ? (
            <Account
              change={change}
              profileError={profileError}
              retryProfile={() => requestProfile((n) => n + 1)}
              session={session}
            />
          ) : modal === 'Ask the match' ? (
            <Ask online={online} />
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
  void navigator.serviceWorker.register('/sw.js', { updateViaCache: 'none' }).catch(() => {})
