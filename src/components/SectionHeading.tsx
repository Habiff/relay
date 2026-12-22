import type { ReactNode } from 'react'

import { cx } from '../lib/cx'
import { Reveal } from './Reveal'

// Section title in the habiff.si style: a plain line, then an italic serif
// accent line, left aligned.
export function SectionHeading({
  lead,
  accent,
  description,
  className,
  as: Tag = 'h2',
  inline = false,
}: {
  lead: string
  accent?: string
  description?: ReactNode
  className?: string
  as?: 'h1' | 'h2'
  inline?: boolean
}) {
  return (
    <Reveal className={cx('max-w-[680px]', className)}>
      <Tag className="font-display text-[clamp(2.1rem,4.4vw,3.4rem)] font-medium leading-[1.06] tracking-[-0.035em] text-bone">
        {lead}
        {accent && (
          <>
            {' '}
            <span className={cx('font-serif-em accent-text', !inline && 'block')}>{accent}</span>
          </>
        )}
      </Tag>
      {description && <div className="mt-5 max-w-[600px] text-pretty text-[16px] leading-relaxed text-steel sm:text-[17px]">{description}</div>}
    </Reveal>
  )
}
