/**
 * Game rules for the scorer's screen: a list of events in, the state of the game out.
 * server/app/services/rules.py is the same logic and has the final say. Both are run
 * against shared/game-cases.json, so change them together.
 */

export type Side = 'A' | 'B'
export type FoulKind = 'personal' | 'technical' | 'unsportsmanlike' | 'disqualifying'

export interface Rules {
  minutes: number
  target_score: number
  win_by: number
  score_cap: number
  overtime: 'first_to' | 'timed' | 'none'
  overtime_points: number
  overtime_minutes: number
  shot_clock: number
  timeouts: number
  bonus_fouls: number
  double_bonus_fouls: number
  max_player_fouls: number
  roster_min: number
  roster_max: number
  track_rebounds: boolean
  track_assists: boolean
}

export const FIBA: Rules = {
  minutes: 10,
  target_score: 21,
  win_by: 1,
  score_cap: 0,
  overtime: 'first_to',
  overtime_points: 2,
  overtime_minutes: 3,
  shot_clock: 12,
  timeouts: 1,
  bonus_fouls: 7,
  double_bonus_fouls: 10,
  max_player_fouls: 0,
  roster_min: 3,
  roster_max: 4,
  track_rebounds: true,
  track_assists: true,
}

export type EventType =
  | 'point'
  | 'rebound'
  | 'assist'
  | 'foul'
  | 'timeout'
  | 'clock_start'
  | 'clock_stop'
  | 'clock_set'
  | 'period_end'
  | 'overtime_start'
  | 'void'
  | 'restore'

export interface GameEvent {
  id: string
  type: EventType
  /** Epoch milliseconds, in server time. */
  at: number
  side?: Side
  player?: string
  value?: 1 | 2
  free?: boolean
  kind?: FoulKind
  remaining_ms?: number
  target?: string
}

export interface TeamState {
  score: number
  fouls: number
  timeouts: number
  overtime_points: number
}

export interface PlayerLine {
  points: number
  ones: number
  twos: number
  free_throws: number
  rebounds: number
  assists: number
  fouls: number
  unsportsmanlike: number
  out: boolean
}

export interface Clock {
  remaining_ms: number
  running_since: number | null
}

export interface GameState {
  phase: 'regular' | 'overtime'
  period: number
  A: TeamState
  B: TeamState
  players: Record<string, PlayerLine>
  clock: Clock
  period_over: boolean
  needs: null | 'overtime' | 'finish'
  winner: Side | null
  decided_by: null | 'target' | 'time' | 'overtime'
  award: null | { free_throws: number; possession: boolean; to: Side }
}

export type Roster = Record<string, Side>

export class RuleError extends Error {
  code: string
  constructor(code: string, message: string) {
    super(message)
    this.code = code
  }
}

const FOUL_WEIGHT: Record<FoulKind, number> = {
  personal: 1,
  technical: 1,
  unsportsmanlike: 2,
  disqualifying: 2,
}

const teamState = (): TeamState => ({ score: 0, fouls: 0, timeouts: 0, overtime_points: 0 })

const playerLine = (): PlayerLine => ({
  points: 0,
  ones: 0,
  twos: 0,
  free_throws: 0,
  rebounds: 0,
  assists: 0,
  fouls: 0,
  unsportsmanlike: 0,
  out: false,
})

export function initialState(rules: Rules, roster: Roster): GameState {
  return {
    phase: 'regular',
    period: 1,
    A: teamState(),
    B: teamState(),
    players: Object.fromEntries(Object.keys(roster).map((p) => [p, playerLine()])),
    clock: { remaining_ms: rules.minutes * 60_000, running_since: null },
    period_over: false,
    needs: null,
    winner: null,
    decided_by: null,
    award: null,
  }
}

/** True when the current period is played without a game clock. */
export const untimed = (rules: Rules, s: Pick<GameState, 'phase'>): boolean =>
  !rules.minutes || (s.phase === 'overtime' && rules.overtime === 'first_to')

function decide(rules: Rules, s: GameState): void {
  const a = s.A.score
  const b = s.B.score
  const lead: Side | null = a > b ? 'A' : b > a ? 'B' : null
  s.needs = null
  s.winner = null
  s.decided_by = null
  const finish = (winner: Side | null, why: NonNullable<GameState['decided_by']>) => {
    s.needs = 'finish'
    s.winner = winner
    s.decided_by = why
  }

  if (s.phase === 'overtime' && rules.overtime === 'first_to') {
    if (s.A.overtime_points >= rules.overtime_points) finish('A', 'overtime')
    else if (s.B.overtime_points >= rules.overtime_points) finish('B', 'overtime')
    return
  }
  if (s.phase === 'regular' && rules.target_score && lead) {
    const top = Math.max(a, b)
    const capped = rules.score_cap > 0 && top >= rules.score_cap
    if (capped || (top >= rules.target_score && Math.abs(a - b) >= rules.win_by)) {
      finish(lead, 'target')
      return
    }
  }
  if (s.period_over) {
    if (lead) finish(lead, s.phase === 'regular' ? 'time' : 'overtime')
    else if (rules.overtime === 'none') finish(null, 'time')
    else s.needs = 'overtime'
  }
}

function award(rules: Rules, teamFouls: number, kind: FoulKind, sentOff: boolean) {
  if (kind === 'technical') return { free_throws: 1, possession: false }
  if (kind !== 'personal') return { free_throws: 2, possession: sentOff }
  if (rules.double_bonus_fouls && teamFouls >= rules.double_bonus_fouls)
    return { free_throws: 2, possession: true }
  if (rules.bonus_fouls && teamFouls >= rules.bonus_fouls) return { free_throws: 2, possession: false }
  return null
}

export function remainingMs(clock: Clock, now: number): number {
  if (clock.running_since === null) return clock.remaining_ms
  return Math.max(0, clock.remaining_ms - Math.max(0, now - clock.running_since))
}

function stop(s: GameState, at: number): void {
  s.clock = { remaining_ms: remainingMs(s.clock, at), running_since: null }
}

function apply(rules: Rules, roster: Roster, s: GameState, e: GameEvent): void {
  // After the horn a late basket or a clock correction may still come in.
  if (s.needs === 'finish' && !s.period_over)
    throw new RuleError('game_decided', 'The game is decided. Finish it, or undo the last action.')

  switch (e.type) {
    case 'point':
    case 'rebound':
    case 'assist':
    case 'foul':
    case 'timeout': {
      if (e.side !== 'A' && e.side !== 'B') throw new RuleError('bad_side', 'Choose a team.')
      if (e.player !== undefined && roster[e.player] !== e.side)
        throw new RuleError('bad_player', 'That player is not on this team.')
      const team = s[e.side]
      const line = e.player !== undefined ? s.players[e.player] : undefined
      if (line?.out) throw new RuleError('player_out', 'That player is out of the game.')

      if (e.type === 'point') {
        const value = e.value
        if ((value !== 1 && value !== 2) || (e.free && value !== 1))
          throw new RuleError('bad_value', 'A basket is worth 1 or 2 points.')
        team.score += value
        if (s.phase === 'overtime') team.overtime_points += value
        if (line) {
          line.points += value
          line[e.free ? 'free_throws' : value === 1 ? 'ones' : 'twos'] += 1
        }
      } else if (e.type === 'rebound' || e.type === 'assist') {
        if (!line) throw new RuleError('player_needed', 'Choose a player.')
        line[e.type === 'rebound' ? 'rebounds' : 'assists'] += 1
      } else if (e.type === 'foul') {
        if (!e.kind || !(e.kind in FOUL_WEIGHT)) throw new RuleError('bad_foul', 'That foul is not known.')
        team.fouls += FOUL_WEIGHT[e.kind]
        if (line) {
          line.fouls += 1
          if (e.kind === 'unsportsmanlike') line.unsportsmanlike += 1
          if (
            e.kind === 'disqualifying' ||
            line.unsportsmanlike >= 2 ||
            (rules.max_player_fouls > 0 && line.fouls >= rules.max_player_fouls)
          )
            line.out = true
        }
        const sentOff = e.kind === 'disqualifying' || (line?.unsportsmanlike ?? 0) >= 2
        const given = award(rules, team.fouls, e.kind, sentOff)
        s.award = given && { ...given, to: e.side === 'A' ? 'B' : 'A' }
      } else {
        if (team.timeouts >= rules.timeouts)
          throw new RuleError('no_timeouts', 'That team has no time-outs left.')
        team.timeouts += 1
        stop(s, e.at)
      }
      // The award stays on screen while the free throws are taken.
      if (e.type !== 'foul' && !(e.type === 'point' && e.free)) s.award = null
      break
    }
    case 'clock_start':
      if (untimed(rules, s)) throw new RuleError('no_clock', 'There is no clock in this period.')
      if (s.period_over) throw new RuleError('period_over', 'This period is over.')
      if (s.clock.running_since === null) {
        if (s.clock.remaining_ms <= 0) throw new RuleError('no_time', 'There is no time left on the clock.')
        s.clock = { ...s.clock, running_since: e.at }
      }
      break
    case 'clock_stop':
      stop(s, e.at)
      break
    case 'clock_set': {
      const ms = e.remaining_ms
      if (ms === undefined || !Number.isInteger(ms) || ms < 0 || ms > 3_600_000)
        throw new RuleError('bad_clock', 'Enter a valid time.')
      s.clock = { remaining_ms: ms, running_since: s.clock.running_since !== null && ms ? e.at : null }
      if (ms) s.period_over = false
      break
    }
    case 'period_end':
      if (untimed(rules, s)) throw new RuleError('no_clock', 'There is no clock in this period.')
      s.clock = { remaining_ms: 0, running_since: null }
      s.period_over = true
      break
    case 'overtime_start':
      if (s.needs !== 'overtime')
        throw new RuleError('no_overtime', 'Overtime starts only when the time is up and the score is tied.')
      s.phase = 'overtime'
      s.period += 1
      s.period_over = false
      s.clock = {
        remaining_ms: rules.overtime === 'timed' ? rules.overtime_minutes * 60_000 : 0,
        running_since: null,
      }
      break
    default:
      throw new RuleError('unknown_event', 'That action is not known.')
  }

  decide(rules, s)
  if ((s.needs as GameState['needs']) === 'finish') stop(s, e.at)
}

/** Ids of events cancelled by undo and not brought back by redo. */
export function voided(events: GameEvent[]): Set<string> {
  const gone = new Set<string>()
  const known = new Set<string>()
  for (const e of events) {
    if (e.type === 'void' || e.type === 'restore') {
      if (!e.target || !known.has(e.target)) throw new RuleError('bad_target', 'There is nothing to undo.')
      if (e.type === 'void') gone.add(e.target)
      else gone.delete(e.target)
    } else known.add(e.id)
  }
  return gone
}

export function replay(rules: Rules, roster: Roster, events: GameEvent[]): GameState {
  const gone = voided(events)
  const s = initialState(rules, roster)
  for (const e of events)
    if (e.type !== 'void' && e.type !== 'restore' && !gone.has(e.id)) apply(rules, roster, s, e)
  return s
}

const UNDOABLE = new Set<EventType>(['point', 'rebound', 'assist', 'foul', 'timeout', 'overtime_start'])

/** What Undo would cancel: the latest play that still counts. */
export function lastPlay(events: GameEvent[]): GameEvent | undefined {
  const gone = voided(events)
  return events.findLast((e) => UNDOABLE.has(e.type) && !gone.has(e.id))
}

/** What Redo would bring back: only right after an undo, before anything new is scored. */
export function lastUndone(events: GameEvent[]): GameEvent | undefined {
  const undone: string[] = []
  for (const e of events) {
    if (e.type === 'void') undone.push(e.target!)
    else if (e.type === 'restore') undone.pop()
    else if (UNDOABLE.has(e.type)) undone.length = 0
  }
  return events.find((e) => e.id === undone.at(-1))
}
