import { useId } from 'react'

import { cx } from '../lib/cx'
import { brand } from '../content'

/**
 * Relay mark: a broken orbit with two linked nodes around a warm core.
 * Part of the Habiff family, but its own instrument.
 */
export function RelayMark({ className }: { className?: string }) {
  const raw = useId()
  const id = raw.replace(/[^a-zA-Z0-9]/g, '')
  return (
    <svg viewBox="0 0 64 64" className={cx('shrink-0', className)} aria-hidden="true" fill="none">
      <defs>
        <linearGradient id={`relay-orbit-${id}`} x1="10" y1="6" x2="56" y2="58" gradientUnits="userSpaceOnUse">
          <stop offset="0" stopColor="#FFD0AE" />
          <stop offset="0.48" stopColor="#FFB27A" />
          <stop offset="1" stopColor="#F96B12" />
        </linearGradient>
        <radialGradient id={`relay-core-${id}`} cx="0.38" cy="0.32" r="0.8">
          <stop offset="0" stopColor="#FFF8F1" />
          <stop offset="0.42" stopColor="#FFC694" />
          <stop offset="0.82" stopColor="#FF8A3D" />
          <stop offset="1" stopColor="#F96B12" />
        </radialGradient>
      </defs>
      {/* broken outer orbit */}
      <circle
        cx="32"
        cy="32"
        r="25.5"
        stroke={`url(#relay-orbit-${id})`}
        strokeWidth="2"
        strokeLinecap="round"
        strokeDasharray="112 48"
        transform="rotate(-62 32 32)"
      />
      {/* inner dashed orbit */}
      <circle cx="32" cy="32" r="18.5" stroke="#F2F5FA" strokeOpacity="0.28" strokeWidth="1.2" strokeDasharray="2 5" />
      {/* link between the two nodes */}
      <path d="M45.5 20.5C44 32.5 34 42 20.5 45.5" stroke={`url(#relay-orbit-${id})`} strokeWidth="1.6" strokeDasharray="3 4" strokeLinecap="round" opacity="0.85" />
      {/* node A */}
      <circle cx="45.5" cy="20.5" r="5.4" fill="#0A0E17" stroke="#FFB27A" strokeWidth="2" />
      <circle cx="45.5" cy="20.5" r="1.9" fill="#FFB27A" />
      {/* node B */}
      <circle cx="20.5" cy="45.5" r="5.4" fill="#0A0E17" stroke="#F2F5FA" strokeOpacity="0.9" strokeWidth="2" />
      <circle cx="20.5" cy="45.5" r="1.9" fill="#F2F5FA" />
      {/* core */}
      <circle cx="32" cy="32" r="10.2" fill={`url(#relay-core-${id})`} />
      <circle cx="32" cy="32" r="10.2" stroke="#FFE3CC" strokeOpacity="0.5" strokeWidth="0.8" />
      <circle cx="32" cy="32" r="3.2" fill="#FFF8F1" />
    </svg>
  )
}

export function Logo({ className, showParent = true }: { className?: string; showParent?: boolean }) {
  return (
    <a href="#top" className={cx('group inline-flex items-center gap-2.5', className)} aria-label="Relay by habiff.si — back to top">
      <RelayMark className="size-8 transition-transform duration-500 group-hover:rotate-45" />
      <span className="flex items-baseline gap-2 leading-none">
        <span className="font-display text-[17px] font-semibold tracking-[-0.03em] text-bone">{brand.name}</span>
        {showParent && (
          <span className="hidden text-[10px] font-normal tracking-[-0.01em] text-steel/80 sm:inline">by habiff.si</span>
        )}
      </span>
    </a>
  )
}
