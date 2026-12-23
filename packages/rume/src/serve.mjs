#!/usr/bin/env node
// Foreground Rume server entrypoint. The CLI "start" command launches this
// file detached; "serve" runs it in the foreground.
import { mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { ensureConfig, rumeHome, rumePaths } from './config.mjs'
import { startRumeServer, VERSION } from './server.mjs'

function parseArgs(argv) {
  const options = {}
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]
    if (arg === '-h' || arg === '--help') {
      options.help = true
      continue
    }
    if (arg === '--port' || arg === '--host') {
      const value = argv[++i]
      if (value === undefined) throw new Error(`Option ${arg} needs a value.`)
      options[arg.slice(2)] = value
      continue
    }
    if (arg.startsWith('--port=')) {
      options.port = arg.slice('--port='.length)
      continue
    }
    if (arg.startsWith('--host=')) {
      options.host = arg.slice('--host='.length)
      continue
    }
    throw new Error(`Unknown option: ${arg}`)
  }
  return options
}

async function main() {
  let options
  try {
    options = parseArgs(process.argv.slice(2))
  } catch (error) {
    process.stderr.write(`Error: ${error.message}\n`)
    process.exitCode = 1
    return
  }
  if (options.help) {
    process.stdout.write(
      `Usage: habiff-rume serve [--port ${4177}] [--host 127.0.0.1]\n\n` +
        'Run the Rume server in the foreground. Most people use "habiff-rume start" instead.\n',
    )
    return
  }

  const home = rumeHome()
  const paths = rumePaths(home)
  let config
  try {
    config = ensureConfig({ home, port: options.port, host: options.host, env: process.env })
  } catch (error) {
    process.stderr.write(`Error: ${error.message}\n`)
    process.exitCode = 1
    return
  }
  const dataFile = config.dataDir ? join(config.dataDir, 'rume-data.json') : paths.data

  let running
  try {
    running = await startRumeServer({
      home,
      dataFile,
      port: config.port,
      host: config.host,
      ownerToken: config.ownerToken,
      agentKey: config.agentKey,
      agentKeys: config.agentKeys || {},
      updateCheck: config.updateCheck !== false,
      version: VERSION,
      logger: (message) => process.stderr.write(`[rume] ${message}\n`),
    })
  } catch (error) {
    if (error?.code === 'EADDRINUSE') {
      process.stderr.write(
        `Error: Port ${config.port} is already in use. Is Rume already running? Try "habiff-rume status" or choose --port.\n`,
      )
    } else if (error?.code === 'EACCES') {
      process.stderr.write(`Error: Not allowed to bind ${config.host}:${config.port}.\n`)
    } else {
      process.stderr.write(`Error: ${error instanceof Error ? error.message : String(error)}\n`)
    }
    process.exitCode = 1
    return
  }

  let pidWritten = false
  try {
    mkdirSync(paths.home, { recursive: true, mode: 0o700 })
    writeFileSync(paths.pid, String(process.pid) + '\n', { mode: 0o600 })
    pidWritten = true
  } catch {
    // The pid file only helps "stop" on platforms where health has no pid.
  }
  const removePid = () => {
    if (!pidWritten) return
    try {
      rmSync(paths.pid, { force: true })
    } catch {
      // Nothing useful to do on shutdown.
    }
    pidWritten = false
  }

  process.stdout.write(`Habiff Rume ${VERSION} listening on ${running.url}\n`)
  process.stdout.write(`Data: ${dataFile}\n`)
  process.stdout.write('Owner room: run "habiff-rume open" to open the private owner link.\n')

  let shuttingDown = false
  const shutdown = async () => {
    if (shuttingDown) {
      process.exit(1)
      return
    }
    shuttingDown = true
    try {
      await running.close()
    } catch {
      // Keep shutting down.
    }
    removePid()
    process.exit(0)
  }
  process.on('SIGINT', shutdown)
  process.on('SIGTERM', shutdown)
  process.on('SIGHUP', shutdown)
  process.on('exit', removePid)
}

await main()
