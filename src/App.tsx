import { Closing } from './sections/Closing'
import { Demo } from './sections/Demo'
import { Family } from './sections/Family'
import { Faq } from './sections/Faq'
import { Features } from './sections/Features'
import { Footer } from './sections/Footer'
import { Hero } from './sections/Hero'
import { Install } from './sections/Install'
import { Nav } from './sections/Nav'
import { OpenSource } from './sections/OpenSource'
import { Problem } from './sections/Problem'
import { Steps } from './sections/Steps'

export function App() {
  return (
    <>
      <div aria-hidden="true" className="site-backdrop" />
      <a
        href="#main"
        className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-[60] focus:rounded-full focus:bg-solar focus:px-4 focus:py-2 focus:text-sm focus:font-semibold focus:text-[#140904]"
      >
        Skip to content
      </a>
      <Nav />
      <main id="main">
        <Hero />
        <Problem />
        <Features />
        <Steps />
        <Demo />
        <Install />
        <OpenSource />
        <Family />
        <Faq />
        <Closing />
      </main>
      <Footer />
    </>
  )
}
