import { RumeMark } from '../components/Logo'
import { cx } from '../lib/cx'
import { HABIFF_ICONS } from './icons'

// One product mark, sized by the caller. Rume uses its own mark; the rest are
// the marks the other habiff.si pages draw.
export function HabiffIcon({ name, size = 18, className }: { name: string; size?: number; className?: string }) {
  if (name === 'rume') return <RumeMark className={className} style={{ width: size, height: size }} />
  const svg = HABIFF_ICONS[name]
  if (!svg) return null
  return (
    <span
      aria-hidden="true"
      className={cx('inline-flex shrink-0 [&>svg]:h-full [&>svg]:w-full', className)}
      style={{ width: size, height: size }}
      dangerouslySetInnerHTML={{ __html: svg }}
    />
  )
}

// The live pages draw ONE as its mark followed by "NE". Screen readers and
// copied text get the full name.
export function ProductName({ name }: { name: string }) {
  if (name !== 'ONE') return <>{name}</>
  return (
    <>
      <span className="sr-only">ONE</span>
      <span aria-hidden="true">NE</span>
    </>
  )
}
