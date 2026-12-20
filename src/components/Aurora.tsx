import { cx } from '../lib/cx'

/**
 * Warm background fields for the hero and the closing call to action.
 * Pure CSS. Motion is disabled by the global reduced-motion rule.
 */
export function Aurora({ className, intensity = 1 }: { className?: string; intensity?: number }) {
  return (
    <div aria-hidden className={cx('pointer-events-none absolute inset-0 overflow-hidden', className)} style={{ opacity: intensity }}>
      <div className="absolute -right-[18%] -top-[32%] h-[85%] w-[75%] rounded-full bg-[radial-gradient(closest-side,rgb(255_138_61/0.42),transparent)] blur-3xl animate-[drift_24s_ease-in-out_infinite_alternate]" />
      <div className="absolute -left-[12%] top-[2%] h-[62%] w-[52%] rounded-full bg-[radial-gradient(closest-side,rgb(249_107_18/0.24),transparent)] blur-3xl animate-[drift_30s_ease-in-out_infinite_alternate-reverse]" />
      <div className="absolute bottom-[-30%] left-[28%] h-[60%] w-[55%] rounded-full bg-[radial-gradient(closest-side,rgb(167_139_250/0.1),transparent)] blur-3xl" />
    </div>
  )
}

export function NoiseLayer({ className }: { className?: string }) {
  return <div aria-hidden className={cx('noise-layer', className)} />
}
