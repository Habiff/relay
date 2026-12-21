import { useId } from 'react'

import { cx } from '../lib/cx'
import { brand } from '../content'

/**
 * Rume mark: one open doorway with a warm light inside.
 * Two shapes only, so it reads at any size. Part of the Habiff family.
 */
export function RumeMark({ className }: { className?: string }) {
  const raw = useId()
  const id = raw.replace(/[^a-zA-Z0-9]/g, '')
  return (
    <svg viewBox="0 0 64 64" className={cx('shrink-0', className)} aria-hidden="true" fill="none">
      <defs>
        <linearGradient id={`rume-arch-${id}`} x1="32" y1="13" x2="32" y2="56" gradientUnits="userSpaceOnUse">
          <stop offset="0" stopColor="#FFF7EF" />
          <stop offset="0.55" stopColor="#F2F5FA" />
          <stop offset="1" stopColor="#BFCBDB" />
        </linearGradient>
        <radialGradient id={`rume-core-${id}`} cx="0.4" cy="0.32" r="0.8">
          <stop offset="0" stopColor="#FFF6EC" />
          <stop offset="0.32" stopColor="#FFD0A3" />
          <stop offset="0.66" stopColor="#FF8A3D" />
          <stop offset="1" stopColor="#F96B12" />
        </radialGradient>
      </defs>
      {/* one open doorway */}
      <path d="M15.5 54 V32 A16.5 16.5 0 0 1 48.5 32 V54" stroke={`url(#rume-arch-${id})`} strokeWidth="4.6" strokeLinecap="round" />
      {/* warm light */}
      <circle cx="32" cy="40" r="6.8" fill={`url(#rume-core-${id})`} />
      <circle cx="32" cy="40" r="6.8" stroke="#FFE8D4" strokeOpacity="0.5" strokeWidth="0.6" />
      <circle cx="29.7" cy="37.7" r="1.7" fill="#FFFFFF" fillOpacity="0.55" />
    </svg>
  )
}

export function Logo({ className, showParent = true }: { className?: string; showParent?: boolean }) {
  return (
    <a href="#top" className={cx('group inline-flex items-center gap-2.5', className)} aria-label="Rume by habiff.si — back to top">
      <RumeMark className="size-8 transition-transform duration-500 group-hover:-translate-y-0.5" />
      <span className="flex items-baseline gap-2 leading-none">
        <span className="font-display text-[17px] font-semibold tracking-[-0.03em] text-bone">{brand.name}</span>
        {showParent && (
          <span className="hidden text-[10px] font-normal tracking-[-0.01em] text-steel/80 sm:inline">by habiff.si</span>
        )}
      </span>
    </a>
  )
}
