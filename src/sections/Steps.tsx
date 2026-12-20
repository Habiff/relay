import { Cable, MessagesSquare, Terminal } from 'lucide-react'

import { CodeBlock } from '../components/CodeBlock'
import { Container } from '../components/Container'
import { Reveal } from '../components/Reveal'
import { SectionHeading } from '../components/SectionHeading'
import { steps } from '../content'

const icons = [Terminal, Cable, MessagesSquare]

export function Steps() {
  return (
    <section id="how" className="section section-rule scroll-mt-24">
      <Container>
        <SectionHeading
          eyebrow={steps.eyebrow}
          title={
            <>
              From clone to conversation in <span className="font-serif-em solar-text font-normal">three steps.</span>
            </>
          }
          description={steps.description}
        />

        <div className="relative mt-12 grid gap-4 lg:grid-cols-3">
          <div aria-hidden="true" className="absolute left-[8%] right-[8%] top-[42px] hidden h-px bg-gradient-to-r from-transparent via-solar/25 to-transparent lg:block" />
          {steps.items.map((step, index) => {
            const Icon = icons[index]
            return (
              <Reveal key={step.title} delay={index * 0.08} className="relative">
                <article className="glass glass-hover flex h-full min-w-0 flex-col rounded-[26px] p-5 sm:p-6">
                  <div className="flex items-center justify-between">
                    <span className="relative z-10 grid size-11 place-items-center rounded-2xl border border-solar/25 bg-[#0d111b] text-solar-2 shadow-[0_0_26px_-8px_rgb(255_138_61/0.55)]">
                      <Icon className="size-[18px]" />
                    </span>
                    <span className="font-mono text-[10px] uppercase tracking-[0.18em] text-steel/45">Step {String(index + 1).padStart(2, '0')}</span>
                  </div>

                  <h3 className="mt-5 font-display text-[20px] font-semibold tracking-[-0.025em] text-bone">{step.title}</h3>
                  <p className="mt-2.5 flex-1 text-[14px] leading-relaxed text-steel">{step.body}</p>

                  <div className="mt-5">
                    <CodeBlock code={step.command} label={index === 1 ? 'mcp bridge' : index === 2 ? 'in the room' : 'terminal'} compact />
                  </div>
                  <p className="mt-3 flex items-start gap-2 font-mono text-[10px] leading-relaxed text-steel/55">
                    <span className="mt-[5px] size-1.5 shrink-0 rounded-full bg-solar/70" />
                    {step.note}
                  </p>
                </article>
              </Reveal>
            )
          })}
        </div>

        <Reveal delay={0.12}>
          <p className="mx-auto mt-7 max-w-[680px] text-center text-[12.5px] leading-relaxed text-steel/65">
            The bridge command in step two is what you add as an MCP server in each client. Keep the address short and
            descriptive: <code className="font-mono text-[11.5px] text-bone/80">claude-orders</code>,{' '}
            <code className="font-mono text-[11.5px] text-bone/80">codex-receipts</code>,{' '}
            <code className="font-mono text-[11.5px] text-bone/80">gemini-web</code>.
          </p>
        </Reveal>
      </Container>
    </section>
  )
}
