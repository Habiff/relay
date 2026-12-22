// Detect installed MCP client apps and add Rume to their configs.
// Zero runtime dependencies. Shared by the CLI setup command and the owner room.
import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const DEFAULT_BIN = join(dirname(fileURLToPath(import.meta.url)), '..', 'bin', 'habiff-rume.mjs')

export function mcpClientArgs(name) {
  return ['mcp', '--name', name, '--project', 'Habiff', '--task', 'General work']
}

export function resolveMcpInvocation(args, { env = process.env, nodePath = process.execPath, binPath = DEFAULT_BIN } = {}) {
  const configured = env.HABIFF_RUME_LAUNCHER
  const launcher = configured && existsSync(configured) ? configured : ''
  if (!launcher) return { command: nodePath, args: [binPath, ...args] }
  if (process.platform === 'win32' && /\.(cmd|bat)$/i.test(launcher)) {
    return { command: env.ComSpec || 'cmd.exe', args: ['/d', '/c', launcher, ...args] }
  }
  return { command: launcher, args: [...args] }
}

function fileContains(path, needle) {
  try {
    return readFileSync(path, 'utf8').includes(needle)
  } catch {
    return false
  }
}

function mergeJsonMcp(path, entry) {
  let data = {}
  if (existsSync(path)) {
    data = JSON.parse(readFileSync(path, 'utf8'))
    writeFileSync(`${path}.bak-rume`, JSON.stringify(data, null, 2) + '\n')
  }
  data.mcpServers = { ...(data.mcpServers || {}), 'habiff-rume': entry }
  mkdirSync(dirname(path), { recursive: true })
  writeFileSync(path, JSON.stringify(data, null, 2) + '\n')
}

function clientTargets(home) {
  return [
    {
      id: 'claude',
      label: 'Claude Code',
      name: 'claude-main',
      config: join(home, '.claude.json'),
      marker: join(home, '.claude'),
      cli: 'claude',
    },
    {
      id: 'codex',
      label: 'Codex',
      name: 'codex-main',
      config: join(home, '.codex', 'config.toml'),
      cli: 'codex',
    },
    {
      id: 'gemini',
      label: 'Gemini CLI',
      name: 'gemini-main',
      config: join(home, '.gemini', 'settings.json'),
      json: true,
    },
    {
      id: 'cursor',
      label: 'Cursor',
      name: 'cursor-main',
      config: join(home, '.cursor', 'mcp.json'),
      json: true,
    },
  ]
}

export function detectAgents({ home = homedir() } = {}) {
  return clientTargets(home).map((agent) => ({
    ...agent,
    detected: existsSync(agent.marker || dirname(agent.config)) || existsSync(agent.config),
    connected: fileContains(agent.config, 'habiff-rume'),
  }))
}

export function connectAgent(agent, { env = process.env, nodePath = process.execPath, binPath = DEFAULT_BIN } = {}) {
  const args = mcpClientArgs(agent.name)
  const invocation = resolveMcpInvocation(args, { env, nodePath, binPath })
  if (agent.json) {
    mergeJsonMcp(agent.config, invocation)
    return true
  }
  const result = spawnSync(agent.cli, ['mcp', 'add', 'habiff-rume', '--', invocation.command, ...invocation.args], {
    encoding: 'utf8',
    windowsHide: true,
    timeout: 30000,
  })
  return result.status === 0
}
