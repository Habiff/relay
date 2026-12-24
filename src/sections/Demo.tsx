import { CheckCircle2, MousePointer2, Pause } from 'lucide-react'

import { Container } from '../components/Container'
import { ProductDemo } from '../components/ProductDemo'
import { Reveal } from '../components/Reveal'
import { SectionHeading } from '../components/SectionHeading'
import { demo } from '../content'

const hints = [
  { icon: MousePointer2, label: 'Send a message or mention an agent' },
  { icon: Pause, label: 'Pause delivery; new messages are saved but not delivered' },
  { icon: CheckCircle2, label: 'Open a thread and resolve it' },
]

export function Demo() {
  return (
    <section id="demo" className="section section-rule relative scroll-mt-24 overflow-hidden">
      <div aria-hidden="true" className="pointer-events-none absolute left-1/2 top-[40%] h-[520px] w-[900px] max-w-full -translate-x-1/2 rounded-full bg-[radial-gradient(closest-side,rgb(255_138_61/0.1),transparent)] blur-3xl" />
      <Container className="relative">
        <SectionHeading inline lead={demo.titleLead} accent={demo.titleAccent} description={<p>{demo.body}</p>} />

        <Reveal delay={0.08} className="mt-10">
          <ProductDemo />
        </Reveal>

        <Reveal delay={0.12}>
          <ul className="mt-6 flex flex-wrap items-center gap-x-6 gap-y-2.5">
            {hints.map(({ icon: Icon, label }) => (
              <li key={label} className="inline-flex items-center gap-2 text-[12.5px] text-steel/80">
                <Icon className="size-3.5 text-[var(--accent)]" aria-hidden="true" />
                {label}
              </li>
            ))}
          </ul>
        </Reveal>
      </Container>
    </section>
  )
}
