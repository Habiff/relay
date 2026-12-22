import { ArrowUpRight } from 'lucide-react'
import { useState } from 'react'

import { CodeBlock } from '../components/CodeBlock'
import { Container } from '../components/Container'
import { Reveal } from '../components/Reveal'
import { SectionHeading } from '../components/SectionHeading'
import { install } from '../content'
import { cx } from '../lib/cx'

export function Install() {
  const [active, setActive] = useState(install.tabs[0].id)
  const tab = install.tabs.find((item) => item.id === active) ?? install.tabs[0]

  return (
    <section id="install" className="section section-rule scroll-mt-24">
      <Container>
        <div className="grid gap-10 lg:grid-cols-[0.9fr_1.1fr] lg:gap-16">
          <div>
            <SectionHeading inline lead={install.titleLead} accent={install.titleAccent} description={<p>{install.body}</p>} />
            <Reveal delay={0.06}>
              <dl className="mt-8 grid max-w-[460px] grid-cols-2 gap-x-6 gap-y-4 border-t border-white/[0.08] pt-6">
                {install.facts.map((fact) => (
                  <div key={fact.label}>
                    <dt className="font-mono text-[11px] text-steel/70">{fact.label}</dt>
                    <dd className="mt-1 text-[14px] text-bone">{fact.value}</dd>
                  </div>
                ))}
              </dl>
            </Reveal>
          </div>

          <Reveal delay={0.08} className="min-w-0">
            <div className="glass rounded-3xl p-5 sm:p-6">
              <div role="tablist" aria-label="Your system" className="flex flex-wrap gap-1 rounded-2xl border border-white/10 bg-white/[0.03] p-1">
                {install.tabs.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    role="tab"
                    id={`install-tab-${item.id}`}
                    aria-selected={item.id === active}
                    aria-controls="install-panel"
                    onClick={() => setActive(item.id)}
                    className={cx(
                      'rounded-xl px-3.5 py-1.5 text-[13px] transition-colors',
                      item.id === active ? 'bg-white/12 text-bone ring-1 ring-[rgb(var(--accent-rgb)/0.5)]' : 'text-steel hover:text-bone',
                    )}
                  >
                    {item.label}
                  </button>
                ))}
              </div>

              <div role="tabpanel" id="install-panel" aria-labelledby={`install-tab-${tab.id}`} className="mt-4">
                <p className="text-[14px] text-steel">Paste this into {tab.shell}:</p>
                <CodeBlock code={tab.code} label={tab.shell} className="mt-3" />
              </div>

              <p className="mt-5 text-[14px] leading-relaxed text-steel">{install.after}</p>

              <ul className="mt-6 flex flex-wrap gap-x-5 gap-y-2 border-t border-white/[0.08] pt-5">
                {install.more.map((link) => (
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
      </Container>
    </section>
  )
}
