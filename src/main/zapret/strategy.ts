import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { basename, isAbsolute, join } from 'node:path'
import type { GameFilter, StrategyInfo } from '@shared/types'

export interface ParsedStrategy {
  file: string
  label: string
  valid: boolean
  args: string[]
  methods: string
  error?: string
}

const KNOWN_METHODS = [
  'fake',
  'fakedsplit',
  'fakeddisorder',
  'multisplit',
  'multidisorder',
  'split',
  'disorder',
  'hostfakesplit',
  'syndata'
]

/** zapret 1.x ships winws.exe, zapret2 (2.0.0+) ships winws2.exe. */
export const ZAPRET_BINARIES = ['winws2.exe', 'winws.exe'] as const
export type ZapretBinary = (typeof ZAPRET_BINARIES)[number]

export function detectZapretBinary(binDir: string): ZapretBinary | null {
  for (const name of ZAPRET_BINARIES) {
    if (existsSync(join(binDir, name))) return name
  }
  return null
}

export interface YoutubeWsConfig {
  /** Global arguments added right after --wf-udp-out. */
  options: string
  /** Separate profile inserted before the strategy profiles. */
  profile: string
}

/** Mode -> ClientHello actions, copied from service.bat :youtube_ws_status. */
const YOUTUBE_WS_MODES: Record<string, { actions: string; extra?: string }> = {
  'ws-fake': {
    actions:
      '--lua-desync=fake:blob=gz:tcp_seq=-10000:tcp_ack=-66000:ip_id=zero:repeats=5 ' +
      '--lua-desync=multidisorder:pos=1,midsld:ip_id=zero',
    extra: '--blob=gz:0x00000000'
  },
  'ws-disorder': {
    actions: '--lua-desync=multidisorder:pos=1,midsld-1:ip_id=zero'
  },
  'ws-disorder2': {
    actions: '--lua-desync=multidisorder:pos=1,sld+2,midsld+2,endhost-3:ip_id=zero'
  }
}

/**
 * zapret2 adds a separate YouTube WS profile (googlevideo wssize). It is stored
 * in utils/youtube_ws.enabled, defaults to ws-disorder when the file is absent
 * and is disabled for unknown modes, exactly like service.bat does.
 */
export function readYoutubeWsConfig(rootDir: string): YoutubeWsConfig {
  const flag = join(rootDir, 'utils', 'youtube_ws.enabled')
  // No file: service.bat creates it with ws-disorder. A present but unreadable
  // or malformed file makes service.bat fall back to disabled.
  let mode = 'ws-disorder'
  if (existsSync(flag)) {
    try {
      const raw = readFileSync(flag, 'utf8')
      const match = raw.match(/^\s*mode=([a-z][a-z0-9-]*)\s*$/im)
      mode = match ? match[1].toLowerCase() : 'disabled'
    } catch {
      mode = 'disabled'
    }
  }
  const selected = YOUTUBE_WS_MODES[mode]
  if (!selected) return { options: '', profile: '' }

  const options =
    '--wf-tcp-empty=1 --ipcache-hostname=1 ' +
    '--lua-init=@"..\\lua\\wssize-compensate.lua" --lua-init=@"..\\lua\\wssize-retry.lua"' +
    (selected.extra ? ` ${selected.extra}` : '')
  const profile =
    '--name=GooglevideoWS --filter-tcp=443 --hostlist-domains=googlevideo.com ' +
    '--payload=all --in-range=-s1 --lua-desync=wssize_first_retry ' +
    '--lua-desync=wssize_compensate --in-range=x --lua-desync=wssize:wsize=1:scale=1 ' +
    `--payload=tls_client_hello ${selected.actions} --new`
  return { options, profile }
}

function naturalCompare(a: string, b: string): number {
  const key = (value: string): string => value.replace(/(\d+)/g, (digits) => digits.padStart(8, '0'))
  return key(a).localeCompare(key(b), 'ru')
}

export function strategyLabel(file: string): string {
  const name = basename(file, '.bat')
  const stripped = name.replace(/^general\s*/i, '').replace(/^[\s(]+|[\s)]+$/g, '')
  if (!stripped) return 'Базовая'
  return stripped.toUpperCase()
}

export function computeGameFilterArgs(filter: GameFilter): { tcp: string; udp: string } {
  const { mode, tcpRange, udpRange } = filter
  return {
    tcp: mode === 'all' || mode === 'tcp' ? tcpRange : '12',
    udp: mode === 'all' || mode === 'udp' ? udpRange : '12'
  }
}

export function validatePortRanges(input: string): string | null {
  const value = input.replace(/\s+/g, '')
  if (!value) return null
  for (const item of value.split(',')) {
    const match = item.match(/^([1-9]\d*)(?:-([1-9]\d*))?$/)
    if (!match) return null
    const start = Number(match[1])
    const end = Number(match[2] ?? match[1])
    if (start > 65535 || end > 65535 || start > end) return null
  }
  return value
}

/** Joins misused caret continuations and extracts everything after winws[2].exe. */
function extractCommandLine(raw: string): string | null {
  const text = raw.replace(/\r\n/g, '\n').replace(/\r/g, '\n')
  const logical: string[] = []
  let pending = ''
  for (const line of text.split('\n')) {
    const trimmedRight = line.replace(/\s+$/, '')
    // zapret 2.0.0 puts empty lines between caret continuations. cmd.exe keeps
    // the continuation alive across them, so they must not end the command.
    if (pending && trimmedRight === '') continue
    if (/\^\s*$/.test(trimmedRight)) {
      pending += `${trimmedRight.replace(/\s*\^\s*$/, '')} `
      continue
    }
    logical.push(pending + line)
    pending = ''
  }
  if (pending) logical.push(pending)

  for (const line of logical) {
    const match = /winws2?\.exe/i.exec(line)
    if (!match) continue
    const after = line.slice(match.index + match[0].length)
    const rest = after.replace(/^"?/, '').trim()
    if (rest) return rest
  }
  return null
}

function tokenize(input: string): string[] {
  const tokens: string[] = []
  let current = ''
  let quoted = false
  for (let i = 0; i < input.length; i += 1) {
    const char = input[i]
    if (char === '"') {
      quoted = !quoted
      continue
    }
    if (!quoted && /\s/.test(char)) {
      if (current) {
        tokens.push(current)
        current = ''
      }
      continue
    }
    current += char
  }
  if (current) tokens.push(current)
  return tokens
}

function expandVariables(
  input: string,
  context: {
    binDir: string
    listsDir: string
    luaDir: string
    rootDir: string
    game: { tcp: string; udp: string }
    youtube: YoutubeWsConfig
  }
): { value: string; unknown: string[] } {
  const unknown: string[] = []
  const withTrailingSlash = (path: string): string => (path.endsWith('\\') ? path : `${path}\\`)
  const value = input.replace(/%([^%]+)%/g, (whole, name: string) => {
    switch (name.toUpperCase()) {
      case 'BIN':
        return withTrailingSlash(context.binDir)
      case 'LISTS':
        return withTrailingSlash(context.listsDir)
      case 'LUA':
        return withTrailingSlash(context.luaDir)
      case 'GAMEFILTERTCP':
        return context.game.tcp
      case 'GAMEFILTERUDP':
        return context.game.udp
      case 'YOUTUBEWSOPTIONS':
        return context.youtube.options
      case 'YOUTUBEWSPROFILE':
        return context.youtube.profile
      case '~DP0':
        return withTrailingSlash(context.rootDir)
      default:
        unknown.push(name)
        return whole
    }
  })
  return { value, unknown }
}

function resolvePathToken(token: string, rootDir: string): string {
  const eq = token.indexOf('=')
  const prefix = eq >= 0 ? token.slice(0, eq + 1) : ''
  const value = eq >= 0 ? token.slice(eq + 1) : token
  if (!value || isAbsolute(value) || /^[a-z]+:\/\//i.test(value)) return token
  if (!/\.(bin|txt)$/i.test(value)) return token
  return `${prefix}${join(rootDir, value)}`
}

function describeMethods(args: string[]): string {
  const found = new Set<string>()
  const add = (value: string): void => {
    const name = value.trim().toLowerCase()
    if (name && !found.has(name)) found.add(name)
  }
  for (const arg of args) {
    const legacy = arg.match(/^--dpi-desync=(.+)$/i)
    if (legacy) {
      for (const part of legacy[1].split(',')) add(part)
      continue
    }
    const lua = arg.match(/^--lua-desync=([^:]+)/i)
    if (lua) {
      const name = lua[1].trim().toLowerCase()
      // wssize_* comes from the separate YouTube WS profile and is common to
      // every strategy, so it would only add noise to the method summary.
      if (name && !name.startsWith('wssize')) add(name)
    }
  }
  if (found.size === 0) return '—'
  return Array.from(found)
    .sort((a, b) => {
      const ia = KNOWN_METHODS.indexOf(a)
      const ib = KNOWN_METHODS.indexOf(b)
      if (ia === -1 && ib === -1) return a.localeCompare(b)
      if (ia === -1) return 1
      if (ib === -1) return -1
      return ia - ib
    })
    .join(' · ')
}

export function parseStrategy(
  rootDir: string,
  file: string,
  gameFilter: GameFilter
): ParsedStrategy {
  const result: ParsedStrategy = {
    file,
    label: strategyLabel(file),
    valid: false,
    args: [],
    methods: '—'
  }

  const batPath = join(rootDir, file)
  if (!existsSync(batPath)) {
    result.error = 'Файл стратегии не найден'
    return result
  }

  let raw: string
  try {
    raw = readFileSync(batPath, 'utf8')
  } catch (error) {
    result.error = `Не удалось прочитать: ${String(error)}`
    return result
  }

  const commandLine = extractCommandLine(raw)
  if (!commandLine) {
    result.error = 'В стратегии нет запуска winws или winws2'
    return result
  }

  const binDir = join(rootDir, 'bin')
  const listsDir = join(rootDir, 'lists')
  const luaDir = join(rootDir, 'lua')
  const expanded = expandVariables(commandLine, {
    binDir,
    listsDir,
    luaDir,
    rootDir,
    game: computeGameFilterArgs(gameFilter),
    youtube: readYoutubeWsConfig(rootDir)
  })
  if (expanded.unknown.length > 0) {
    result.error = `Неизвестные переменные: ${expanded.unknown.join(', ')}`
    return result
  }

  const tokens = tokenize(expanded.value)
    .map((token) => resolvePathToken(token, rootDir))
    .filter((token) => token.length > 0)

  if (!tokens.some((token) => /^--filter-/.test(token))) {
    result.error = 'Не найдены параметры фильтра'
    return result
  }
  // zapret 1.x uses --dpi-desync, zapret2 (winws2) uses Lua desync functions.
  if (
    !tokens.some((token) => /^--dpi-desync=/.test(token)) &&
    !tokens.some((token) => /^--lua-desync=/.test(token))
  ) {
    result.error = 'Не найдены параметры desync'
    return result
  }
  if (!detectZapretBinary(binDir)) {
    result.error = 'winws2.exe / winws.exe не найден'
    return result
  }

  result.args = tokens
  result.methods = describeMethods(tokens)
  result.valid = true
  return result
}

export function listStrategyFiles(rootDir: string): string[] {
  if (!existsSync(rootDir)) return []
  return readdirSync(rootDir)
    .filter((name) => /\.bat$/i.test(name) && !/^service/i.test(name))
    .sort(naturalCompare)
}

export function listStrategies(rootDir: string, gameFilter: GameFilter): StrategyInfo[] {
  return listStrategyFiles(rootDir).map((file) => {
    const parsed = parseStrategy(rootDir, file, gameFilter)
    return {
      file,
      label: parsed.label,
      valid: parsed.valid,
      methods: parsed.methods
    }
  })
}
