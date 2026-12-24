import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Mic, Send, Sparkles, X } from 'lucide-react'
import { api, room, save, wicketBannersEnabled } from './live.ts'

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
      onKeyDown={(event) => {
        if (event.key !== 'Tab') return
        // Native modal inertness still allows Tab to leave for browser chrome.
        const controls = Array.from(
          event.currentTarget.querySelectorAll<HTMLElement>(
            'button:enabled,input:enabled,select:enabled,a[href],textarea:enabled,[tabindex="0"]',
          ),
        ).filter((el) => el.tabIndex >= 0 && el.getClientRects().length)
        const first = controls[0],
          last = controls.at(-1)
        if (!first || !last) return
        if (document.activeElement === (event.shiftKey ? first : last)) {
          event.preventDefault()
          const destination = event.shiftKey ? last : first
          destination.focus()
        }
      }}
      aria-labelledby="title"
      onClick={(e) => {
        if (e.target === ref.current) close()
      }}
    >
      <div className="modal" data-sheet={title}>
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
type Answer = { answer: string; seq: number; source: string; blocked?: boolean }

export function Ask({ online }: { online: boolean }) {
  const [question, write] = useState('')
  const [result, show] = useState<Answer>()
  const [asked, setAsked] = useState('')
  const [previous, remember] = useState<{ id: number; question: string; result: Answer }[]>([])
  const [turnId, setTurnId] = useState(0)
  const [phase, setPhase] = useState<'idle' | 'waiting' | 'stopped'>('idle')
  const busy = phase === 'waiting'
  const request = useRef<AbortController | null>(null)
  const thread = useRef<HTMLDivElement>(null)
  const composer = useRef<HTMLInputElement>(null)
  useEffect(() => {
    const box = thread.current
    if (box) box.scrollTop = box.scrollHeight
  }, [busy, result])
  const [error, fail] = useState('')
  const [listening, setListening] = useState(false)
  const mic = useRef<Recognition | null>(null)
  useEffect(() => {
    return () => {
      mic.current?.abort()
      request.current?.abort()
      request.current = null
    }
  }, [])
  function stop() {
    if (!request.current) return
    request.current.abort()
    request.current = null
    setPhase('stopped')
    write((draft) => draft || asked)
  }
  async function ask(text: string) {
    if (!text.trim() || request.current) return
    if (!online) {
      fail('Reconnect to ask about this match.')
      return
    }
    if (result) remember((turns) => [...turns.slice(-6), { id: turnId, question: asked, result }])
    setTurnId(turnId + 1)
    setAsked(text)
    const controller = new AbortController()
    request.current = controller
    setPhase('waiting')
    show(undefined)
    fail('')
    try {
      const answer = await api<Answer>(
        room + '/ask',
        { question: text },
        null,
        'POST',
        controller.signal,
      )
      if (request.current !== controller) return
      show(answer)
      write((draft) => (draft === text ? '' : draft))
    } catch (e) {
      if (request.current !== controller) return
      write((draft) => draft || text)
      fail((e as Error).message)
    } finally {
      if (request.current === controller) {
        request.current = null
        setPhase('idle')
      }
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
      {turnId === 0 && (
        <>
          <p>
            Ask about players, overs, partnerships or the chase. Answers use this replay up to the latest
            ball.
          </p>
          <div className="questions">
            {[
              'Who is the top scorer?',
              'What’s the run rate?',
              'How many sixes?',
              'What happened last ball?',
            ].map((q) => (
              <button
                key={q}
                onClick={(event) => {
                  if (event.detail === 0) composer.current?.focus({ preventScroll: true })
                  void ask(q)
                }}
              >
                {q}
              </button>
            ))}
          </div>
        </>
      )}
      {(previous.length > 0 || phase !== 'idle' || result) && (
        <div
          ref={thread}
          className="aiThread"
          role="region"
          aria-label="Ask the match conversation"
          tabIndex={0}
        >
          {[...previous, ...(busy || result ? [{ id: turnId, question: asked, result }] : [])].map(
            (turn, index) => {
              const latest = index === previous.length
              const reply = turn.result
              return (
                <div className="aiTurn" key={turn.id}>
                  <p className="aiPrompt">{turn.question}</p>
                  <div
                    key={reply ? 'reply' : 'checking'}
                    className={
                      'result' + (!reply ? ' thinking' : '') + (reply?.blocked ? ' blocked' : '')
                    }
                    role={latest ? 'status' : undefined}
                  >
                    <p>
                      {reply ? (
                        reply.answer
                      ) : (
                        <>
                          <Sparkles aria-hidden size={18} />
                          Checking the match…
                          <i aria-hidden />
                        </>
                      )}
                    </p>
                    {reply && !reply.blocked && (
                      <small>
                        {reply.source === 'ai' ? (
                          <>
                            <Sparkles size={13} aria-hidden /> Ask the match
                          </>
                        ) : (
                          'Scorecard lookup'
                        )}{' '}
                        · Delivery #{reply.seq}
                      </small>
                    )}
                  </div>
                </div>
              )
            },
          )}
          {phase === 'stopped' && <p role="status">Response stopped.</p>}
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
          ref={composer}
          aria-label="Match question"
          placeholder={listening ? 'Listening…' : 'Ask about this match…'}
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
        <button
          className="primary aiSend"
          type={busy ? 'button' : 'submit'}
          aria-label={busy ? 'Stop response' : 'Ask'}
          title={busy ? 'Stop response' : 'Ask'}
          aria-busy={busy}
          onClick={(event) => {
            if (!busy) return
            event.preventDefault()
            stop()
          }}
        >
          {busy ? <span className="stopGlyph" aria-hidden /> : <Send aria-hidden />}
        </button>
      </form>
      {error && <p role="alert">{error}</p>}
    </>
  )
}

const blocked =
  'Notifications are blocked. In your browser’s site settings, allow notifications for this address, then reload.'

async function waitForPush<T>(task: Promise<T>): Promise<T> {
  let timer: number | undefined
  try {
    return await Promise.race([
      task,
      new Promise<never>((_, reject) => {
        timer = window.setTimeout(
          () =>
            reject(
              new Error(
                'The browser is taking too long to connect. Check your network and reopen the bell to retry.',
              ),
            ),
          60000,
        )
      }),
    ])
  } finally {
    window.clearTimeout(timer)
  }
}

function matchesKey(sub: PushSubscription, key: string) {
  const bytes = sub.options.applicationServerKey
  if (!bytes) return false
  const encoded = btoa(String.fromCharCode(...new Uint8Array(bytes)))
  return encoded.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '') === key
}

export function Alerts() {
  const [banners, setBanners] = useState(wicketBannersEnabled)
  const [sub, setSub] = useState<PushSubscription | null>(null)
  const [key, setKey] = useState('')
  const [error, fail] = useState('')
  const [info, show] = useState('')
  const [busy, setBusy] = useState(false)
  const pending = useRef('')
  const receiptTimer = useRef<number | undefined>(undefined)
  useEffect(() => {
    if (
      !window.isSecureContext ||
      !('PushManager' in window) ||
      !('serviceWorker' in navigator) ||
      !('Notification' in window) ||
      import.meta.env.DEV
    ) {
      fail('Device alerts need a supported browser on HTTPS or a local production preview.')
      return
    }
    if (Notification.permission === 'denied') {
      fail(blocked)
      return
    }
    let active = true
    const received = (event: MessageEvent) => {
      if (
        pending.current &&
        event.data?.type === 'alert-shown' &&
        event.data.testId === pending.current
      ) {
        pending.current = ''
        window.clearTimeout(receiptTimer.current)
        show(
          'Test received by this browser. If no banner appeared, check your device’s notification settings and Do Not Disturb.',
        )
      }
    }
    navigator.serviceWorker.addEventListener('message', received)
    let timer: number
    const timeout = new Promise<never>((_, reject) => {
      timer = window.setTimeout(
        () => reject(new Error('Notification setup timed out. Reload the page and try again.')),
        10000,
      )
    })
    void Promise.race([
      Promise.all([api<{ publicKey: string | null }>(room + '/push'), navigator.serviceWorker.ready]),
      timeout,
    ])
      .then(async ([status, reg]) => {
        if (!status.publicKey) throw new Error('Device alerts are unavailable on this server.')
        const existing = await waitForPush(reg.pushManager.getSubscription())
        if (!active) return
        if (
          existing &&
          Notification.permission === 'granted' &&
          matchesKey(existing, status.publicKey)
        ) {
          // A browser can retain consent and a subscription across a database restore.
          await api(room + '/push', { subscription: existing })
          if (!active) return
          setSub(existing)
        } else if (existing) {
          show('Reconnect this browser to update the notification key.')
        }
        setKey(status.publicKey)
      })
      .catch((err) => {
        if (active) fail(err.message || 'Unable to check alerts. Reload and try again.')
      })
      .finally(() => window.clearTimeout(timer))
    return () => {
      active = false
      pending.current = ''
      window.clearTimeout(receiptTimer.current)
      window.clearTimeout(timer)
      navigator.serviceWorker.removeEventListener('message', received)
    }
  }, [])

  async function toggle() {
    setBusy(true)
    fail('')
    show('')
    pending.current = ''
    try {
      if (sub) {
        await api(room + '/push', { subscription: sub, remove: true })
        await sub.unsubscribe()
        setSub(null)
        show('Device alerts are off.')
        return
      }
      if ((await Notification.requestPermission()) !== 'granted') {
        fail(
          Notification.permission === 'denied'
            ? blocked
            : 'Allow notifications when prompted to enable device alerts.',
        )
        return
      }
      const reg = await navigator.serviceWorker.ready
      let existing = await waitForPush(reg.pushManager.getSubscription())
      if (existing && !matchesKey(existing, key)) {
        await existing.unsubscribe()
        existing = null
      }
      const subscription =
        existing ??
        (await waitForPush(
          reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key }),
        ))
      try {
        await api(room + '/push', { subscription })
      } catch (err) {
        if (!existing) await subscription.unsubscribe().catch(() => {})
        throw err
      }
      setSub(subscription)
      show('Device alerts are on. Send a test to check this browser.')
    } catch (err) {
      fail(
        Notification.permission === 'denied'
          ? blocked
          : err instanceof DOMException
            ? 'Could not connect to the push service. Try a regular browser window and check your network.'
            : err instanceof Error
              ? err.message
              : 'Unable to update device alerts.',
      )
    } finally {
      setBusy(false)
    }
  }

  async function test() {
    if (!sub) return
    setBusy(true)
    fail('')
    const testId = crypto.randomUUID()
    pending.current = testId
    show('Sending a test to this browser…')
    try {
      await api(room + '/push/test', { subscription: sub, testId })
      if (pending.current === testId) {
        show('Push service accepted the test. Waiting for this browser to receive it…')
        receiptTimer.current = window.setTimeout(() => {
          if (pending.current === testId)
            show(
              'No receipt yet. Reload this tab, turn device alerts off and on, then send another test.',
            )
        }, 15000)
      }
    } catch (err) {
      if (pending.current === testId) {
        pending.current = ''
        show('')
        fail(err instanceof Error ? err.message : 'Could not send the test. Try again.')
      }
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="alertSettings">
      <label>
        <input
          type="checkbox"
          checked={banners}
          onChange={(e) => {
            setBanners(e.target.checked)
            save('krikbuzz:wicket-banners', e.target.checked ? 'on' : 'off')
          }}
        />
        Show a banner during live play
      </label>
      <p>
        See the batter and score<span className="wicketTiming"> when a wicket falls</span> in this tab.
      </p>
      <h3>Device notifications</h3>
      <p>Receive wicket alerts even when this tab is closed.</p>
      {!key && !error && <p role="status">Checking notification settings…</p>}
      {key && (
        <div className="pushActions">
          {sub && (
            <button className="primary" disabled={busy} onClick={test}>
              Send test alert
            </button>
          )}
          <button className={sub ? 'turnOff' : 'primary full'} disabled={busy} onClick={toggle}>
            {sub ? 'Turn off alerts' : busy ? 'Connecting to the push service…' : 'Enable wicket alerts'}
          </button>
        </div>
      )}
      {info && <p role="status">{info}</p>}
      {error && <p role="alert">{error}</p>}
    </div>
  )
}
