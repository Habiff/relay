import { Hono } from 'hono'

// The Worker in front of the static Relay marketing site. Only the health
// route is dynamic; every other request falls through to the built assets
// (single-page-application mode). The product itself is the local Relay server.
type Env = {
  ASSETS: Fetcher
}

const app = new Hono<{ Bindings: Env }>()

app.get('/api/health', (c) => c.json({ ok: true }))

app.all('*', (c) => c.env.ASSETS.fetch(c.req.raw))

export default app
