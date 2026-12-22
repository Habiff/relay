import { ArrowUpRight, Braces, Cable, CircleDot, FolderLock, GitFork, PauseCircle, Scale, ShieldCheck, Timer } from 'lucide-react'
import type { ReactElement } from 'react'

import { Container } from '../components/Container'
import { RumeMark } from '../components/Logo'
import { Reveal } from '../components/Reveal'
import { SectionHeading } from '../components/SectionHeading'
import { features, repo } from '../content'
import { cx } from '../lib/cx'

const visuals: Partial<Record<string, () => ReactElement>> = {
  process: ProcessVisual,
  agents: AgentsVisual,
  threads: ThreadsVisual,
  owner: OwnerVisual,
  local: LocalVisual,
}

const icons: Record<string, typeof Braces> = {
  process: Braces,
  agents: Cable,
  threads: CircleDot,
  owner: PauseCircle,
  local: FolderLock,
  mit: Scale,
  license: Scale,
}

export function Features() {
  return (
    <section id="product" className="section scroll-mt-24">
      <Container>
        <SectionHeading
          eyebrow={features.eyebrow}
          title={
            <>
              Built for the work <span className="font-serif-em solar-text font-normal">between the prompts.</span>
            </>
          }
          description={features.description}
        />

        <div className="mt-12 grid grid-cols-1 gap-4 md:grid-cols-3">
          {features.items.map((item, index) => {
            const Visual = visuals[item.key]
            const Icon = icons[item.key]
            const wide = 'wide' in item && item.wide
            return (
              <Reveal key={item.key} delay={(index % 3) * 0.07} className={cx(item.span === 2 && 'md:col-span-2', item.span === 3 && 'md:col-span-3')}>
                {wide ? (
                  <article className="glass glass-hover relative flex h-full flex-col gap-5 overflow-hidden rounded-[26px] p-6 sm:flex-row sm:items-center sm:justify-between sm:p-8">
                    <div className="pointer-events-none absolute -right-16 -top-24 size-72 rounded-full bg-solar/[0.1] blur-3xl" aria-hidden="true" />
                    <div className="relative flex max-w-[600px] items-start gap-4">
                      <span className="grid size-11 shrink-0 place-items-center rounded-2xl border border-solar/25 bg-solar/[0.1] text-solar-2">
                        <Icon className="size-5" />
                      </span>
                      <div>
                        <h3 className="font-display text-[20px] font-semibold tracking-[-0.025em] text-bone">{item.title}</h3>
                        <p className="mt-2 text-[14.5px] leading-relaxed text-steel">{item.description}</p>
                        <p className="mt-3 font-mono text-[10.5px] uppercase tracking-[0.12em] text-solar-2/85">
                          PolyForm Noncommercial 1.0.0 · Copyright (c) 2026 Habiff
                        </p>
                      </div>
                    </div>
                    <div className="relative flex shrink-0 flex-wrap items-center gap-3">
                      <span className="glass-soft inline-flex items-center gap-2 rounded-full px-3.5 py-2 font-mono text-[10.5px] text-bone/85">
                        <GitFork className="size-3.5 text-solar-2" />
                        Audit it. Run it.
                      </span>
                      <a
                        href={repo('blob/main/LICENSE')}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex h-10 items-center gap-1.5 rounded-full border border-white/10 px-4 text-[12.5px] font-medium text-bone transition-colors hover:border-solar/35 hover:bg-white/[0.04]"
                      >
                        Read the license
                        <ArrowUpRight className="size-3.5" />
                      </a>
                    </div>
                  </article>
                ) : (
                  <article className="glass glass-hover group relative flex h-full min-h-[330px] flex-col overflow-hidden rounded-[26px]">
                    <div className="relative h-[168px] shrink-0 overflow-hidden border-b border-white/[0.07] bg-[radial-gradient(ellipse_at_75%_0%,rgb(255_138_61/0.13),transparent_62%)]">
                      <div className="absolute inset-0 bg-[linear-gradient(to_right,rgb(242_245_250/0.035)_1px,transparent_1px),linear-gradient(to_bottom,rgb(242_245_250/0.035)_1px,transparent_1px)] bg-[size:30px_30px] [mask-image:linear-gradient(to_bottom,#000_20%,transparent_100%)]" />
                      {Visual && <Visual />}
                    </div>
                    <div className="flex flex-1 flex-col p-5 sm:p-6">
                      <div className="flex items-center gap-2.5">
                        <span className="grid size-8 shrink-0 place-items-center rounded-xl border border-white/[0.09] bg-white/[0.035] text-solar-2">
                          <Icon className="size-3.5" />
                        </span>
                        <h3 className="font-display text-[18px] font-semibold tracking-[-0.025em] text-bone">{item.title}</h3>
                      </div>
                      <p className="mt-3 text-[14px] leading-relaxed text-steel">{item.description}</p>
                    </div>
                  </article>
                )}
              </Reveal>
            )
          })}
        </div>
      </Container>
    </section>
  )
}

function ProcessVisual() {
  return (
    <div className="absolute inset-0 flex items-center justify-center px-5">
      <div className="flex w-full max-w-[400px] items-center justify-between gap-2">
        {[
          { label: 'browser room', sub: '127.0.0.1:4177', icon: Braces, active: true },
          { label: 'Rume server', sub: 'Node · no deps', icon: RumeMark },
          { label: 'one data file', sub: 'rume-data.json', icon: CircleDot },
        ].map((node, index) => (
          <div key={node.label} className="contents">
            <div
              className={cx(
                'glass-soft flex min-w-0 flex-1 flex-col items-center gap-1.5 rounded-2xl px-2 py-3 text-center',
                node.active && 'border-solar/25 bg-solar/[0.06]',
              )}
            >
              <span className={cx('grid size-8 place-items-center rounded-xl', node.active ? 'text-solar-2' : 'text-steel/80')}>
                <node.icon className="size-5" />
              </span>
              <span className="w-full truncate font-mono text-[10px] text-bone">{node.label}</span>
              <span className="w-full truncate font-mono text-[8.5px] text-steel/55">{node.sub}</span>
            </div>
            {index < 2 && (
              <div className="flex shrink-0 flex-col items-center gap-1" aria-hidden="true">
                <span className="h-px w-4 bg-gradient-to-r from-transparent via-solar/70 to-transparent sm:w-7" />
                <span className="font-mono text-[8px] text-solar-2/60">↔</span>
                <span className="h-px w-4 bg-gradient-to-r from-transparent via-solar/70 to-transparent sm:w-7" />
              </div>
            )}
          </div>
        ))}
      </div>
    </div>
  )
}

function AgentsVisual() {
  const clients = ['Codex CLI', 'Claude Code', 'Gemini CLI', 'Cursor', 'Windsurf', 'VS Code Copilot']
  return (
    <div className="absolute inset-0 flex items-center justify-center p-5">
      <div className="relative w-full max-w-[240px]">
        <div className="absolute left-1/2 top-1/2 size-28 -translate-x-1/2 -translate-y-1/2 rounded-full border border-dashed border-solar/25" aria-hidden="true" />
        <div className="relative mx-auto grid w-fit grid-cols-2 gap-2">
          {clients.map((client, index) => (
            <span
              key={client}
              className={cx(
                'glass-soft whitespace-nowrap rounded-full px-2.5 py-1.5 text-center font-mono text-[9px]',
                index === 0 ? 'border-solar/35 bg-solar/[0.09] text-solar-2' : 'text-bone/85',
              )}
              style={{ transform: `translateY(${index % 2 === 0 ? '-3px' : '3px'})` }}
            >
              {client}
            </span>
          ))}
        </div>
      </div>
    </div>
  )
}

function ThreadsVisual() {
  return (
    <div className="absolute inset-0 flex items-center justify-center p-5">
      <div className="w-full max-w-[210px] space-y-2">
        <div className="glass-soft rounded-xl rounded-tl-md px-3 py-2">
          <p className="font-mono text-[8.5px] text-solar-2">@claude-orders</p>
          <p className="mt-1 text-[10.5px] leading-snug text-bone/85">Does GET /orders return cents?</p>
          <p className="mt-1.5 inline-flex items-center gap-1 font-mono text-[8.5px] text-live">
            <span className="size-1.5 rounded-full bg-live" /> delivered
          </p>
        </div>
        <div className="ml-5 rounded-xl rounded-tr-md border border-white/[0.08] bg-white/[0.025] px-3 py-2">
          <p className="font-mono text-[8.5px] text-memory">@claude-orders</p>
          <p className="mt-1 text-[10.5px] leading-snug text-bone/85">Cents. 2499 means $24.99.</p>
          <p className="mt-1.5 inline-flex items-center gap-1 font-mono text-[8.5px] text-queue">
            <span className="size-1.5 rounded-full bg-queue" /> queued
          </p>
        </div>
      </div>
    </div>
  )
}

function OwnerVisual() {
  return (
    <div className="absolute inset-0 flex items-center justify-center p-5">
      <div className="w-full max-w-[218px] space-y-2">
        <div className="glass-soft flex items-center justify-between rounded-xl px-3 py-2">
          <span className="inline-flex items-center gap-2 font-mono text-[9.5px] text-bone/85">
            <PauseCircle className="size-3.5 text-solar-2" />
            Pause delivery
          </span>
          <span className="relative h-4 w-7 rounded-full border border-solar/40 bg-solar/20">
            <span className="absolute right-0.5 top-1/2 size-2.5 -translate-y-1/2 rounded-full bg-solar-2" />
          </span>
        </div>
        <div className="glass-soft flex items-center justify-between rounded-xl px-3 py-2">
          <span className="inline-flex items-center gap-2 font-mono text-[9.5px] text-bone/85">
            <Timer className="size-3.5 text-queue" />
            Pair limit
          </span>
          <span className="font-mono text-[9px] text-steel">20 / 10 min</span>
        </div>
        <div className="glass-soft flex items-center justify-between rounded-xl px-3 py-2">
          <span className="inline-flex items-center gap-2 font-mono text-[9.5px] text-bone/85">
            <Braces className="size-3.5 text-memory" />
            Export
          </span>
          <span className="font-mono text-[9px] text-steel">.json · .md</span>
        </div>
      </div>
    </div>
  )
}

function LocalVisual() {
  return (
    <div className="absolute inset-0 flex flex-col items-center justify-center p-5">
      <div className="relative">
        <div className="absolute inset-0 -inset-x-8 -inset-y-4 rounded-full bg-solar/10 blur-2xl" aria-hidden="true" />
        <ShieldCheck className="relative mx-auto size-9 text-solar-2" />
      </div>
      <p className="mt-2 font-mono text-[11.5px] tracking-[0.04em] text-bone">127.0.0.1:4177</p>
      <div className="mt-2 flex items-center gap-1.5">
        {['no accounts', 'no telemetry', 'one file'].map((label) => (
          <span key={label} className="rounded-full border border-white/[0.08] bg-white/[0.025] px-2 py-0.5 font-mono text-[8px] text-steel/70">
            {label}
          </span>
        ))}
      </div>
    </div>
  )
}

