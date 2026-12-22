import { familyRail } from '../content'
import { cx } from '../lib/cx'
import { HabiffIcon, ProductName } from './HabiffIcon'

// The fixed product switcher at the bottom of every habiff.si product page.
export function FamilyRail() {
  return (
    <nav aria-label="habiff.si products" className="pointer-events-none fixed inset-x-0 bottom-4 z-40 flex justify-center px-3">
      <ul role="list" className="nav-pill pointer-events-auto flex max-w-full items-center gap-0.5 overflow-x-auto rounded-full p-1 md:gap-1 md:p-1.5">
        {familyRail.map((item) => (
          <li key={item.key} className="shrink-0">
            <a
              href={item.href}
              aria-current={item.current ? 'page' : undefined}
              className={cx(
                'flex items-center gap-1 rounded-full px-1.5 py-1.5 transition-all sm:gap-1.5 sm:px-2 md:gap-2 md:px-3.5',
                item.current
                  ? 'bg-white/12 text-bone shadow-[0_0_20px_-6px_rgb(var(--accent-rgb)/0.7)] ring-1 ring-[rgb(var(--accent-rgb)/0.55)]'
                  : 'text-steel hover:bg-white/6 hover:text-bone',
              )}
            >
              <HabiffIcon name={item.key} size={16} />
              <span className="flex flex-col text-left leading-tight">
                <span className="text-[10.5px] font-medium text-bone sm:text-[11px] md:text-[12.5px]">
                  <ProductName name={item.name} />
                </span>
                <span className="hidden text-[10.5px] text-steel md:block">{item.line}</span>
              </span>
            </a>
          </li>
        ))}
      </ul>
    </nav>
  )
}
