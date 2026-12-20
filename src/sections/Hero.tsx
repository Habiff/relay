import { motion, useReducedMotion } from 'motion/react'
import { ArrowRight, Check, Play } from 'lucide-react'

import { Aurora, NoiseLayer } from '../components/Aurora'
import { Button } from '../components/Button'
import { Container } from '../components/Container'
import { OrbitInstrument } from '../components/OrbitInstrument'
import { hero } from '../content'

const ease = [0.22, 1, 0.36, 1] as const

export function Hero() {
  const reduce = useReducedMotion()
  const enter = (delay: number) =>
    reduce
      ? {}
      : {
          initial: { opacity: 0, y: 18 },
          animate: { opacity: 1, y: 0 },
          transition: { duration: 0.8, delay, ease },
        }

  return (
    <section id="top" className="relative overflow-hidden pb-14 pt-32 sm:pb-20 sm:pt-40 lg:pb-24 lg:pt-44">
      <div aria-hidden="true" className="pointer-events-none absolute inset-0">
        <div className="absolute inset-0 bg-[radial-gradient(ellipse_75%_65%_at_74%_36%,rgb(255_138_61/0.15),transparent_68%)]" />
        <div className="absolute inset-x-0 top-0 h-[680px] bg-[linear-gradient(to_right,rgb(242_245_250/0.035)_1px,transparent_1px),linear-gradient(to_bottom,rgb(242_245_250/0.035)_1px,transparent_1px)] bg-[size:64px_64px] [mask-image:radial-gradient(ellipse_70%_60%_at_50%_0%,#000_20%,transparent_100%)]" />
        <Aurora intensity={0.9} />
        <NoiseLayer />
      </div>

      <Container className="relative">
        <div className="grid items-center gap-10 lg:grid-cols-[1.02fr_0.98fr] lg:gap-6 xl:gap-10">
          <div className="min-w-0">
            <motion.div {...enter(0.05)} className="inline-flex items-center gap-2.5 rounded-full border border-white/[0.11] bg-white/[0.035] py-1.5 pl-2 pr-3.5 backdrop-blur">
              <span className="relative grid size-5 place-items-center">
                <span className="absolute size-4 rounded-full bg-solar/20 animate-ping" />
                <span className="relative size-2 rounded-full bg-solar shadow-[0_0_12px_rgb(255_138_61/0.9)]" />
              </span>
              <span className="font-mono text-[10px] uppercase tracking-[0.16em] text-solar-2/95">{hero.kicker}</span>
            </motion.div>

            <motion.h1
              {...enter(0.12)}
              className="mt-7 font-display text-[clamp(3.35rem,8.3vw,6.1rem)] font-semibold leading-[0.93] tracking-[-0.055em] text-bone"
            >
              <span className="block">{hero.lineOne}</span>
              <span className="solar-text mt-1 block pb-2 font-serif-em text-[1.06em] leading-[0.91] tracking-[-0.025em]">
                {hero.lineTwo}
              </span>
            </motion.h1>

            <motion.p {...enter(0.2)} className="mt-6 max-w-[570px] text-pretty text-[16.5px] leading-[1.72] text-steel sm:text-[18px]">
              {hero.description}
            </motion.p>

            <motion.div {...enter(0.28)} className="mt-8 flex flex-col gap-3 sm:flex-row sm:items-center">
              <Button href={hero.primary.href} size="lg" className="w-full sm:w-auto">
                {hero.primary.label}
                <ArrowRight />
              </Button>
              <Button href={hero.secondary.href} variant="secondary" size="lg" className="w-full sm:w-auto">
                <Play className="fill-current" />
                {hero.secondary.label}
              </Button>
            </motion.div>

            <motion.div {...enter(0.34)} className="mt-6 flex flex-wrap items-center gap-x-5 gap-y-2">
              {hero.proof.map((item) => (
                <span key={item} className="inline-flex items-center gap-1.5 text-[12.5px] text-steel/85">
                  <Check className="size-3.5 text-solar" />
                  {item}
                </span>
              ))}
            </motion.div>

            <motion.div {...enter(0.4)} className="mt-8 max-w-[500px] border-t border-white/[0.08] pt-5">
              <div className="grid grid-cols-3 gap-3 sm:gap-5">
                {hero.facts.map((fact) => (
                  <div key={fact.label}>
                    <p className="font-mono text-[9px] uppercase tracking-[0.14em] text-steel/50">{fact.label}</p>
                    <p className="mt-1.5 font-mono text-[11.5px] text-bone/90">{fact.value}</p>
                  </div>
                ))}
              </div>
              <p className="mt-5 text-[11.5px] text-faint">{hero.footnote}</p>
            </motion.div>
          </div>

          <motion.div
            initial={reduce ? false : { opacity: 0, scale: 0.94 }}
            animate={{ opacity: 1, scale: 1 }}
            transition={{ duration: 1.05, delay: 0.2, ease }}
            className="relative mx-auto w-full min-w-0 max-w-[620px] px-1 sm:px-4 lg:px-0"
          >
            <OrbitInstrument />
          </motion.div>
        </div>
      </Container>
    </section>
  )
}
