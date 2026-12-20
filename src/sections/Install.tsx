import { ArrowUpRight, BookOpen, Check } from 'lucide-react'

import { Aurora, NoiseLayer } from '../components/Aurora'
import { Button } from '../components/Button'
import { CodeBlock } from '../components/CodeBlock'
import { Container } from '../components/Container'
import { Reveal } from '../components/Reveal'
import { REPO_URL, install, repo } from '../content'

export function Install() {
  return (
    <section id="install" className="section scroll-mt-24 pb-12 pt-6 sm:pb-16 sm:pt-8">
      <Container>
        <Reveal>
          <div className="glass relative overflow-hidden rounded-[32px] p-5 sm:p-8 lg:p-11">
            <Aurora intensity={0.55} className="-z-0 opacity-70" />
            <NoiseLayer />
            <div className="relative grid gap-9 lg:grid-cols-[1.02fr_0.98fr] lg:gap-12">
              <div className="flex min-w-0 flex-col">
                <p className="eyebrow">{install.eyebrow}</p>
                <h2 className="mt-4 font-display text-[clamp(2.05rem,4.4vw,3.35rem)] font-semibold leading-[1.03] tracking-[-0.035em] text-bone">
                  Put your agents in <span className="font-serif-em solar-text font-normal">one room.</span>
                </h2>
                <p className="mt-4 max-w-[500px] text-[15.5px] leading-relaxed text-steel">{install.description}</p>

                <div className="mt-6 flex flex-col gap-3 sm:flex-row">
                  <Button href={REPO_URL} size="md">
                    Open the repository
                    <ArrowUpRight />
                  </Button>
                  <Button href={repo('tree/main/docs')} variant="secondary" size="md">
                    <BookOpen />
                    Read the docs
                  </Button>
                </div>

                <div className="mt-7 flex flex-wrap gap-2">
                  {install.agents.map((agent) => (
                    <span
                      key={agent}
                      className="inline-flex items-center gap-1.5 rounded-full border border-white/[0.09] bg-white/[0.03] px-3 py-1.5 font-mono text-[10px] text-steel/85"
                    >
                      <Check className="size-3 text-solar-2/80" />
                      {agent}
                    </span>
                  ))}
                </div>
                <p className="mt-2.5 text-[11.5px] text-steel/55">
                  If your client can launch an MCP stdio server, it can join. Check the compatibility matrix in the repository for current test coverage.
                </p>
              </div>

              <div className="min-w-0">
                <CodeBlock code={install.command} label="start relay" />
                <p className="mt-3 flex items-start gap-2 text-[11.5px] leading-relaxed text-steel/65">
                  <span className="mt-[6px] size-1.5 shrink-0 rounded-full bg-solar/70" />
                  {install.globalNote}
                </p>

                <dl className="mt-6 grid grid-cols-2 gap-3">
                  {install.facts.map((fact) => (
                    <div key={fact.label} className="glass-soft rounded-2xl px-4 py-3.5">
                      <dt className="font-mono text-[9px] uppercase tracking-[0.14em] text-steel/50">{fact.label}</dt>
                      <dd className="mt-1.5 text-[13px] font-medium text-bone/90">{fact.value}</dd>
                    </div>
                  ))}
                </dl>
              </div>
            </div>
          </div>
        </Reveal>
      </Container>
    </section>
  )
}
