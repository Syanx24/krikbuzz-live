import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Mic, Send, Sparkles, X } from 'lucide-react'
import type { Session } from '../shared/cricket.ts'
import { api, room } from './live.ts'

export function Dialog({
  title,
  children,
  close,
}: {
  title: string
  children: ReactNode
  close: () => void
}) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const trigger = document.activeElement
    const dialog = ref.current!
    dialog.showModal()
    return () => {
      dialog.close()
      if (trigger instanceof HTMLElement && trigger.isConnected) trigger.focus({ preventScroll: true })
    }
  }, [])
  return (
    <dialog
      ref={ref}
      onCancel={close}
      aria-labelledby="title"
      onClick={(e) => {
        if (e.target === ref.current) close()
      }}
    >
      <div className="modal">
        <div className="sectionTitle">
          <h2 id="title">{title}</h2>
          <button className="icon" aria-label="Close" onClick={close}>
            <X />
          </button>
        </div>
        {children}
      </div>
    </dialog>
  )
}

export function Account({
  session,
  change,
}: {
  session: Session | null
  change: (s: Session | null) => void
}) {
  const [signup, toggle] = useState(false)
  const [error, fail] = useState('')
  const [busy, setBusy] = useState(false)
  async function submit(form: HTMLFormElement) {
    fail('')
    setBusy(true)
    try {
      const s = await api<Session>(
        '/api/auth/' + (signup ? 'signup' : 'login'),
        Object.fromEntries(new FormData(form)),
      )
      change(s)
    } catch (e) {
      fail((e as Error).message)
    } finally {
      setBusy(false)
    }
  }
  if (session)
    return (
      <>
        <p>
          Signed in as {session.user.name} ({session.user.email})
        </p>
        <button
          className="primary full"
          onClick={() => {
            void api('/api/auth/logout', {}, session).catch(() => {})
            change(null)
          }}
        >
          Sign out
        </button>
      </>
    )
  return (
    <>
      <p>
        {signup
          ? 'Create an account to make predictions and join fan chat.'
          : 'Sign in to make predictions and join fan chat.'}
      </p>
      <form
        className="account"
        onSubmit={(e) => {
          e.preventDefault()
          void submit(e.currentTarget)
        }}
      >
        {signup && (
          <label>
            Display name
            <input name="name" maxLength={40} autoComplete="name" required />
          </label>
        )}
        <label>
          Email
          <input name="email" type="email" autoComplete="email" required maxLength={254} />
        </label>
        <label>
          Password
          <input
            name="password"
            type="password"
            minLength={8}
            maxLength={128}
            placeholder="At least 8 characters"
            required
            autoComplete={signup ? 'new-password' : 'current-password'}
          />
        </label>
        {error && <p role="alert">{error}</p>}
        <button className="primary" disabled={busy}>
          {busy ? 'Please wait…' : signup ? 'Create account' : 'Sign in'}
        </button>
      </form>
      <button
        className="link"
        onClick={() => {
          toggle(!signup)
          fail('')
        }}
      >
        {signup ? 'Already registered? Sign in' : 'New here? Create account'}
      </button>
    </>
  )
}

type Recognition = {
  lang: string
  start: () => void
  abort: () => void
  onresult: (e: { results: { transcript: string }[][] }) => void
  onerror: () => void
  onend: () => void
}
type Speech = new () => Recognition
const browser = window as Window & { SpeechRecognition?: Speech; webkitSpeechRecognition?: Speech }
const SpeechInput = browser.SpeechRecognition || browser.webkitSpeechRecognition
type Answer = { answer: string; seq: number; source: string }

export function Ask() {
  const [question, write] = useState('')
  const [result, show] = useState<Answer>()
  const [asked, setAsked] = useState('')
  const [error, fail] = useState('')
  const [busy, wait] = useState(false)
  const [listening, setListening] = useState(false)
  const mic = useRef<Recognition | null>(null)
  useEffect(() => () => mic.current?.abort(), [])
  async function ask(text: string) {
    if (!text.trim()) return
    setAsked(text)
    wait(true)
    show(undefined)
    fail('')
    try {
      show(await api<Answer>(room + '/ask', { question: text }))
      write('')
    } catch (e) {
      fail((e as Error).message)
    } finally {
      wait(false)
    }
  }
  function listen() {
    if (!SpeechInput) return
    if (listening) {
      mic.current?.abort()
      return
    }
    const input = new SpeechInput()
    mic.current = input
    input.lang = 'en-IN'
    input.onresult = (e) => {
      write(e.results[0][0].transcript)
    }
    input.onend = () => setListening(false)
    input.onerror = () => {
      setListening(false)
      fail('Could not hear you. Check microphone access or type your question.')
    }
    fail('')
    setListening(true)
    try {
      input.start()
    } catch {
      input.onerror()
    }
  }
  return (
    <>
      <p>Ask about this innings. Answers use recorded deliveries.</p>
      <div className="questions">
        {[
          'Who is the top scorer?',
          'What’s the run rate?',
          'How many sixes?',
          'What happened last ball?',
        ].map((q) => (
          <button key={q} disabled={busy} onClick={() => void ask(q)}>
            {q}
          </button>
        ))}
      </div>
      {(busy || result) && (
        <div className="result" role="status">
          <b>{asked}</b>
          <p>{busy ? 'Checking the scorecard…' : result?.answer}</p>
          {result && (
            <small>
              {result.source === 'ai' ? (
                <>
                  <Sparkles size={13} /> AI match lookup
                </>
              ) : (
                'Scorecard lookup'
              )}{' '}
              · Delivery #{result.seq}
            </small>
          )}
        </div>
      )}
      <form
        className="askForm"
        onSubmit={(e) => {
          e.preventDefault()
          void ask(question)
        }}
      >
        <input
          aria-label="Match question"
          placeholder={listening ? 'Listening…' : 'Ask a question…'}
          maxLength={300}
          required
          value={question}
          onChange={(e) => write(e.target.value)}
        />
        {SpeechInput && (
          <button
            className="icon"
            type="button"
            aria-pressed={listening}
            aria-label="Voice input"
            onClick={listen}
          >
            <Mic />
          </button>
        )}
        <button className="primary" aria-label="Ask" disabled={busy}>
          <Send />
        </button>
      </form>
      {error && <p role="alert">{error}</p>}
    </>
  )
}

export function Alerts() {
  const [sub, setSub] = useState<PushSubscription | null>(null)
  const [key, setKey] = useState('')
  const [error, fail] = useState('')
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    if (
      !('PushManager' in window) ||
      !('serviceWorker' in navigator) ||
      !('Notification' in window) ||
      import.meta.env.DEV
    ) {
      fail('Web push needs a supported browser and a secure production build.')
      return
    }
    let timer: number
    const timeout = new Promise<never>((_, reject) => {
      timer = window.setTimeout(() => reject(new Error('Service worker timeout')), 8000)
    })
    void Promise.race([
      Promise.all([api<{ publicKey: string | null }>(room + '/push'), navigator.serviceWorker.ready]),
      timeout,
    ])
      .then(async ([status, reg]) => {
        if (!status.publicKey) {
          fail('Wicket notifications are not enabled on this server.')
          return
        }
        setSub(await reg.pushManager.getSubscription())
        setKey(status.publicKey)
      })
      .catch(() => fail('Unable to load notification settings. Refresh the page and try again.'))
      .finally(() => window.clearTimeout(timer))
    return () => window.clearTimeout(timer)
  }, [])
  async function toggle() {
    setBusy(true)
    fail('')
    try {
      if (!sub && (await Notification.requestPermission()) !== 'granted') throw new Error()
      const reg = await navigator.serviceWorker.ready
      const subscription =
        sub ?? (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key }))
      await api(room + '/push', { subscription, remove: !!sub })
      if (sub) await sub.unsubscribe()
      setSub(sub ? null : subscription)
    } catch {
      fail('Could not update notifications. Check browser permissions and try again.')
    } finally {
      setBusy(false)
    }
  }
  return (
    <>
      <p>Receive a notification when a wicket falls in the demo match, even with this tab closed.</p>
      {!key && !error && <p role="status">Checking notification settings…</p>}
      {key && (
        <button className="primary full" disabled={busy} onClick={toggle}>
          {sub ? 'Turn off alerts' : 'Enable wicket alerts'}
        </button>
      )}
      {error && <p role="alert">{error}</p>}
    </>
  )
}
