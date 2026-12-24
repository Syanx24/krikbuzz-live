import { Check } from 'lucide-react'
import type { Fan } from '../shared/cricket.ts'
import { avatarIds, isAvatar, type AvatarId } from '../shared/profile.ts'

// The fallback also works for existing accounts without a saved icon.
export function avatarFor(user: Pick<Fan, 'id' | 'profile'> & { avatar?: AvatarId | null }) {
  const saved = user.profile ? user.profile.avatar : user.avatar
  return isAvatar(saved) ? saved : avatarIds[(user.id - 1) % avatarIds.length]
}

const portraits = {
  cap: ['Blue cap', '#ffd372', '#c87845', '#192638', '#2155ad'],
  buns: ['Twin buns', '#8ee5de', '#87442e', '#302038', '#b73662'],
  glasses: ['Round glasses', '#c4b6fa', '#ffb783', '#46243a', '#086c68'],
  band: ['Gold headband', '#ff9e87', '#a45631', '#272135', '#385097'],
  beard: ['Full beard', '#91dacf', '#e4945d', '#2c2634', '#164f55'],
  ponytail: ['High ponytail', '#ffe49d', '#a75839', '#341d32', '#82479e'],
  shades: ['Sunglasses', '#ffada3', '#ec985f', '#452638', '#096956'],
  curls: ['Curly hair', '#acccff', '#783f34', '#211d35', '#c14436'],
} as const satisfies Record<AvatarId, readonly string[]>

export function FanAvatar({ id }: { id: AvatarId }) {
  const [, sky, skin, hair, kit] = portraits[id]
  const laughing = id === 'band' || id === 'buns' || id === 'shades'
  return (
    <svg className="fanAvatar" data-avatar={id} viewBox="0 0 96 96" aria-hidden="true" focusable="false">
      <rect width="96" height="96" fill={sky} />
      <g fill={hair}>
        {id === 'buns' && (
          <>
            <circle cx="23" cy="22" r="14" />
            <circle cx="73" cy="22" r="14" />
          </>
        )}
        {id === 'ponytail' && (
          <>
            <path d="M47 19C58-10 89 6 85 36Q82 56 94 64Q72 76 66 54Z" />
            <ellipse cx="62" cy="18" rx="10" ry="9" fill={kit} />
          </>
        )}
        <path d="M19 51Q10 11 48 10Q86 10 77 52L69 62H26Z" />
      </g>
      <path d="M6 99Q10 74 42 72H54Q86 74 90 99Z" fill={kit} />
      <path d="M30 75L48 92L66 75L58 72H38Z" fill="#fff8e8" />
      <path d="M37 61V76L48 84L59 76V61Z" fill={skin} />
      <path d="M37 65V74Q50 81 59 71V65Z" fill="#502131" opacity=".28" />
      <g fill={skin}>
        <circle cx="23" cy="51" r="7" />
        <circle cx="73" cy="51" r="7" />
        <path d="M23 42Q23 18 48 18Q73 18 73 42V51C73 82 23 82 23 51Z" />
      </g>
      {id === 'beard' && (
        <path
          d="M22 46L29 56Q33 61 40 56Q48 53 56 56Q63 61 67 56L74 46Q76 76 48 78Q20 76 22 46"
          fill={hair}
        />
      )}
      <g fill="none" stroke={hair} strokeWidth="3" strokeLinecap="round">
        <path d="M30 42Q34 39 39 41M57 41Q62 39 66 42" />
        {id === 'buns' ? (
          <path d="M30 51Q35 44 40 51M56 51Q61 44 66 51" />
        ) : (
          <g fill="#211b2a" stroke="none">
            <ellipse cx="35" cy="49" rx="2.7" ry="3.7" />
            <ellipse cx="61" cy="49" rx="2.7" ry="3.7" />
          </g>
        )}
        <path d="M48 49L46 54H49" stroke="#57202c" strokeWidth="2" opacity=".45" />
        {laughing ? (
          <path d="M39 59Q48 61 57 59C56 71 40 71 39 59Z" stroke="none" fill="#fff8e8" />
        ) : (
          <path d="M42 60Q48 66 54 60" stroke={id === 'beard' ? '#fff8e8' : '#502032'} />
        )}
        {id === 'glasses' && (
          <>
            <path d="M44 48H52M20 46L26 48M70 48L76 46" />
            <circle cx="35" cy="49" r="9" />
            <circle cx="61" cy="49" r="9" />
          </>
        )}
      </g>
      <g fill={hair}>
        {id === 'cap' ? (
          <>
            <path d="M17 37Q14 6 47 6Q76 6 78 32Z" fill={kit} />
            <path d="M17 33Q62 21 87 33Q91 39 71 38Q48 30 17 38Z" fill="#172d69" />
            <path d="M43 14L53 20L43 26Z" fill={sky} />
          </>
        ) : id === 'band' || id === 'curls' ? (
          <>
            {[22, 33, 46, 59, 71].map((x, i) => (
              <circle key={x} cx={x} cy={[26, 19, 20, 17, 26][i]} r={i % 2 ? 13 : 11} />
            ))}
            {id === 'band' && <path d="M18 27Q48 22 78 27V38Q48 32 18 38Z" fill="#ffdb69" />}
          </>
        ) : id === 'buns' || id === 'ponytail' ? (
          <path d="M20 44Q10 14 45 12Q79 5 76 45Q58 44 52 23Q46 38 20 44Z" />
        ) : (
          <path d="M21 46Q17 36 19 26L13 17Q30 22 42 11L40 5Q77 6 76 44Q69 42 67 26Q50 38 26 32Z" />
        )}
        {id === 'shades' && (
          <>
            <path
              d="M20 42H76L74 47Q72 58 60 56Q52 56 51 47H45Q43 58 33 56Q24 56 22 47Z"
              fill="#102937"
            />
            <path d="M32 45L28 50M59 45L55 50" stroke="#79e7dc" strokeWidth="3" />
          </>
        )}
      </g>
    </svg>
  )
}

export function AvatarPicker({ user }: { user: Fan }) {
  const selected = avatarFor(user)
  return (
    <fieldset className="avatarPicker">
      <legend>Choose your avatar</legend>
      <div>
        {avatarIds.map((id) => (
          <label key={id} title={portraits[id][0]}>
            <input
              type="radio"
              name="avatar"
              aria-label={portraits[id][0]}
              value={id}
              defaultChecked={selected === id}
            />
            <FanAvatar id={id} />
            <Check className="avatarCheck" aria-hidden="true" />
          </label>
        ))}
      </div>
    </fieldset>
  )
}
