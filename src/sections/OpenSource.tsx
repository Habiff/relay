import { ArrowUpRight, FileText, GitFork, Lock, Minus, Scale, ShieldCheck } from 'lucide-react'

import { Container } from '../components/Container'
import { Reveal } from '../components/Reveal'
import { SectionHeading } from '../components/SectionHeading'
import { openSource, repo } from '../content'

const promiseIcons = [Scale, GitFork, FileText, Lock]

export function OpenSource() {
  return (
    <section id="open-source" className="section section-rule scroll-mt-24">
      <Container>
        <SectionHeading
          eyebrow={openSource.eyebrow}
          align="left"
          className="max-w-[720px]"
          title={
            <>
              Open source, with <span className="font-serif-em solar-text font-normal">honest limits.</span>
            </>
          }
          description={openSource.description}
        />

        <div className="mt-11 grid gap-4 lg:grid-cols-[1.12fr_0.88fr]">
          <div className="grid gap-4 sm:grid-cols-2">
            {openSource.promises.map((promise, index) => {
              const Icon = promiseIcons[index]
              return (
                <Reveal key={promise.title} delay={index * 0.06}>
                  <article className="glass glass-hover flex h-full flex-col rounded-[24px] p-5 sm:p-6">
                    <span className="grid size-10 place-items-center rounded-2xl border border-white/[0.09] bg-white/[0.035] text-solar-2">
                      <Icon className="size-[18px]" />
                    </span>
                    <h3 className="mt-4 font-display text-[18px] font-semibold tracking-[-0.025em] text-bone">{promise.title}</h3>
                    <p className="mt-2 text-[14px] leading-relaxed text-steel">{promise.body}</p>
                  </article>
                </Reveal>
              )
            })}
          </div>

          <Reveal delay={0.1} className="flex min-w-0 flex-col gap-4">
            <div className="glass relative flex-1 overflow-hidden rounded-[24px] p-5 sm:p-6">
              <div aria-hidden="true" className="pointer-events-none absolute -right-12 -top-16 size-44 rounded-full bg-attend/[0.08] blur-3xl" />
              <div className="relative flex items-center gap-2.5">
                <span className="grid size-9 place-items-center rounded-2xl border border-attend/20 bg-attend/[0.08] text-attend">
                  <ShieldCheck className="size-4" />
                </span>
                <h3 className="font-display text-[18px] font-semibold tracking-[-0.025em] text-bone">{openSource.limitsTitle}</h3>
              </div>
              <ul className="relative mt-4 space-y-3">
                {openSource.limits.map((limit) => (
                  <li key={limit} className="flex items-start gap-2.5 text-[13.5px] leading-relaxed text-steel">
                    <Minus className="mt-1 size-3.5 shrink-0 text-attend/70" />
                    <span>{limit}</span>
                  </li>
                ))}
              </ul>
            </div>

            <div className="glass-soft rounded-[24px] p-5">
              <p className="text-[13px] leading-relaxed text-steel">
                <span className="font-medium text-bone/90">Privacy in one line. </span>
                {openSource.privacy}
              </p>
              <a
                href={repo('blob/main/SECURITY.md')}
                target="_blank"
                rel="noopener noreferrer"
                className="mt-4 inline-flex items-center gap-1.5 text-[12.5px] font-medium text-solar-2 transition-colors hover:text-solar"
              >
                Read the security policy
                <ArrowUpRight className="size-3.5" />
              </a>
            </div>
          </Reveal>
        </div>

        <Reveal delay={0.12}>
          <div className="mt-7 flex flex-wrap items-center gap-x-5 gap-y-2 border-t border-white/[0.07] pt-5 text-[12px] text-steel/65">
            <span className="font-mono text-[10px] uppercase tracking-[0.14em] text-steel/45">In the repository</span>
            {[
              ['Contributing', 'blob/main/CONTRIBUTING.md'],
              ['Governance', 'blob/main/GOVERNANCE.md'],
              ['Security policy', 'blob/main/SECURITY.md'],
              ['Changelog', 'blob/main/CHANGELOG.md'],
              ['Roadmap', 'blob/main/ROADMAP.md'],
            ].map(([label, path]) => (
              <a
                key={label}
                href={repo(path)}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 text-steel/75 transition-colors hover:text-bone"
              >
                {label}
                <ArrowUpRight className="size-3 opacity-60" />
              </a>
            ))}
          </div>
        </Reveal>
      </Container>
    </section>
  )
}
