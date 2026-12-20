import { MessageSquare, Radio, Zap } from 'lucide-react'

const CENTER = 300

function polar(radius: number, degrees: number) {
  const rad = (degrees * Math.PI) / 180
  return {
    x: CENTER + Math.cos(rad) * radius,
    y: CENTER + Math.sin(rad) * radius,
  }
}

const nodeA = polar(214, -38)
const nodeB = polar(214, 142)

export function OrbitInstrument() {
  const ticks = Array.from({ length: 72 }, (_, index) => {
    const angle = index * 5
    const major = index % 6 === 0
    const inner = polar(major ? 256 : 262, angle)
    const outer = polar(270, angle)
    return (
      <line
        key={angle}
        x1={inner.x}
        y1={inner.y}
        x2={outer.x}
        y2={outer.y}
        stroke={major ? '#FFB27A' : '#94A3B8'}
        strokeOpacity={major ? 0.68 : 0.28}
        strokeWidth={major ? 1.5 : 1}
        strokeLinecap="round"
      />
    )
  })

  return (
    <div className="relative mx-auto w-full max-w-[600px]">
      {/* warm glow behind the instrument */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-[8%] rounded-full bg-[radial-gradient(circle_at_58%_42%,rgb(255_138_61/0.34),rgb(249_107_18/0.12)_42%,transparent_70%)] blur-2xl"
      />
      <div className="orbit-wrap relative mx-auto">
        <svg viewBox="0 0 600 600" className="orbit-svg" aria-hidden="true" fill="none">
          <defs>
            <linearGradient id="orbit-arc" x1="120" y1="80" x2="500" y2="520" gradientUnits="userSpaceOnUse">
              <stop offset="0" stopColor="#FFD0AE" />
              <stop offset="0.42" stopColor="#FFB27A" />
              <stop offset="0.78" stopColor="#FF8A3D" />
              <stop offset="1" stopColor="#F96B12" />
            </linearGradient>
            <radialGradient id="orbit-core" cx="0.38" cy="0.32" r="0.82">
              <stop offset="0" stopColor="#FFFCF7" />
              <stop offset="0.32" stopColor="#FFE1C4" />
              <stop offset="0.68" stopColor="#FFA45C" />
              <stop offset="1" stopColor="#F97316" />
            </radialGradient>
            <radialGradient id="orbit-core-halo" cx="0.5" cy="0.5" r="0.5">
              <stop offset="0" stopColor="#FF8A3D" stopOpacity="0.55" />
              <stop offset="0.55" stopColor="#F96B12" stopOpacity="0.16" />
              <stop offset="1" stopColor="#F96B12" stopOpacity="0" />
            </radialGradient>
            <linearGradient id="orbit-link" x1="0" y1="0" x2="1" y2="1">
              <stop offset="0" stopColor="#FFB27A" />
              <stop offset="0.5" stopColor="#FF8A3D" stopOpacity="0.55" />
              <stop offset="1" stopColor="#F2F5FA" stopOpacity="0.7" />
            </linearGradient>
            <radialGradient id="orbit-vignette" cx="0.5" cy="0.5" r="0.5">
              <stop offset="0.62" stopColor="#06080D" stopOpacity="0" />
              <stop offset="1" stopColor="#06080D" stopOpacity="0.86" />
            </radialGradient>
          </defs>

          {/* faint star field footprint behind the rings */}
          <circle cx="300" cy="300" r="286" fill="#070B13" fillOpacity="0.46" />
          <circle cx="300" cy="300" r="286" stroke="#F2F5FA" strokeOpacity="0.08" />
          <circle cx="300" cy="300" r="244" fill="url(#orbit-core-halo)" opacity="0.55" />

          {/* outer fixed measurement ring */}
          <g opacity="0.95">{ticks}</g>
          <circle cx="300" cy="300" r="236" stroke="#5B6B8C" strokeOpacity="0.38" strokeWidth="1" strokeDasharray="1 6" />

          {/* outer slow ring */}
          <g className="orbit-anim">
            <circle cx="300" cy="300" r="248" stroke="#6F82A8" strokeOpacity="0.42" strokeWidth="1.2" />
            <circle
              cx="300"
              cy="300"
              r="248"
              stroke="url(#orbit-arc)"
              strokeWidth="9"
              strokeLinecap="round"
              strokeDasharray="310 1248"
              transform="rotate(-86 300 300)"
            />
            <circle
              cx="300"
              cy="300"
              r="226"
              stroke="#F2F5FA"
              strokeOpacity="0.28"
              strokeWidth="1.4"
              strokeLinecap="round"
              strokeDasharray="86 1334"
              transform="rotate(32 300 300)"
            />
            <circle cx={polar(248, -8).x} cy={polar(248, -8).y} r="3" fill="#FFB27A" />
            <circle cx={polar(248, 172).x} cy={polar(248, 172).y} r="2.4" fill="#94A3B8" fillOpacity="0.7" />
          </g>

          {/* reverse ring: dashed and violet-tinted inner trace */}
          <g className="orbit-anim-reverse">
            <circle
              cx="300"
              cy="300"
              r="196"
              stroke="#FFB27A"
              strokeOpacity="0.6"
              strokeWidth="1.5"
              strokeLinecap="round"
              strokeDasharray="2 9"
            />
            <circle
              cx="300"
              cy="300"
              r="176"
              stroke="#A78BFA"
              strokeOpacity="0.4"
              strokeWidth="1.6"
              strokeLinecap="round"
              strokeDasharray="64 1010"
              transform="rotate(120 300 300)"
            />
            <circle cx={polar(196, 42).x} cy={polar(196, 42).y} r="2.6" fill="#FFD0AE" />
          </g>

          {/* mid ring: thick orange arcs */}
          <g className="orbit-anim-mid">
            <circle
              cx="300"
              cy="300"
              r="148"
              stroke="url(#orbit-arc)"
              strokeWidth="15"
              strokeLinecap="round"
              strokeDasharray="150 780"
              transform="rotate(-52 300 300)"
            />
            <circle
              cx="300"
              cy="300"
              r="124"
              stroke="#FF8A3D"
              strokeOpacity="0.7"
              strokeWidth="5"
              strokeLinecap="round"
              strokeDasharray="72 707"
              transform="rotate(98 300 300)"
            />
            <circle
              cx="300"
              cy="300"
              r="100"
              stroke="#F2F5FA"
              strokeOpacity="0.22"
              strokeWidth="1.2"
              strokeDasharray="3 7"
            />
          </g>

          {/* two linked nodes */}
          <line
            x1={nodeA.x}
            y1={nodeA.y}
            x2={nodeB.x}
            y2={nodeB.y}
            stroke="url(#orbit-link)"
            strokeWidth="1.6"
            strokeDasharray="4 8"
            strokeLinecap="round"
            style={{ animation: 'dash 3.4s linear infinite' }}
          />
          {/* node halos */}
          <circle cx={nodeA.x} cy={nodeA.y} r="20" fill="#FF8A3D" fillOpacity="0.13" />
          <circle cx={nodeA.x} cy={nodeA.y} r="12" fill="#FF8A3D" fillOpacity="0.16" />
          <circle cx={nodeB.x} cy={nodeB.y} r="20" fill="#F2F5FA" fillOpacity="0.06" />
          <circle cx={nodeB.x} cy={nodeB.y} r="12" fill="#F2F5FA" fillOpacity="0.06" />
          <circle cx={nodeA.x} cy={nodeA.y} r="9" fill="#0A0E17" stroke="#FFB27A" strokeWidth="2.4" />
          <circle cx={nodeA.x} cy={nodeA.y} r="3.4" fill="#FFB27A" />
          <circle cx={nodeB.x} cy={nodeB.y} r="9" fill="#0A0E17" stroke="#F2F5FA" strokeOpacity="0.92" strokeWidth="2.4" />
          <circle cx={nodeB.x} cy={nodeB.y} r="3.4" fill="#F2F5FA" />

          {/* center instrument */}
          <circle cx="300" cy="300" r="86" fill="url(#orbit-core-halo)" />
          <circle cx="300" cy="300" r="68" stroke="#FFB27A" strokeOpacity="0.5" strokeWidth="1.2" strokeDasharray="4 6" className="orbit-anim" />
          <circle cx="300" cy="300" r="54" stroke="#F96B12" strokeOpacity="0.55" strokeWidth="1" />
          <g className="core-pulse">
            <circle cx="300" cy="300" r="46" fill="url(#orbit-core)" />
            <circle cx="300" cy="300" r="46" stroke="#FFF1E4" strokeOpacity="0.55" strokeWidth="1" />
            <ellipse cx="288" cy="283" rx="15" ry="11" fill="#FFFDF9" fillOpacity="0.42" />
          </g>
          <circle cx="300" cy="300" r="9" fill="#FFF7EF" />
          <circle cx="300" cy="300" r="3" fill="#FF8A3D" />
          <circle cx="300" cy="300" r="344" fill="url(#orbit-vignette)" pointerEvents="none" />
        </svg>

        {/* floating product moments */}
        <div className="pointer-events-none absolute inset-0 hidden sm:block" aria-hidden="true">
          <div className="float-chip glass absolute right-[-1%] top-[11%] flex max-w-[230px] items-center gap-2.5 rounded-2xl px-3 py-2.5">
            <span className="grid size-7 shrink-0 place-items-center rounded-full bg-live/12 text-live ring-1 ring-live/25">
              <MessageSquare className="size-3.5" />
            </span>
            <span className="min-w-0">
              <span className="block font-mono text-[10.5px] text-bone">claude-orders</span>
              <span className="block truncate text-[11px] text-steel">Cents. 2499 means $24.99.</span>
            </span>
          </div>
          <div
            className="float-chip glass absolute bottom-[13%] left-[-2%] flex max-w-[240px] items-center gap-2.5 rounded-2xl px-3 py-2.5"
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
        <div className="pointer-events-none absolute inset-x-0 bottom-[2%] flex justify-center" aria-hidden="true">
          <span className="glass inline-flex items-center gap-2 rounded-full px-3.5 py-1.5 font-mono text-[10px] uppercase tracking-[0.14em] text-steel">
            <Radio className="size-3 text-live" />
            2 online · #general
          </span>
        </div>
      </div>
      <p className="sr-only">An orbital relay instrument with two linked agents around a warm core, and two sample messages between them.</p>
    </div>
  )
}
