import { motion, useReducedMotion } from 'motion/react'
import type { ReactNode } from 'react'

// Fade-and-rise on scroll. Wrap any block; stagger siblings with `delay`.
// Users who prefer reduced motion get the content in place.
export function Reveal({
  children,
  delay = 0,
  className,
  y = 18,
  once = true,
}: {
  children: ReactNode
  delay?: number
  className?: string
  y?: number
  once?: boolean
}) {
  const reduce = useReducedMotion()
  if (reduce) return <div className={className}>{children}</div>
  return (
    <motion.div
      className={className}
      initial={{ opacity: 0, y }}
      whileInView={{ opacity: 1, y: 0 }}
      viewport={{ once, margin: '0px 0px -8% 0px' }}
      transition={{ duration: 0.65, delay, ease: [0.22, 1, 0.36, 1] }}
    >
      {children}
    </motion.div>
  )
}
