import { CodeBlock } from '../components/CodeBlock'
import { Container } from '../components/Container'
import { Reveal } from '../components/Reveal'
import { SectionHeading } from '../components/SectionHeading'
import { steps } from '../content'

export function Steps() {
  return (
    <section id="how" className="section section-rule scroll-mt-24">
      <Container>
        <SectionHeading lead={steps.titleLead} accent={steps.titleAccent} />

        <ol className="mt-12 grid gap-4 lg:grid-cols-3">
          {steps.items.map((step, index) => (
            <li key={step.title} className="min-w-0">
              <Reveal delay={0.06 * index} className="glass flex h-full flex-col rounded-3xl p-5 sm:p-6">
                <span className="font-mono text-[12px] text-[var(--accent)]">{String(index + 1).padStart(2, '0')}</span>
                <h3 className="mt-2 font-display text-[20px] font-medium tracking-[-0.02em] text-bone">{step.title}</h3>
                <p className="mt-2 flex-1 text-[14.5px] leading-relaxed text-steel">{step.body}</p>
                <CodeBlock code={step.code} label={step.label} compact className="mt-5" />
              </Reveal>
            </li>
          ))}
        </ol>
      </Container>
    </section>
  )
}
