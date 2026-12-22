import { motion, useReducedMotion } from 'motion/react'

import { Container } from '../components/Container'
import { RumeMark } from '../components/Logo'
import { RoomInstrument } from '../components/RoomInstrument'
import { hero, pageLinks } from '../content'

const ease = [0.22, 1, 0.36, 1] as const

export function Hero() {
  const reduce = useReducedMotion()
  const enter = (delay: number) =>
    reduce
      ? {}
      : {
          initial: { opacity: 0, y: 16 },
          animate: { opacity: 1, y: 0 },
          transition: { duration: 0.7, delay, ease },
        }

  return (
    <section id="top" className="relative overflow-hidden pb-16 pt-28 sm:pt-32 lg:min-h-[100svh] lg:pb-24 lg:pt-36">
      <div aria-hidden="true" className="pointer-events-none absolute inset-0">
        <div className="absolute inset-0 bg-[radial-gradient(ellipse_70%_60%_at_74%_40%,rgb(255_138_61/0.16),transparent_70%)]" />
        <div className="absolute inset-y-0 left-0 hidden w-1/2 lg:block scrim-left" />
      </div>

      <Container className="relative">
        <motion.nav {...enter(0)} aria-label="On this page" className="mb-8 flex flex-wrap gap-1.5">
          {pageLinks.map((link, index) => (
            <a
              key={link.href}
              href={link.href}
              className={
                index === 0
                  ? 'rounded-full border border-[rgb(var(--accent-rgb)/0.45)] bg-[rgb(var(--accent-rgb)/0.14)] px-3 py-1 text-[12px] text-bone'
                  : 'rounded-full border border-white/10 bg-white/[0.03] px-3 py-1 text-[12px] text-steel transition-colors hover:border-white/20 hover:text-bone'
              }
            >
              {link.label}
            </a>
          ))}
        </motion.nav>

        <div className="grid items-center gap-10 lg:grid-cols-[1.1fr_0.9fr] lg:gap-8">
          <div className="min-w-0 max-w-[620px]">
            <motion.div {...enter(0.05)} className="mb-4 flex items-center gap-2">
              <RumeMark style={{ width: 28, height: 28 }} />
              <span className="font-display text-[15px] font-medium text-bone">Rume</span>
            </motion.div>

            <motion.h1
              {...enter(0.1)}
              className="font-display text-[clamp(2.5rem,5.2vw,3.9rem)] font-medium leading-[1.02] tracking-[-0.045em] text-bone"
            >
              {hero.titleLead}{' '}
              <span className="font-serif-em accent-text block">{hero.titleAccent}</span>
            </motion.h1>

            <motion.p {...enter(0.18)} className="mt-6 text-pretty text-[16.5px] leading-[1.7] text-steel sm:text-[17.5px]">
              {hero.description}
            </motion.p>

            <motion.div {...enter(0.26)} className="mt-8 flex flex-col gap-3 sm:flex-row sm:items-center">
              <a href={hero.primary.href} className="accent-btn inline-flex h-11 items-center justify-center rounded-full px-5 text-[14px]">
                {hero.primary.label}
              </a>
              <a
                href={hero.secondary.href}
                className="inline-flex h-11 items-center justify-center rounded-full border border-white/15 bg-white/[0.04] px-5 text-[14px] font-medium text-bone transition-colors hover:bg-white/[0.08]"
              >
                {hero.secondary.label}
              </a>
            </motion.div>

            <motion.p {...enter(0.32)} className="mt-5 text-[12.5px] text-steel/80">
              {hero.meta.join(' · ')}
            </motion.p>
          </div>

          <motion.div
            initial={reduce ? false : { opacity: 0, scale: 0.95 }}
            animate={{ opacity: 1, scale: 1 }}
            transition={{ duration: 1, delay: 0.15, ease }}
            className="relative mx-auto w-full min-w-0 max-w-[560px]"
          >
            <RoomInstrument />
          </motion.div>
        </div>
      </Container>
    </section>
  )
}
