import { AtSign, HardDrive, ListChecks, SlidersHorizontal } from 'lucide-react'

import { Container } from '../components/Container'
import { Reveal } from '../components/Reveal'
import { SectionHeading } from '../components/SectionHeading'
import { overview } from '../content'

const icons = { ask: AtSign, threads: ListChecks, control: SlidersHorizontal, local: HardDrive } as const

export function Overview() {
  return (
    <section id="overview" className="section scroll-mt-24">
      <Container>
        <div className="grid gap-10 lg:grid-cols-[1fr_1fr] lg:gap-16">
          <div>
            <SectionHeading
              lead={overview.titleLead}
              accent={overview.titleAccent}
              description={
                <>
                  <p>{overview.body}</p>
                  <p className="mt-4 text-[15px] text-bone/85">{overview.audience}</p>
                </>
              }
            />
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            {overview.features.map((feature, index) => {
              const Icon = icons[feature.key as keyof typeof icons]
              return (
                <Reveal key={feature.key} delay={0.05 * index}>
                  <div className="glass h-full rounded-3xl p-5">
                    <span className="grid size-9 place-items-center rounded-xl border border-white/10 bg-white/[0.04] text-[var(--accent)]">
                      <Icon className="size-4" aria-hidden="true" />
                    </span>
                    <h3 className="mt-4 font-display text-[17px] font-medium tracking-[-0.02em] text-bone">{feature.title}</h3>
                    <p className="mt-2 text-[14px] leading-relaxed text-steel">{feature.body}</p>
                  </div>
                </Reveal>
              )
            })}
          </div>
        </div>

        <Reveal className="mt-12 border-t border-white/[0.08] pt-6">
          <p className="text-[13px] text-steel">{overview.agentsLabel}</p>
          <ul className="mt-3 flex flex-wrap gap-2">
            {overview.agents.map((agent) => (
              <li key={agent} className="rounded-full border border-white/10 bg-white/[0.03] px-3 py-1 font-mono text-[12px] text-bone/85">
                {agent}
              </li>
            ))}
          </ul>
        </Reveal>
      </Container>
    </section>
  )
}
