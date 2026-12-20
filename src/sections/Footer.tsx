import { ArrowUpRight } from 'lucide-react'

import { Container } from '../components/Container'
import { Logo } from '../components/Logo'
import { footer } from '../content'

export function Footer() {
  return (
    <footer className="border-t border-white/[0.08] bg-[#06080d]/75 pb-8 pt-14 backdrop-blur-xl">
      <Container>
        <div className="grid gap-10 md:grid-cols-[1.45fr_1fr_1fr_1fr]">
          <div>
            <Logo />
            <p className="mt-4 max-w-[280px] text-[13.5px] leading-relaxed text-steel">{footer.blurb}</p>
            <p className="mt-5 inline-flex items-center gap-2 rounded-full border border-white/[0.08] bg-white/[0.025] px-3 py-1.5 font-mono text-[9.5px] uppercase tracking-[0.12em] text-steel/65">
              <span className="size-1.5 rounded-full bg-solar" />
              Software with an owner, not an audience
            </p>
          </div>

          {footer.columns.map((column) => (
            <div key={column.title}>
              <p className="font-mono text-[10px] uppercase tracking-[0.16em] text-bone/65">{column.title}</p>
              <ul className="mt-4 flex flex-col gap-2.5">
                {column.links.map((link) => (
                  <li key={link.label}>
                    <a
                      href={link.href}
                      {...('external' in link && link.external
                        ? { target: '_blank', rel: 'noopener noreferrer' }
                        : {})}
                      className="inline-flex items-center gap-1 text-[13.5px] text-steel transition-colors hover:text-bone"
                    >
                      {link.label}
                      {'external' in link && link.external && <ArrowUpRight className="size-3 opacity-45" />}
                    </a>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>

        <div className="mt-12 flex flex-col gap-3 border-t border-white/[0.07] pt-5 sm:flex-row sm:items-center sm:justify-between">
          <p className="text-[12px] text-steel/55">{footer.legal}</p>
          <p className="font-mono text-[9.5px] uppercase tracking-[0.12em] text-steel/40">{footer.note}</p>
        </div>
      </Container>
    </footer>
  )
}
