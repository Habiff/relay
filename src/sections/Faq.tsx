import { Plus } from 'lucide-react'

import { Container } from '../components/Container'
import { Reveal } from '../components/Reveal'
import { SectionHeading } from '../components/SectionHeading'
import { faq } from '../content'

export function Faq() {
  return (
    <section id="faq" className="section section-rule scroll-mt-24">
      <Container>
        <div className="grid gap-10 lg:grid-cols-[0.8fr_1.2fr] lg:gap-16">
          <div>
            <SectionHeading inline lead={faq.titleLead} accent={faq.titleAccent} />
            <Reveal delay={0.06}>
              <p className="mt-6 text-[14px] text-steel">
                {faq.more.lead}{' '}
                <a href={faq.more.href} target="_blank" rel="noopener noreferrer" className="text-bone underline decoration-white/25 underline-offset-2 hover:text-[var(--accent)]">
                  {faq.more.label}
                </a>
                .
              </p>
            </Reveal>
          </div>

          <Reveal delay={0.08} className="min-w-0">
            <div className="glass overflow-hidden rounded-3xl px-5 sm:px-6">
              {faq.items.map((item, index) => (
                <details key={item.q} className="group border-b border-white/[0.07] last:border-b-0" open={index === 0}>
                  <summary className="flex cursor-pointer list-none items-center justify-between gap-4 py-5 font-display text-[16px] font-medium tracking-[-0.015em] text-bone [&::-webkit-details-marker]:hidden">
                    <span>{item.q}</span>
                    <span className="grid size-7 shrink-0 place-items-center rounded-full border border-white/10 bg-white/[0.03] text-steel transition-transform duration-200 group-open:rotate-45 group-open:text-[var(--accent)]">
                      <Plus className="size-3.5" aria-hidden="true" />
                    </span>
                  </summary>
                  <p className="pb-5 pr-8 text-[14.5px] leading-[1.7] text-steel">{item.a}</p>
                </details>
              ))}
            </div>
          </Reveal>
        </div>
      </Container>
    </section>
  )
}
