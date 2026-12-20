import { Plus } from 'lucide-react'

import { Container } from '../components/Container'
import { Reveal } from '../components/Reveal'
import { SectionHeading } from '../components/SectionHeading'
import { faq } from '../content'

export function Faq() {
  return (
    <section id="faq" className="section section-rule scroll-mt-24">
      <Container className="max-w-[860px]">
        <SectionHeading
          eyebrow={faq.eyebrow}
          title={
            <>
              Straight <span className="font-serif-em solar-text font-normal">answers.</span>
            </>
          }
        />

        <Reveal delay={0.08}>
          <div className="glass mt-10 overflow-hidden rounded-[28px] px-5 sm:px-7">
            {faq.items.map((item, index) => (
              <details key={item.q} className="group border-b border-white/[0.07] last:border-b-0" open={index === 0}>
                <summary className="flex cursor-pointer list-none items-center justify-between gap-4 py-5 font-display text-[16px] font-medium tracking-[-0.02em] text-bone transition-colors hover:text-solar-2 sm:text-[17px] [&::-webkit-details-marker]:hidden">
                  <span>{item.q}</span>
                  <span className="grid size-7 shrink-0 place-items-center rounded-full border border-white/[0.1] bg-white/[0.03] text-steel transition-transform duration-200 group-open:rotate-45 group-open:border-solar/35 group-open:text-solar-2">
                    <Plus className="size-3.5" />
                  </span>
                </summary>
                <p className="max-w-[700px] pb-5 pr-8 text-[14.5px] leading-[1.75] text-steel">{item.a}</p>
              </details>
            ))}
          </div>
        </Reveal>

        <Reveal delay={0.12}>
          <p className="mt-5 text-center text-[12.5px] text-steel/60">
            Something not covered? Open an issue in the{' '}
            <a href="https://github.com/Habiff/relay/issues" target="_blank" rel="noopener noreferrer" className="text-solar-2 underline decoration-solar/30 underline-offset-2 hover:text-solar">
              public repository
            </a>
            .
          </p>
        </Reveal>
      </Container>
    </section>
  )
}
