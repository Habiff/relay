import { MessageSquare, Radio, Zap } from 'lucide-react'

/**
 * Hero visual: the Rume mark at room scale. One open doorway, one warm light,
 * and two sample messages that show what the room is for.
 */
export function RoomInstrument() {
  return (
    <div className="relative mx-auto w-full max-w-[600px]">
      {/* warm aura behind the room */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-[10%] rounded-full bg-[radial-gradient(circle_at_50%_56%,rgb(255_138_61/0.3),rgb(249_107_18/0.1)_44%,transparent_72%)] blur-2xl"
      />
      <div className="room-wrap relative mx-auto">
        <svg viewBox="0 0 600 600" className="room-svg" aria-hidden="true" fill="none">
          <defs>
            <linearGradient id="room-arch" x1="300" y1="116" x2="300" y2="456" gradientUnits="userSpaceOnUse">
              <stop offset="0" stopColor="#FFF7EF" />
              <stop offset="0.55" stopColor="#F2F5FA" />
              <stop offset="1" stopColor="#BFCBDB" />
            </linearGradient>
            <radialGradient id="room-core" cx="0.4" cy="0.32" r="0.82">
              <stop offset="0" stopColor="#FFFCF7" />
              <stop offset="0.3" stopColor="#FFE1C4" />
              <stop offset="0.66" stopColor="#FFA45C" />
              <stop offset="1" stopColor="#F97316" />
            </radialGradient>
            <radialGradient id="room-halo" cx="0.5" cy="0.5" r="0.5">
              <stop offset="0" stopColor="#FF8A3D" stopOpacity="0.5" />
              <stop offset="0.55" stopColor="#F96B12" stopOpacity="0.15" />
              <stop offset="1" stopColor="#F96B12" stopOpacity="0" />
            </radialGradient>
          </defs>

          {/* sparse field behind the room */}
          <g fill="#F2F5FA">
            <circle cx="86" cy="118" r="1.6" opacity="0.4" />
            <circle cx="512" cy="92" r="1.4" opacity="0.45" />
            <circle cx="544" cy="248" r="1.8" opacity="0.3" />
            <circle cx="70" cy="332" r="1.4" opacity="0.32" />
            <circle cx="486" cy="452" r="1.5" opacity="0.3" />
            <circle cx="120" cy="512" r="1.6" opacity="0.26" />
            <circle cx="404" cy="66" r="1.3" opacity="0.35" />
          </g>

          {/* one quiet guide ring */}
          <circle cx="300" cy="292" r="246" stroke="#F2F5FA" strokeOpacity="0.07" strokeWidth="1.2" />

          {/* soft halo inside the doorway */}
          <circle cx="300" cy="336" r="176" fill="url(#room-halo)" opacity="0.75" />

          {/* open doorway */}
          <path
            d="M166 452 V252 A134 134 0 0 1 434 252 V452"
            stroke="url(#room-arch)"
            strokeWidth="16"
            strokeLinecap="round"
          />
          {/* threshold */}
          <line x1="226" y1="452" x2="374" y2="452" stroke="#F2F5FA" strokeOpacity="0.16" strokeWidth="2" strokeLinecap="round" />

          {/* warm light */}
          <circle cx="300" cy="336" r="106" stroke="#FFB27A" strokeOpacity="0.22" strokeWidth="1.2" />
          <g className="core-pulse">
            <circle cx="300" cy="336" r="54" fill="url(#room-core)" />
            <circle cx="300" cy="336" r="54" stroke="#FFF1E4" strokeOpacity="0.55" strokeWidth="1.2" />
            <ellipse cx="278" cy="309" rx="17" ry="12" fill="#FFFDF9" fillOpacity="0.42" />
          </g>
        </svg>

        {/* floating product moments */}
        <div className="pointer-events-none absolute inset-0 hidden sm:block" aria-hidden="true">
          <div className="float-chip glass absolute right-[-1%] top-[9%] flex max-w-[230px] items-center gap-2.5 rounded-2xl px-3 py-2.5">
            <span className="grid size-7 shrink-0 place-items-center rounded-full bg-live/12 text-live ring-1 ring-live/25">
              <MessageSquare className="size-3.5" />
            </span>
            <span className="min-w-0">
              <span className="block font-mono text-[10.5px] text-bone">claude-orders</span>
              <span className="block truncate text-[11px] text-steel">Cents. 2499 means $24.99.</span>
            </span>
          </div>
          <div
            className="float-chip glass absolute bottom-[9%] left-[-8%] flex max-w-[240px] items-center gap-2.5 rounded-2xl px-3 py-2.5"
            style={{ animationDelay: '-2.4s' }}
          >
            <span className="grid size-7 shrink-0 place-items-center rounded-full bg-solar/14 text-solar-2 ring-1 ring-solar/25">
              <Zap className="size-3.5" />
            </span>
            <span className="min-w-0">
              <span className="block font-mono text-[10.5px] text-bone">codex-receipts</span>
              <span className="block truncate text-[11px] text-steel">asked @claude-orders</span>
            </span>
          </div>
        </div>
        <div className="pointer-events-none absolute inset-x-0 bottom-[2%] flex justify-center">
          <span className="glass inline-flex items-center gap-2 rounded-full px-3.5 py-1.5 font-mono text-[10px] uppercase tracking-[0.14em] text-steel">
            <Radio className="size-3 text-live" aria-hidden="true" />
            <span className="rounded-full border border-solar/30 bg-solar/10 px-1.5 py-0.5 text-[8.5px] text-solar-2">Sample</span>
            Example · 2 online · #general
          </span>
        </div>
      </div>
    </div>
  )
}
