import { FamilyRail } from './chassis/FamilyRail'
import { HabiffFooter } from './chassis/HabiffFooter'
import { HabiffHeader } from './chassis/HabiffHeader'
import { Demo } from './sections/Demo'
import { Faq } from './sections/Faq'
import { Hero } from './sections/Hero'
import { Install } from './sections/Install'
import { Limits } from './sections/Limits'
import { Overview } from './sections/Overview'
import { Steps } from './sections/Steps'
import { SmokeField } from './components/SmokeField'

// Story: what Rume is and who it is for, how it works, a demo, how to install,
// its limits, and questions. Header, footer, and the product rail are the
// shared habiff.si chassis.
export function App() {
  return (
    <>
      <div aria-hidden="true" className="site-backdrop" />
      <SmokeField />
      <a
        href="#main"
        className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-[60] focus:rounded-full focus:bg-[var(--accent)] focus:px-4 focus:py-2 focus:text-sm focus:font-semibold focus:text-[#06080d]"
      >
        Skip to content
      </a>
      <HabiffHeader />
      <main id="main" className="relative z-[1]">
        <Hero />
        <Overview />
        <Steps />
        <Demo />
        <Install />
        <Limits />
        <Faq />
      </main>
      <HabiffFooter />
      <FamilyRail />
    </>
  )
}
