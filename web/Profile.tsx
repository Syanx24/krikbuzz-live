import { useId, useLayoutEffect, useState, type FormEvent } from 'react'
import { ChevronDown, LogOut, Trash2 } from 'lucide-react'
import type { Fan, Session } from '../shared/cricket.ts'
import { ageRanges, type Preferences } from '../shared/profile.ts'
import { api } from './live.ts'
import { AvatarPicker } from './FanAvatar.tsx'
import './profile.css'

type Props = {
  profileError: boolean
  retryProfile: () => void
  session: Session | null
  change: (session: Session | null) => void
}

function Username({ name = '' }: { name?: string }) {
  return (
    <label>
      Username
      <input
        name="name"
        aria-label="Username (display name)"
        defaultValue={name}
        maxLength={40}
        autoComplete="nickname"
        placeholder="How fans will see you"
        required
      />
    </label>
  )
}

// Keep custom entries possible for leagues and teams outside the suggestions.
function SuggestedField({
  label,
  field,
  initial,
  items,
  placeholder,
}: {
  label: string
  field: string
  initial?: string
  items: string[]
  placeholder: string
}) {
  const id = useId()
  const [text, setText] = useState(initial ?? '')
  const [open, show] = useState(false)
  const [active, highlight] = useState(-1)
  const [above, setAbove] = useState(false)
  const matches = items.filter((item) => item.toLowerCase().includes(text.trim().toLowerCase()))
  const visible = open && matches.length > 0
  function choose(item: string) {
    setText(item)
    show(false)
    highlight(-1)
  }
  function reveal(input: HTMLInputElement) {
    const rect = input.getBoundingClientRect()
    const bounds = input.closest('dialog')!.getBoundingClientRect()
    const bottom = Math.min(bounds.bottom, window.visualViewport?.height ?? innerHeight)
    setAbove(bottom - rect.bottom < 196 && bottom - rect.bottom < rect.top - bounds.top)
    highlight(-1)
    show(true)
  }
  useLayoutEffect(() => {
    if (active >= 0 && visible)
      document.getElementById(id + '-' + active)?.scrollIntoView({ block: 'nearest' })
  }, [active, visible, id])
  return (
    <div className="suggested">
      <label htmlFor={id}>{label}</label>
      <input
        id={id}
        name={field}
        autoComplete="off"
        maxLength={48}
        placeholder={placeholder}
        role="combobox"
        aria-autocomplete="list"
        aria-expanded={visible}
        aria-controls={id + '-options'}
        aria-activedescendant={visible && active >= 0 ? id + '-' + active : undefined}
        value={text}
        onChange={(e) => {
          setText(e.target.value)
          reveal(e.currentTarget)
        }}
        onClick={(e) => reveal(e.currentTarget)}
        onBlur={() => show(false)}
        onKeyDown={(e) => {
          if (e.key === 'Escape' && visible) {
            e.preventDefault()
            e.stopPropagation()
            show(false)
            highlight(-1)
          } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
            if (!matches.length) return
            e.preventDefault()
            if (!visible) reveal(e.currentTarget)
            highlight((i) =>
              e.key === 'ArrowDown' ? (i + 1) % matches.length : i <= 0 ? matches.length - 1 : i - 1,
            )
          } else if (e.key === 'Enter' && visible && active >= 0) {
            e.preventDefault()
            choose(matches[active])
          }
        }}
      />
      <ul
        role="listbox"
        aria-label={field === 'team' ? 'Suggested teams' : 'Suggested leagues'}
        className={above ? 'options above' : 'options'}
        id={id + '-options'}
        hidden={!visible}
      >
        {matches.map((item, i) => (
          <li
            key={item}
            role="option"
            id={id + '-' + i}
            aria-selected={active === i}
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => choose(item)}
          >
            {item}
          </li>
        ))}
      </ul>
    </div>
  )
}

function CricketFields({ profile = {} }: { profile?: Preferences }) {
  return (
    <fieldset className="cricketFields">
      <legend>Cricket preferences</legend>
      <p>Private to you. Leave any question blank.</p>
      <div>
        <label>
          Country
          <input
            name="country"
            autoComplete="country-name"
            maxLength={48}
            defaultValue={profile.country}
          />
        </label>
        <label>
          Age range
          <select name="ageRange" defaultValue={profile.ageRange ?? ''}>
            <option value="">Skip</option>
            {ageRanges.map((age) => (
              <option key={age}>{age}</option>
            ))}
          </select>
        </label>
        <SuggestedField
          label="National team"
          field="team"
          initial={profile.team}
          placeholder="Team you support"
          items={[
            'India',
            'Pakistan',
            'Australia',
            'Bangladesh',
            'England',
            'New Zealand',
            'South Africa',
            'Sri Lanka',
            'West Indies',
            'Afghanistan',
          ]}
        />
        <SuggestedField
          label="Favourite league"
          field="league"
          initial={profile.league}
          placeholder="e.g. IPL"
          items={['IPL', 'WPL', 'PSL', 'BBL', 'CPL', 'SA20', 'The Hundred']}
        />
        <label>
          Which team do you follow in that league?
          <input name="leagueTeam" maxLength={48} defaultValue={profile.leagueTeam} />
        </label>
      </div>
    </fieldset>
  )
}

export function Account({ session, change, profileError, retryProfile }: Props) {
  const [signup, toggle] = useState(false)
  const [personalize, setPersonalize] = useState(false)
  const [deleting, setDeleting] = useState(false)
  const [error, fail] = useState('')
  const [busy, setBusy] = useState(false)
  function clear() {
    setPersonalize(false)
    fail('')
  }
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (busy) return
    fail('')
    setBusy(true)
    const { name, email, password, ...profile } = Object.fromEntries(new FormData(event.currentTarget))
    try {
      if (!session) {
        const credentials = signup ? { name, email, password, profile } : { email, password }
        change(await api<Session>('/api/auth/' + (signup ? 'signup' : 'login'), credentials))
      } else if (deleting) {
        await api('/api/auth/me', { password }, session, 'DELETE')
        change(null)
      } else {
        const { user } = await api<{ user: Fan }>('/api/auth/me', { name, profile }, session, 'PATCH')
        change({ token: session.token, user })
      }
    } catch (e) {
      fail((e as Error).message)
    } finally {
      setBusy(false)
    }
  }
  if (!session)
    return (
      <>
        <p>{signup ? 'Create an account' : 'Sign in'} to make predictions and join fan chat.</p>
        <form className="account" onSubmit={submit}>
          {signup && <Username />}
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
          {signup && (
            <>
              <button
                type="button"
                className="personalize"
                aria-expanded={personalize}
                onClick={() => setPersonalize(!personalize)}
              >
                {personalize ? 'Skip these questions' : 'Personalize your cricket · Optional'}
                <ChevronDown size={18} />
              </button>
              {personalize && <CricketFields />}
            </>
          )}
          {error && <p role="alert">{error}</p>}
          <button className="primary" disabled={busy}>
            {busy ? 'Please wait…' : signup ? 'Create account' : 'Sign in'}
          </button>
        </form>
        <button
          className="link"
          disabled={busy}
          onClick={() => {
            toggle(!signup)
            clear()
          }}
        >
          {signup ? 'Already registered? Sign in' : 'New here? Create account'}
        </button>
      </>
    )
  if (!session.user.profile)
    return (
      <div className="account">
        <p role="status">{profileError ? 'Unable to load your private profile.' : 'Loading profile…'}</p>
        {profileError && (
          <button className="primary" onClick={retryProfile}>
            Retry
          </button>
        )}
        <button
          onClick={() => {
            void api('/api/auth/logout', {}, session).catch(() => {})
            change(null)
          }}
        >
          <LogOut /> Sign out
        </button>
      </div>
    )
  if (deleting)
    return (
      <form className="account" onSubmit={submit} key="delete">
        <h3>Delete your account?</h3>
        <p>
          This permanently removes your profile, predictions and points, erases the text of your messages
          and signs you out on every device.
        </p>
        <label>
          Confirm your password
          <input
            name="password"
            type="password"
            required
            autoComplete="current-password"
            maxLength={128}
          />
        </label>
        {error && <p role="alert">{error}</p>}
        <button className="eraseProfile" disabled={busy}>
          {busy ? 'Deleting…' : 'Delete permanently'}
        </button>
        <button
          type="button"
          disabled={busy}
          onClick={() => {
            setDeleting(false)
            clear()
          }}
        >
          Cancel
        </button>
      </form>
    )
  return (
    <form className="account" onSubmit={submit} key="edit">
      <div className="profileIdentity">
        <span>{session.user.email}</span>
        <button
          type="button"
          disabled={busy}
          onClick={() => {
            void api('/api/auth/logout', {}, session).catch(() => {})
            change(null)
          }}
        >
          <LogOut />
          Sign out
        </button>
      </div>
      <AvatarPicker user={session.user} />
      <Username name={session.user.name} />
      <CricketFields profile={session.user.profile} />
      {error && <p role="alert">{error}</p>}
      <button className="primary" disabled={busy}>
        {busy ? 'Saving…' : 'Save profile'}
      </button>
      {session.user.role === 'fan' && (
        <button
          type="button"
          className="removeProfile"
          disabled={busy}
          onClick={() => {
            clear()
            setDeleting(true)
          }}
        >
          <Trash2 />
          Delete account
        </button>
      )}
    </form>
  )
}
