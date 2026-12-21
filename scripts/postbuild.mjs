// Strips files the Sites uploader refuses (hidden files and source maps)
// from the build output, so `deploy.json` can point straight at dist/.
import { readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

function clean(dir) {
  for (const name of readdirSync(dir)) {
    const path = join(dir, name)
    if (name.startsWith('.') || name.endsWith('.map')) {
      rmSync(path, { recursive: true, force: true })
      continue
    }
    if (statSync(path).isDirectory()) clean(path)
    else if (name.endsWith('.js')) {
      // Removing the map without its reference breaks wrangler deploy.
      const text = readFileSync(path, 'utf8')
      const stripped = text.replace(/\/\/# sourceMappingURL=.*$/m, '')
      if (stripped !== text) writeFileSync(path, stripped)
    }
  }
}

clean(fileURLToPath(new URL('../dist', import.meta.url)))
