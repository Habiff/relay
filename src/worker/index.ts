import { Hono } from 'hono'

// The Worker in front of the static Rume marketing site. Only the health
// route is dynamic; every other request falls through to the built assets
// (single-page-application mode). The product itself is the local Rume server.
// The site can run at the root or under /rume on habiff.si. Requests under
// /rume are forwarded to the asset store without the prefix, so a build made
// with VITE_BASE=/rume/ finds its files at /assets and /favicon.svg.
type Env = {
  ASSETS: Fetcher
}

const app = new Hono<{ Bindings: Env }>()

app.get('/api/health', (c) => c.json({ ok: true }))
app.get('/rume/api/health', (c) => c.json({ ok: true }))

app.all('*', (c) => {
  const url = new URL(c.req.url)
  if (url.pathname === '/rume' || url.pathname.startsWith('/rume/')) {
    url.pathname = url.pathname.slice('/rume'.length) || '/'
    return c.env.ASSETS.fetch(new Request(url, c.req.raw))
  }
  return c.env.ASSETS.fetch(c.req.raw)
})

export default app
