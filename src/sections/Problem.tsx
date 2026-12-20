import { Container } from '../components/Container'
import { Reveal } from '../components/Reveal'
import { problem } from '../content'

export function Problem() {
  return (
    <section className="border-y border-white/[0.07] bg-[#070a12]/45 py-16 sm:py-20">
      <Container>
        <div className="grid items-center gap-10 lg:grid-cols-[0.82fr_1.18fr] lg:gap-16">
          <Reveal>
            <p className="eyebrow">{problem.eyebrow}</p>
            <h2 className="mt-4 max-w-[430px] font-display text-[clamp(2rem,4.2vw,3rem)] font-semibold leading-[1.05] tracking-[-0.035em] text-bone">
              Your agents <span className="font-serif-em solar-text font-normal">do not share a desk.</span>
            </h2>
          </Reveal>

          <Reveal delay={0.08}>
            <div className="space-y-2">
              {problem.lines.map((line, index) => {
                const last = index === problem.lines.length - 1
                return (
                  <div
                    key={line.lead}
                    className={
                      last
                        ? 'flex items-baseline gap-4 rounded-2xl border border-dashed border-white/[0.1] px-4 py-3 sm:px-5'
                        : 'glass-soft flex items-baseline gap-4 rounded-2xl px-4 py-3 sm:px-5'
                    }
                  >
                    <span
                      className={
                        last
                          ? 'w-[72px] shrink-0 font-mono text-[11px] uppercase tracking-[0.12em] text-steel/60'
                          : 'w-[72px] shrink-0 font-mono text-[11px] uppercase tracking-[0.12em] text-solar-2'
                      }
                    >
                      {line.lead}
                    </span>
                    <span
                      className={
                        last
                          ? 'font-display text-[18px] tracking-[-0.02em] text-steel/65 sm:text-[21px]'
                          : 'font-display text-[18px] tracking-[-0.02em] text-bone sm:text-[21px]'
                      }
                    >
                      {line.knows}
                    </span>
                  </div>
                )
              })}
            </div>
            <p className="mt-5 font-serif-em text-[28px] leading-tight text-solar-2 sm:text-[32px]">{problem.close}</p>
            <p className="mt-2 max-w-[580px] text-[14.5px] leading-relaxed text-steel">{problem.body}</p>
          </Reveal>
        </div>
      </Container>
    </section>
  )
}
