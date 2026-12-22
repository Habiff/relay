import { AnimatePresence, motion, useReducedMotion } from 'motion/react'
import { ArrowUpRight, Menu, X } from 'lucide-react'
import { useEffect, useState } from 'react'

import { Button } from '../components/Button'
import { Logo } from '../components/Logo'
import { nav } from '../content'

export function Nav() {
  const [open, setOpen] = useState(false)
  const reduce = useReducedMotion()

  useEffect(() => {
    document.body.style.overflow = open ? 'hidden' : ''
    return () => {
      document.body.style.overflow = ''
    }
  }, [open])

  useEffect(() => {
    const close = () => setOpen(false)
    window.addEventListener('resize', close)
    return () => window.removeEventListener('resize', close)
  }, [])

  return (
    <header className="fixed inset-x-0 top-0 z-50 px-3 pt-3.5 sm:px-5 sm:pt-5">
      <motion.nav
        initial={reduce ? false : { y: -18, opacity: 0 }}
        animate={{ y: 0, opacity: 1 }}
        transition={{ duration: 0.65, ease: [0.22, 1, 0.36, 1] }}
        className="glass-nav relative mx-auto flex h-[58px] w-full max-w-[1160px] items-center justify-between rounded-full pl-4 pr-2 sm:pl-5 sm:pr-2.5"
        aria-label="Primary navigation"
      >
        <Logo />

        <ul className="absolute left-1/2 hidden -translate-x-1/2 items-center gap-0.5 lg:flex">
          {nav.links.map((link) => (
            <li key={link.label}>
              <a
                href={link.href}
                {...('external' in link && link.external ? { target: '_blank', rel: 'noopener noreferrer' } : {})}
                className="inline-flex h-9 items-center gap-1 rounded-full px-3.5 text-[13px] text-steel transition-colors hover:bg-white/[0.06] hover:text-bone"
              >
                {link.label}
                {'external' in link && link.external && <ArrowUpRight className="size-3 opacity-60" />}
              </a>
            </li>
          ))}
        </ul>

        <div className="flex items-center gap-1.5">
          <a
            href={nav.links[nav.links.length - 1].href}
            target="_blank"
            rel="noopener noreferrer"
            className="hidden h-9 items-center gap-1 rounded-full px-3 text-[13px] text-steel transition-colors hover:bg-white/[0.06] hover:text-bone sm:inline-flex lg:hidden"
          >
            Docs
            <ArrowUpRight className="size-3 opacity-60" />
          </a>
          <Button href={nav.cta.href} size="sm" className="h-10 px-4 text-[13px]">
            {nav.cta.label}
          </Button>
          <button
            type="button"
            aria-label={open ? 'Close menu' : 'Open menu'}
            aria-expanded={open}
            onClick={() => setOpen((value) => !value)}
            className="grid size-10 place-items-center rounded-full text-bone transition-colors hover:bg-white/[0.07] lg:hidden"
          >
            {open ? <X className="size-5" /> : <Menu className="size-5" />}
          </button>
        </div>
      </motion.nav>

      <AnimatePresence>
        {open && (
          <motion.div
            key="sheet"
            initial={reduce ? false : { opacity: 0, y: -8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={reduce ? { opacity: 0 } : { opacity: 0, y: -8 }}
            transition={{ duration: 0.22 }}
            className="glass-sheet absolute inset-x-3 top-[80px] mx-auto max-w-[1160px] rounded-3xl p-3 sm:inset-x-5 lg:hidden"
          >
            <ul className="flex flex-col">
              {nav.links.map((link) => (
                <li key={link.label}>
                  <a
                    href={link.href}
                    onClick={() => setOpen(false)}
                    {...('external' in link && link.external ? { target: '_blank', rel: 'noopener noreferrer' } : {})}
                    className="flex h-12 items-center justify-between rounded-2xl px-4 text-[15px] text-bone transition-colors hover:bg-white/[0.06]"
                  >
                    {link.label}
                    <span className="font-mono text-[10px] text-steel/60">
                      {'external' in link && link.external ? '↗' : '↓'}
                    </span>
                  </a>
                </li>
              ))}
            </ul>
            <div className="mt-2 border-t border-white/[0.08] px-2 pb-1 pt-3">
              <p className="font-mono text-[10px] uppercase tracking-[0.14em] text-steel/60">
                Local-first · Source-available · Free noncommercial
              </p>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </header>
  )
}
