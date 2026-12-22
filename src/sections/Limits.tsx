import { ArrowUpRight, Minus } from 'lucide-react'

import { Container } from '../components/Container'
import { Reveal } from '../components/Reveal'
import { SectionHeading } from '../components/SectionHeading'
import { limits } from '../content'

export function Limits() {
  return (
    <section id="limits" className="section section-rule scroll-mt-24">
      <Container>
        <div className="grid gap-10 lg:grid-cols-[1fr_1fr] lg:gap-16">
          <div>
            <SectionHeading lead={limits.titleLead} accent={limits.titleAccent} />
            <Reveal delay={0.06}>
              <ul className="mt-8 space-y-4">
                {limits.items.map((item) => (
                  <li key={item} className="flex gap-3 text-[15px] leading-relaxed text-steel">
                    <Minus className="mt-1 size-4 shrink-0 text-[var(--accent)]" aria-hidden="true" />
                    <span>{item}</span>
                  </li>
                ))}
              </ul>
            </Reveal>
          </div>

          <div className="grid content-start gap-3">
            <Reveal delay={0.08}>
              <div className="glass rounded-3xl p-5 sm:p-6">
                <h3 className="font-display text-[17px] font-medium text-bone">Privacy</h3>
                <p className="mt-2 text-[14px] leading-relaxed text-steel">{limits.privacy}</p>
              </div>
            </Reveal>
            <Reveal delay={0.12}>
              <div className="glass rounded-3xl p-5 sm:p-6">
                <h3 className="font-display text-[17px] font-medium text-bone">{limits.openSource.title}</h3>
                <p className="mt-2 text-[14px] leading-relaxed text-steel">{limits.openSource.body}</p>
                <ul className="mt-4 flex flex-wrap gap-x-5 gap-y-2">
                  {limits.openSource.links.map((link) => (
                    <li key={link.label}>
                      <a href={link.href} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-[13px] text-bone/85 transition-colors hover:text-[var(--accent)]">
                        {link.label}
                        <ArrowUpRight className="size-3.5" aria-hidden="true" />
                      </a>
                    </li>
                  ))}
                </ul>
              </div>
            </Reveal>
          </div>
        </div>
      </Container>
    </section>
  )
}
