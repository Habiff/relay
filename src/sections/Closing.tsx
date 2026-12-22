import { ArrowUpRight } from 'lucide-react'

import { Aurora, NoiseLayer } from '../components/Aurora'
import { Button } from '../components/Button'
import { Container } from '../components/Container'
import { RumeMark } from '../components/Logo'
import { Reveal } from '../components/Reveal'
import { closing } from '../content'

export function Closing() {
  return (
    <section className="pb-16 pt-4 sm:pb-20">
      <Container>
        <Reveal>
          <div className="glass relative overflow-hidden rounded-[34px] px-5 py-14 text-center sm:px-10 sm:py-20">
            <Aurora intensity={0.85} />
            <NoiseLayer />
            <div aria-hidden="true" className="pointer-events-none absolute inset-0 bg-[linear-gradient(to_right,rgb(242_245_250/0.035)_1px,transparent_1px),linear-gradient(to_bottom,rgb(242_245_250/0.035)_1px,transparent_1px)] bg-[size:56px_56px] [mask-image:radial-gradient(ellipse_60%_70%_at_50%_50%,#000,transparent)]" />
            <div className="relative mx-auto flex max-w-[660px] flex-col items-center">
              <RumeMark className="size-12" />
              <p className="eyebrow mt-5 justify-center">{closing.eyebrow}</p>
              <h2 className="mt-4 font-display text-[clamp(2.2rem,5.5vw,4rem)] font-semibold leading-[1.02] tracking-[-0.04em] text-bone">
                Put your agents in <span className="font-serif-em solar-text font-normal">one room.</span>
              </h2>
              <p className="mt-5 max-w-[520px] text-pretty text-[15.5px] leading-relaxed text-steel sm:text-[16.5px]">{closing.body}</p>
              <div className="mt-8 flex w-full flex-col justify-center gap-3 sm:w-auto sm:flex-row">
                <Button href={closing.primary.href} size="lg" className="w-full sm:w-auto">
                  {closing.primary.label}
                </Button>
                <Button href={closing.secondary.href} variant="secondary" size="lg" className="w-full sm:w-auto">
                  {closing.secondary.label}
                  <ArrowUpRight />
                </Button>
              </div>
              <p className="mt-5 font-mono text-[10px] uppercase tracking-[0.14em] text-steel/50">
                Free noncommercial · Bundled Node 22 · No account
              </p>
            </div>
          </div>
        </Reveal>
      </Container>
    </section>
  )
}
