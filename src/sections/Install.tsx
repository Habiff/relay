import { ArrowUpRight, Download, ExternalLink } from 'lucide-react'
import { useRef, useState, type KeyboardEvent } from 'react'

import { CodeBlock } from '../components/CodeBlock'
import { Container } from '../components/Container'
import { Reveal } from '../components/Reveal'
import { SectionHeading } from '../components/SectionHeading'
import { RELEASE_PUBLISHED, install } from '../content'
import { cx } from '../lib/cx'

export function Install() {
  const [active, setActive] = useState(install.tabs[0].id)
  const tab = install.tabs.find((item) => item.id === active) ?? install.tabs[0]
  const tabRefs = useRef<Array<HTMLButtonElement | null>>([])

  function focusTab(index: number) {
    const next = (index + install.tabs.length) % install.tabs.length
    setActive(install.tabs[next].id)
    tabRefs.current[next]?.focus()
  }

  function onTabKeyDown(event: KeyboardEvent<HTMLButtonElement>, index: number) {
    if (event.key === 'ArrowRight') {
      event.preventDefault()
      focusTab(index + 1)
    } else if (event.key === 'ArrowLeft') {
      event.preventDefault()
      focusTab(index - 1)
    } else if (event.key === 'Home') {
      event.preventDefault()
      focusTab(0)
    } else if (event.key === 'End') {
      event.preventDefault()
      focusTab(install.tabs.length - 1)
    }
  }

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
                {install.tabs.map((item, index) => (
                  <button
                    key={item.id}
                    ref={(node) => {
                      tabRefs.current[index] = node
                    }}
                    type="button"
                    role="tab"
                    id={`install-tab-${item.id}`}
                    aria-selected={item.id === active}
                    aria-controls="install-panel"
                    tabIndex={item.id === active ? 0 : -1}
                    onClick={() => setActive(item.id)}
                    onKeyDown={(event) => onTabKeyDown(event, index)}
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
                <p className="text-[14px] text-steel">{tab.instruction}</p>
                {tab.kind === 'download' ? (
                  RELEASE_PUBLISHED ? (
                    <a
                      href={tab.code}
                      className="mt-3 inline-flex min-h-11 items-center justify-center gap-2 rounded-2xl bg-gradient-to-br from-solar to-ember px-5 text-[13px] font-semibold text-[#140904] transition-[filter] hover:brightness-110"
                      download
                    >
                      <Download className="size-4" aria-hidden="true" />
                      Download {tab.label}
                    </a>
                  ) : (
                    <div className="mt-3 space-y-3">
                      <p className="rounded-xl border border-solar/25 bg-solar/[0.07] px-3.5 py-2.5 text-[13px] leading-relaxed text-solar-2">
                        {install.candidateNotice}
                      </p>
                      <a
                        href="https://github.com/Habiff/rume/releases"
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex min-h-11 items-center justify-center gap-2 rounded-2xl border border-white/15 bg-white/[0.05] px-5 text-[13px] font-medium text-bone transition-colors hover:border-white/25 hover:bg-white/[0.09]"
                      >
                        View published releases
                        <ExternalLink className="size-4" aria-hidden="true" />
                      </a>
                      <p className="text-[12px] text-steel">Planned {tab.label} asset: {tab.code.split('/').pop()}</p>
                    </div>
                  )
                ) : RELEASE_PUBLISHED ? (
                  <CodeBlock code={tab.code} label={tab.shell} className="mt-3" />
                ) : (
                  <div className="mt-3 space-y-3">
                    <p className="rounded-xl border border-solar/25 bg-solar/[0.07] px-3.5 py-2.5 text-[13px] leading-relaxed text-solar-2">
                      The {tab.label} command will be available after the 0.4.0 release is published. Build the candidate from source now, or install the latest public release.
                    </p>
                    <CodeBlock code="git clone https://github.com/Habiff/rume.git rume && cd rume && npm install && npm run rume -- setup --connect-agents" label="Build the candidate from source" className="mt-3" />
                    <a
                      href="https://github.com/Habiff/rume/releases"
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 text-[13px] text-bone/85 transition-colors hover:text-[var(--accent)]"
                    >
                      View published releases
                      <ExternalLink className="size-3.5" aria-hidden="true" />
                    </a>
                    <p className="text-[12px] text-steel">Planned npm asset: {tab.code.split('/').pop()}</p>
                  </div>
                )}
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
