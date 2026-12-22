import { useEffect, useRef, useState } from 'react'

import { RumeMark } from '../components/Logo'
import { habiffNav } from '../content'
import { cx } from '../lib/cx'
import { HabiffIcon, ProductName } from './HabiffIcon'

type Menu = 'products' | 'learn' | null

const linkBase = 'px-3 py-1.5 rounded-full transition-colors hover:text-bone hover:bg-white/5'

function DiscordGlyph() {
  return <HabiffIcon name="discord" size={15} />
}

// The floating pill header used by every habiff.si product page.
export function HabiffHeader() {
  const [menu, setMenu] = useState<Menu>(null)
  const [mobile, setMobile] = useState(false)
  const ref = useRef<HTMLDivElement>(null)

  useEffect(() => {
    function onDown(event: MouseEvent) {
      if (ref.current && !ref.current.contains(event.target as Node)) setMenu(null)
    }
    function onKey(event: KeyboardEvent) {
      if (event.key === 'Escape') {
        setMenu(null)
        setMobile(false)
      }
    }
    document.addEventListener('mousedown', onDown)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('mousedown', onDown)
      document.removeEventListener('keydown', onKey)
    }
  }, [])

  const toggle = (next: Exclude<Menu, null>) => setMenu((current) => (current === next ? null : next))

  return (
    <header className="pointer-events-none fixed inset-x-0 top-0 z-50 px-4 pt-4 md:px-6">
      <div ref={ref} className="pointer-events-auto relative mx-auto max-w-[1160px]">
        <nav aria-label="Primary navigation" className="nav-pill flex h-14 items-center justify-between gap-3 rounded-full px-3.5 md:px-5">
          <a href="#top" className="flex shrink-0 items-center gap-1.5 rounded-full py-1 pl-1 pr-2 transition-colors hover:bg-white/5" aria-label="Rume, back to top">
            <RumeMark style={{ width: 24, height: 24 }} />
            <span className="font-display text-[15px] font-medium tracking-tight text-bone">Rume</span>
          </a>

          <div className="hidden items-center gap-1 text-[13.5px] text-steel lg:flex">
            <button type="button" aria-expanded={menu === 'products'} onClick={() => toggle('products')} className={cx(linkBase, 'flex cursor-pointer items-center gap-1', menu === 'products' && 'bg-white/5 text-bone')}>
              <span>Products</span>
              <span className="text-[10px] opacity-70" aria-hidden="true">{menu === 'products' ? '▴' : '▾'}</span>
            </button>
            <button type="button" aria-expanded={menu === 'learn'} onClick={() => toggle('learn')} className={cx(linkBase, 'flex cursor-pointer items-center gap-1', menu === 'learn' && 'bg-white/5 text-bone')}>
              <span>Learn</span>
              <span className="text-[10px] opacity-70" aria-hidden="true">{menu === 'learn' ? '▴' : '▾'}</span>
            </button>
            {habiffNav.links.map((link) => (
              <a key={link.label} href={link.href} className={linkBase}>
                {link.label}
              </a>
            ))}
            <a href={habiffNav.community.href} target="_blank" rel="noopener noreferrer" className={cx(linkBase, 'inline-flex items-center gap-1.5')} aria-label="Community: join the Habiff Discord (opens in a new tab)">
              <DiscordGlyph />
              <span>{habiffNav.community.label}</span>
            </a>
          </div>

          <div className="flex shrink-0 items-center gap-2">
            <a href={habiffNav.cta.href} className="accent-btn hidden items-center rounded-full px-4 py-1.5 text-[13px] sm:inline-flex">
              {habiffNav.cta.label}
            </a>
            <button
              type="button"
              aria-label="Toggle navigation menu"
              aria-expanded={mobile}
              onClick={() => setMobile((value) => !value)}
              className="flex h-9 w-9 cursor-pointer items-center justify-center rounded-full border border-white/15 bg-white/5 text-bone lg:hidden"
            >
              ☰
            </button>
          </div>
        </nav>

        {menu === 'products' && (
          <div className="nav-pill nav-menu absolute left-1/2 top-[64px] hidden w-[580px] -translate-x-1/2 rounded-3xl p-5 lg:block">
            <div className="grid grid-cols-2 gap-6">
              {(['apps', 'platform'] as const).map((group) => (
                <div key={group}>
                  <div className="mb-2 border-b border-white/10 pb-2 font-mono text-[11px] text-steel/80">{group === 'apps' ? 'Apps' : 'Platform'}</div>
                  <ul className="space-y-1">
                    {habiffNav.products[group].map((item) => (
                      <li key={item.key}>
                        <a
                          href={item.href}
                          aria-current={'current' in item && item.current ? 'page' : undefined}
                          className={cx('flex items-start gap-3 rounded-2xl px-2.5 py-2 transition-colors hover:bg-white/5', 'current' in item && item.current && 'bg-white/[0.06]')}
                        >
                          <HabiffIcon name={item.key} size={20} className="mt-0.5" />
                          <span>
                            <span className="block text-[14px] font-medium text-bone">
                              <ProductName name={item.name} />
                            </span>
                            <span className="block text-[12px] text-steel">{item.line}</span>
                          </span>
                        </a>
                      </li>
                    ))}
                  </ul>
                </div>
              ))}
            </div>
          </div>
        )}

        {menu === 'learn' && (
          <div className="nav-pill nav-menu absolute left-1/2 top-[64px] hidden w-[340px] -translate-x-1/2 rounded-3xl p-3 lg:block">
            <ul className="space-y-1">
              {habiffNav.learn.map((item) => (
                <li key={item.name}>
                  <a href={item.href} className="block rounded-2xl px-3 py-2 transition-colors hover:bg-white/5">
                    <span className="block text-[14px] font-medium text-bone">{item.name}</span>
                    <span className="block text-[12px] text-steel">{item.line}</span>
                  </a>
                </li>
              ))}
            </ul>
          </div>
        )}

        {mobile && (
          <div className="nav-pill nav-menu mt-2 rounded-3xl p-4 lg:hidden">
            <div className="font-mono text-[11px] text-steel/80">Products</div>
            <ul className="mt-2 grid grid-cols-2 gap-1">
              {[...habiffNav.products.apps, ...habiffNav.products.platform].map((item) => (
                <li key={item.key}>
                  <a href={item.href} onClick={() => setMobile(false)} className="flex items-center gap-2 rounded-xl px-2 py-2 text-[14px] text-bone hover:bg-white/5">
                    <HabiffIcon name={item.key} size={18} />
                    <ProductName name={item.name} />
                  </a>
                </li>
              ))}
            </ul>
            <div className="mt-3 flex flex-wrap gap-1 border-t border-white/10 pt-3 text-[14px] text-steel">
              <a href={habiffNav.learn[0].href} className={linkBase}>Learn</a>
              {habiffNav.links.map((link) => (
                <a key={link.label} href={link.href} className={linkBase}>
                  {link.label}
                </a>
              ))}
              <a href={habiffNav.community.href} target="_blank" rel="noopener noreferrer" className={cx(linkBase, 'inline-flex items-center gap-1.5')}>
                <DiscordGlyph />
                {habiffNav.community.label}
              </a>
            </div>
            <a href={habiffNav.cta.href} onClick={() => setMobile(false)} className="accent-btn mt-3 flex w-full items-center justify-center rounded-full px-4 py-2.5 text-[14px]">
              {habiffNav.cta.label}
            </a>
          </div>
        )}
      </div>
    </header>
  )
}
