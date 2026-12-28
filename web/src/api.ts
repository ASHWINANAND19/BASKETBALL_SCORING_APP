import type { FoulKind, GameEvent, GameState, Clock, Rules, Side } from './game/rules'

export type { Clock, FoulKind, Side }
export type Role = 'owner' | 'manager' | 'scorer' | null

export interface User {
  id: string
  name: string
  email: string | null
  username: string | null
}
export interface Player {
  id: string
  name: string
  number: string | null
  claimed: boolean
  is_me: boolean
  claim_code: string | null
}
export interface Team {
  id: string
  name: string
  archived: boolean
  players: Player[]
}
export interface TeamRef {
  id: string | null
  name: string
}
export interface GameSummary {
  id: string
  tournament_id: string | null
  category_id: string | null
  pool_id: string | null
  stage: 'friendly' | 'pool' | 'bracket' | 'third'
  round: number
  position: number
  title: string
  team_a: TeamRef
  team_b: TeamRef
  source_a: Source | null
  source_b: Source | null
  court: { id: string; name: string } | null
  scheduled_at: string | null
  status: 'scheduled' | 'live' | 'finished'
  result_type: 'played' | 'manual' | 'forfeit' | null
  winner: Side | null
  score_a: number
  score_b: number
  clock: Clock | null
  version: number
}
export interface Source {
  kind: 'winner' | 'loser' | 'pool'
  game?: string
  pool?: string
  rank?: number
}
export interface GamePlayer {
  id: string
  side: Side
  name: string
  number: string | null
}
export interface Game extends GameSummary {
  role: 'manage' | 'score' | null
  tournament: { id: string; name: string; league: LeagueRef | null } | null
  category: string | null
  rules: Rules
  state: GameState | null
  started_at: string | null
  finished_at: string | null
  players: GamePlayer[]
  events: GameEvent[]
  rosters?: Record<Side, { id: string; name: string; number: string | null }[]>
  server_time: number
  /** Server time minus this device's time, worked out when the answer arrived. */
  offset: number
}
export interface TableRow {
  rank: number
  team: { id: string; name: string }
  played: number
  won: number
  lost: number
  tied: number
  points_for: number
  points_against: number
  average: number
}
export interface Entry {
  id: string
  team: { id: string; name: string }
  seed: number | null
  pool_id: string | null
  status: 'pending' | 'approved' | 'rejected'
  players: { id: string; name: string; number: string | null }[]
  contact?: string
}
export type Format = 'league' | 'knockout' | 'pools_knockout'
export interface CategoryFields {
  name: string
  format: Format
  pool_count: number
  advance_per_pool: number
  double_round: boolean
  third_place: boolean
}
export interface Category extends CategoryFields {
  id: string
  drawn: boolean
  entries: Entry[]
  pools: { id: string; name: string; rows: TableRow[] }[]
  champion: { id: string; name: string } | null
}
export interface LeagueRef {
  id: string
  slug: string
  name: string
  color: string
  logo: string | null
}
export interface LeagueFields {
  name: string
  slug: string
  description: string
  color: string
  published: boolean
}
export interface LeagueCard extends LeagueRef, LeagueFields {
  role: Role
}
export interface League extends LeagueCard {
  tournaments: TournamentCard[]
}
export interface TeamRanking {
  team: { id: string; name: string }
  tournaments: number
  played: number
  won: number
  tied: number
  lost: number
  average: number
}
export interface Rankings {
  categories: string[]
  teams: TeamRanking[]
  players: Leader[]
}
export interface TournamentFields {
  name: string
  description: string
  location: string
  starts_on: string | null
  ends_on: string | null
  timezone: string
  published: boolean
  name_display: 'full' | 'first' | 'number'
  registration_open: boolean
  rules: Rules
}
export interface Tournament extends TournamentFields {
  id: string
  organizer: string
  role: Role
  league: LeagueRef | null
  courts: { id: string; name: string }[]
  registration_code?: string
  categories: Category[]
  games: GameSummary[]
  clashes: Record<string, ('court' | 'team' | 'order')[]>
}
export interface TournamentCard {
  id: string
  name: string
  location: string
  starts_on: string | null
  ends_on: string | null
  published: boolean
  role: Role
  league: LeagueRef | null
  teams: number
  games: number
  live: number
  finished: number
}
export interface StatLine {
  games: number
  points: number
  ones: number
  twos: number
  free_throws: number
  rebounds: number
  assists: number
  fouls: number
}
export interface Leader extends StatLine {
  id: string
  name: string
  team: { id: string; name: string }
}
export interface Link {
  token: string
  role: 'manager' | 'scorer' | 'court' | 'game'
  court_id: string | null
  game_id: string | null
  created_at: string
}

export class ApiError extends Error {
  status: number
  code: string
  fields: Record<string, string>
  constructor(status: number, code: string, message: string, fields: Record<string, string> = {}) {
    super(message)
    this.status = status
    this.code = code
    this.fields = fields
  }
  /** The request never got an answer, so trying again later makes sense. */
  get offline() {
    return this.status === 0 || (this.status >= 502 && this.code === 'server')
  }
}

/** Scoring links work without an account: the token is remembered per game on this device. */
const tokenKey = (gameId: string) => `scorer:${gameId}`
export const rememberScorer = (gameId: string, token: string) => {
  try {
    localStorage.setItem(tokenKey(gameId), token)
  } catch {
    // Private browsing: scoring still works until the page is closed.
    fallback.set(gameId, token)
  }
}
const fallback = new Map<string, string>()
const scorerToken = (path: string): string | null => {
  const id = /^\/games\/([a-z0-9]+)/.exec(path)?.[1]
  if (!id) return null
  try {
    return localStorage.getItem(tokenKey(id)) ?? fallback.get(id) ?? null
  } catch {
    return fallback.get(id) ?? null
  }
}

export async function api<T>(path: string, method = 'GET', body?: unknown): Promise<T> {
  const headers: Record<string, string> = {}
  if (body !== undefined) headers['Content-Type'] = 'application/json'
  const token = scorerToken(path)
  if (token) headers['X-Scorer-Token'] = token
  let response: Response
  try {
    response = await fetch(`/api${path}`, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(20_000),
    })
  } catch {
    throw new ApiError(0, 'offline', 'No connection. Check the internet and try again.')
  }
  if (response.status === 204) return undefined as T
  const data = await response.json().catch(() => null)
  if (!response.ok) {
    const e = data?.error
    throw new ApiError(
      response.status,
      e?.code ?? 'server',
      e?.message ?? 'Something went wrong on our side. Please try again.',
      e?.fields,
    )
  }
  return stamped(data) as T
}

/** Notes how far this device's clock is from the server's, which every game clock needs. */
export function stamped<T>(data: T): T {
  if (data && typeof data === 'object' && 'server_time' in data)
    return { ...data, offset: (data.server_time as number) - Date.now() }
  return data
}

export const scoringLink = (gameId: string): string | null => scorerToken(`/games/${gameId}`)

export const post = <T>(path: string, body: unknown = {}) => api<T>(path, 'POST', body)
export const put = <T>(path: string, body: unknown) => api<T>(path, 'PUT', body)
export const patch = <T>(path: string, body: unknown) => api<T>(path, 'PATCH', body)
export const del = (path: string) => api<void>(path, 'DELETE')
