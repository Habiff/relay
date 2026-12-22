import { Check, Copy, Terminal } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'

import { cx } from '../lib/cx'

async function copyText(text: string) {
  if (navigator.clipboard && window.isSecureContext) {
    await navigator.clipboard.writeText(text)
    return
  }
  const area = document.createElement('textarea')
  area.value = text
  area.setAttribute('readonly', '')
  area.style.position = 'fixed'
  area.style.opacity = '0'
  document.body.appendChild(area)
  area.select()
  const ok = document.execCommand('copy')
  document.body.removeChild(area)
  if (!ok) throw new Error('Copy failed')
}

export function CopyButton({ text, label = 'Copy', className }: { text: string; label?: string; className?: string }) {
  const [copied, setCopied] = useState(false)
  const [failed, setFailed] = useState(false)
  const timer = useRef<number | undefined>(undefined)

  useEffect(() => () => window.clearTimeout(timer.current), [])

  async function onCopy() {
    try {
      await copyText(text)
      setCopied(true)
      setFailed(false)
      window.clearTimeout(timer.current)
      timer.current = window.setTimeout(() => setCopied(false), 1800)
    } catch {
      setFailed(true)
      window.clearTimeout(timer.current)
      timer.current = window.setTimeout(() => setFailed(false), 2400)
    }
  }

  return (
    <button
      type="button"
      onClick={onCopy}
      className={cx(
        'inline-flex h-8 shrink-0 items-center gap-1.5 rounded-full border border-white/10 bg-white/[0.045] px-2.5 text-[11px] font-medium text-steel transition-colors hover:border-white/20 hover:bg-white/[0.08] hover:text-bone',
        copied && 'border-live/35 text-live',
        failed && 'border-bad/35 text-bad',
        className,
      )}
      aria-label={copied ? 'Copied' : failed ? 'Copy failed. Select the text to copy.' : `${label} to clipboard`}
    >
      {copied ? <Check className="size-3.5" /> : <Copy className="size-3.5" />}
      {copied ? 'Copied' : failed ? 'Select text' : label}
    </button>
  )
}

export function CodeBlock({
  code,
  label = 'terminal',
  className,
  compact = false,
}: {
  code: string
  label?: string
  className?: string
  compact?: boolean
}) {
  return (
    <div className={cx('overflow-hidden rounded-2xl border border-white/10 bg-[#070a12]/90 shadow-[inset_0_1px_0_rgb(255_255_255/0.06)]', className)}>
      <div className="flex items-center justify-between gap-3 border-b border-white/[0.07] bg-white/[0.022] px-3.5 py-2.5">
        <div className="flex min-w-0 items-center gap-2 text-steel/80">
          <span className="flex items-center gap-1.5" aria-hidden="true">
            <span className="size-2 rounded-full bg-[var(--accent)]/70" />
            <span className="size-2 rounded-full bg-white/15" />
            <span className="size-2 rounded-full bg-white/10" />
          </span>
          <span className="ml-1.5 inline-flex min-w-0 items-center gap-1.5 truncate font-mono text-[10.5px] tracking-[0.08em] text-steel/70">
            <Terminal className="size-3" />
            {label}
          </span>
        </div>
        <CopyButton text={code} />
      </div>
      <pre className={cx('code-scroll overflow-x-auto px-4 text-left font-mono text-[12.5px] leading-[1.75] text-[#f5e8dc] sm:text-[13px]', compact ? 'py-3' : 'py-4 sm:px-5')}>
        <code className="block whitespace-pre-wrap [overflow-wrap:anywhere]">
          {code.split('\n').map((line, index, lines) => (
            <span key={index}>
              {line.startsWith('#') ? <span className="text-steel/60">{line}</span> : line}
              {index < lines.length - 1 ? '\n' : null}
            </span>
          ))}
        </code>
      </pre>
    </div>
  )
}
