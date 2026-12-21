import { ArrowUpRight, Cloud, Layers, Mic, Monitor, ShieldCheck } from 'lucide-react'
import type { ComponentType } from 'react'

import { Container } from '../components/Container'
import { RumeMark } from '../components/Logo'
import { Reveal } from '../components/Reveal'
import { family } from '../content'
import { cx } from '../lib/cx'

const productIcons: Record<string, ComponentType<{ className?: string }>> = {
  Desktop: Monitor,
  ONE: ShieldCheck,
  TRACE: Layers,
  Talk: Mic,
  Cloud,
}

export function Family() {
  return (
    <section className="section section-rule">
      <Container>
        <Reveal>
          <div className="glass relative overflow-hidden rounded-[32px] p-5 sm:p-8 lg:p-10">
            <div aria-hidden="true" className="pointer-events-none absolute -left-24 -top-24 size-80 rounded-full bg-solar/[0.09] blur-3xl" />
            <div aria-hidden="true" className="pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-solar/35 to-transparent" />

            <div className="relative grid gap-9 lg:grid-cols-[0.9fr_1.1fr] lg:gap-14">
              <div className="flex flex-col">
                <p className="eyebrow">{family.eyebrow}</p>
                <h2 className="mt-4 font-display text-[clamp(2rem,4.2vw,3rem)] font-semibold leading-[1.05] tracking-[-0.035em] text-bone">
                  One family. <span className="font-serif-em solar-text font-normal">One calm chassis.</span>
                </h2>
                <p className="mt-4 max-w-[430px] text-[15px] leading-relaxed text-steel">{family.description}</p>
                <div className="mt-6 flex flex-wrap items-center gap-4">
                  <a
                    href={family.link.href}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 text-[13px] font-medium text-solar-2 transition-colors hover:text-solar"
                  >
                    {family.link.label}
                    <ArrowUpRight className="size-3.5" />
                  </a>
                  <span className="hidden h-4 w-px bg-white/10 sm:block" />
                  <span className="font-mono text-[10px] uppercase tracking-[0.13em] text-steel/55">
                    habiff.si/rume
                  </span>
                </div>
              </div>

              <div>
                <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3">
                  {family.products.map((product) => {
                    const Icon = productIcons[product.name]
                    return (
                      <a
                        key={product.name}
                        href={product.href}
                        className={cx(
                          'relative flex items-center gap-3 rounded-2xl border px-3 py-3.5 transition-colors',
                          product.active
                            ? 'border-solar/35 bg-solar/[0.075] shadow-[inset_0_1px_0_rgb(255_255_255/0.08),0_0_28px_-16px_rgb(255_138_61/0.6)]'
                            : 'border-white/[0.08] bg-white/[0.022]',
                        )}
                      >
                        <span
                          className={cx(
                            'grid size-8 shrink-0 place-items-center rounded-full border',
                            product.active
                              ? 'border-solar/35 bg-solar/10 text-solar-2'
                              : 'border-white/[0.09] bg-white/[0.03] text-steel/75',
                          )}
                        >
                          {product.active ? <RumeMark className="size-5" /> : Icon ? <Icon className="size-4" /> : null}
                        </span>
                        <span className="min-w-0">
                          <span className="flex items-center gap-1.5">
                            <span className={cx('truncate font-display text-[14px] font-medium tracking-[-0.02em]', product.active ? 'text-bone' : 'text-bone/85')}>
                              {product.name}
                            </span>
                            {product.active && (
                              <span className="rounded-full bg-solar/20 px-1.5 py-px font-mono text-[8px] uppercase tracking-[0.1em] text-solar-2">
                                New
                              </span>
                            )}
                          </span>
                          <span className="mt-0.5 block truncate font-mono text-[8.5px] uppercase tracking-[0.08em] text-steel/55">
                            {product.line}
                          </span>
                        </span>
                      </a>
                    )
                  })}
                </div>
                <p className="mt-5 text-center font-serif-em text-[22px] leading-snug text-steel/85 sm:text-right sm:text-[24px]">
                  {family.closing}
                </p>
              </div>
            </div>
          </div>
        </Reveal>
      </Container>
    </section>
  )
}
