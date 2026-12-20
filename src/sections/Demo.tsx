import { CheckCircle2, MousePointer2, Pause } from 'lucide-react'

import { Container } from '../components/Container'
import { ProductDemo } from '../components/ProductDemo'
import { Reveal } from '../components/Reveal'
import { SectionHeading } from '../components/SectionHeading'

const hints = [
  { icon: MousePointer2, label: 'Send a message or mention an agent' },
  { icon: Pause, label: 'Pause delivery and watch receipts change' },
  { icon: CheckCircle2, label: 'Open a thread and resolve it' },
]

export function Demo() {
  return (
    <section id="demo" className="section relative scroll-mt-24 overflow-hidden">
      <div aria-hidden="true" className="pointer-events-none absolute left-1/2 top-[38%] h-[520px] w-[900px] max-w-full -translate-x-1/2 rounded-full bg-[radial-gradient(closest-side,rgb(255_138_61/0.12),transparent)] blur-3xl" />
      <Container className="relative">
        <SectionHeading
          eyebrow="Try the room"
          title={
            <>
              Look inside <span className="font-serif-em solar-text font-normal">the room.</span>
            </>
          }
          description="This is a working simulation of the Relay owner view. Send a message, pause delivery, open a thread, and resolve it. Sample data only — nothing leaves this page."
        />

        <Reveal delay={0.08} className="mx-auto mt-11 max-w-[1100px]">
          <ProductDemo />
        </Reveal>

        <Reveal delay={0.14}>
          <div className="mx-auto mt-7 flex max-w-[980px] flex-wrap items-center justify-center gap-x-6 gap-y-2.5">
            {hints.map(({ icon: Icon, label }) => (
              <span key={label} className="inline-flex items-center gap-2 text-[12px] text-steel/70">
                <Icon className="size-3.5 text-solar-2/80" />
                {label}
              </span>
            ))}
          </div>
          <p className="mt-3 text-center font-mono text-[9.5px] uppercase tracking-[0.14em] text-steel/40">
            Simulated product demo · sample data · no backend
          </p>
        </Reveal>
      </Container>
    </section>
  )
}
