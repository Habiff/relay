import { HABIFF_URL, habiffFooter } from '../content'
import { HabiffIcon } from './HabiffIcon'

// The footer every habiff.si product page shares.
export function HabiffFooter() {
  return (
    <footer className="relative z-10 mt-20 border-t border-white/10 bg-[#06080D]/80 pb-28 backdrop-blur-xl md:pb-24">
      <div className="mx-auto grid max-w-[1160px] grid-cols-2 gap-10 px-6 py-12 md:grid-cols-[1.5fr_1fr_1fr_1fr_1fr_1fr]">
        <div className="col-span-2 md:col-span-1">
          <a href={HABIFF_URL} className="flex items-center gap-2.5">
            <HabiffIcon name="habiff" size={26} />
            <span className="font-display text-[16px] font-medium text-bone">habiff.si</span>
          </a>
          <div className="mt-4 font-mono text-[11px] text-steel/70">{habiffFooter.legal}</div>
        </div>
        {habiffFooter.columns.map((column) => (
          <div key={column.title}>
            <div className="mb-3 font-mono text-[11px] text-bone/75">{column.title}</div>
            <ul className="space-y-2 text-[13.5px] text-steel">
              {column.links.map((link) => {
                const external = link.href.startsWith('https://discord')
                return (
                  <li key={link.label}>
                    <a
                      href={link.href}
                      {...(external ? { target: '_blank', rel: 'noopener noreferrer' } : {})}
                      className="inline-flex items-center gap-2 transition-colors hover:text-bone"
                    >
                      {'discord' in link && link.discord && <HabiffIcon name="discord" size={15} />}
                      <span>{link.label}</span>
                    </a>
                  </li>
                )
              })}
            </ul>
          </div>
        ))}
      </div>
    </footer>
  )
}
