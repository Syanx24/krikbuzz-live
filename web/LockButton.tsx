import { useRef, type MouseEvent } from 'react'
import './lock.css'

type Props = {
  target?: string
  locked: boolean
  busy: boolean
  disabled: boolean
  onLock: () => Promise<boolean>
  children: string
}

export function LockButton({ target, locked, busy, disabled, onLock, children }: Props) {
  const shackle = useRef<SVGPathElement>(null)
  const tick = useRef<SVGPathElement>(null)

  async function press(event: MouseEvent<HTMLButtonElement>) {
    const button = event.currentTarget
    const handle = shackle.current
    const motion = matchMedia('(prefers-reduced-motion: no-preference)')
    const lift =
      motion.matches &&
      handle?.animate([{}, { transform: 'translateY(-3px) rotate(-32deg)' }, {}], {
        duration: 340,
        easing: 'ease-out',
      })

    // The icon changes with the question while the button keeps keyboard focus.
    // Ignore late responses for a previous question or a hidden panel.
    const accepted = await onLock()
    if (!accepted || !motion.matches || document.hidden || !handle?.getClientRects().length) return
    if (lift) lift.cancel()
    handle.animate(
      [
        { transform: 'translateY(-2px) rotate(-25deg)' },
        { transform: 'translateY(-3px)', offset: 0.32 },
        { transform: 'translateY(1px)', offset: 0.55 },
        { transform: 'translateY(-0.6px)', offset: 0.74 },
        { transform: 'none' },
      ],
      { duration: 360, easing: 'ease-out' },
    )
    tick.current?.animate([{ strokeDashoffset: 1 }, { strokeDashoffset: 0 }], {
      delay: 200,
      duration: 180,
      fill: 'backwards',
      easing: 'ease-out',
    })
    button.animate(
      [
        { transform: 'scale(1)', boxShadow: '0 0 0 0 #08745300' },
        { transform: 'scale(.98)', boxShadow: '0 0 0 0 #08745377', offset: 0.36 },
        { transform: 'scale(1.012)', boxShadow: '0 0 0 4px #08745340', offset: 0.6 },
        { transform: 'scale(1)', boxShadow: '0 0 0 8px #08745300' },
      ],
      { duration: 560, easing: 'ease-out' },
    )
  }

  return (
    <button
      type="button"
      className={'primary full pickLock' + (locked ? ' locked' : '')}
      disabled={disabled || locked || busy}
      aria-busy={busy}
      onClick={press}
    >
      <svg
        key={target}
        viewBox="0 0 24 24"
        aria-hidden="true"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <path ref={shackle} className="shackle" d="M7 11V7a5 5 0 0 1 10 0v4" />
        <rect x="3" y="10.5" width="18" height="12" rx="3" />
        {!locked && <path d="M12 15v3" strokeWidth="2.8" />}
        <path ref={tick} className="lockTick" d="m8.5 16.5 2.3 2.2 4.8-4.7" pathLength="1" />
      </svg>
      {children}
    </button>
  )
}
