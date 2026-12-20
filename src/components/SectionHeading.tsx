import type { ReactNode } from 'react'

import { cx } from '../lib/cx'
import { Reveal } from './Reveal'

export function SectionHeading({
  eyebrow,
  title,
  description,
  align = 'center',
  className,
}: {
  eyebrow?: string
  title: ReactNode
  description?: ReactNode
  align?: 'center' | 'left'
  className?: string
}) {
  return (
    <Reveal className={cx('max-w-[720px]', align === 'center' && 'mx-auto text-center', className)}>
      {eyebrow && <p className={cx('eyebrow', align === 'center' && 'justify-center')}>{eyebrow}</p>}
      <h2 className="mt-4 text-balance font-display text-[clamp(2rem,4.4vw,3.35rem)] font-semibold leading-[1.04] tracking-[-0.035em] text-bone">
        {title}
      </h2>
      {description && (
        <p
          className={cx(
            'mt-5 text-pretty text-[16px] leading-relaxed text-steel sm:text-[17px]',
            align === 'center' ? 'mx-auto max-w-[620px]' : 'max-w-[600px]',
          )}
        >
          {description}
        </p>
      )}
    </Reveal>
  )
}
