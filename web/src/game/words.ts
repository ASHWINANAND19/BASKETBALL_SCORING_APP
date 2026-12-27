/** What happened, in a few words, for the scorer's last action and the public feed. */
import type { Game, Side } from '../api'
import type { FoulKind, GameEvent, GameState } from './rules'
import { voided } from './rules'

const FOUL: Record<FoulKind, string> = {
  personal: 'foul',
  technical: 'technical foul',
  unsportsmanlike: 'unsportsmanlike foul',
  disqualifying: 'disqualifying foul',
}

export const sideName = (g: Game, side: Side) => (side === 'A' ? g.team_a.name : g.team_b.name)

export function whoDid(g: Game, e: GameEvent): string {
  const player = e.player && g.players.find((p) => p.id === e.player)
  return player ? player.name : e.side ? sideName(g, e.side) : ''
}

export function what(e: GameEvent): string {
  switch (e.type) {
    case 'point':
      return e.free ? 'free throw' : e.value === 2 ? '2 points' : '1 point'
    case 'rebound':
      return 'rebound'
    case 'assist':
      return 'assist'
    case 'foul':
      return FOUL[e.kind!]
    case 'timeout':
      return 'time-out'
    case 'overtime_start':
      return 'Overtime'
    case 'period_end':
      return 'Time is up'
    default:
      return ''
  }
}

export const sentence = (g: Game, e: GameEvent) => {
  const who = whoDid(g, e)
  return who ? `${who}, ${what(e)}` : what(e)
}

export function awardText(g: Game, award: GameState['award']): string {
  if (!award) return ''
  const shots = award.free_throws === 1 ? '1 free throw' : `${award.free_throws} free throws`
  return `${shots}${award.possession ? ' and the ball' : ''} for ${sideName(g, award.to)}`
}

/** What the next ordinary foul by this team would give away. */
export function foulText(g: Pick<Game, 'rules'>, fouls: number): string {
  const { bonus_fouls: bonus, double_bonus_fouls: double } = g.rules
  if (double && fouls + 1 >= double) return 'Next foul: 2 shots and ball'
  if (bonus && fouls + 1 >= bonus) return 'Next foul: 2 shots'
  return `${fouls} team foul${fouls === 1 ? '' : 's'}`
}

export interface FeedLine {
  event: GameEvent
  score: string | null
}

/** Every play that counts, newest first, with the score after each basket. */
export function feedOf(g: Game): FeedLine[] {
  const gone = voided(g.events)
  const score = { A: 0, B: 0 }
  const out: FeedLine[] = []
  for (const e of g.events) {
    if (gone.has(e.id) || !what(e)) continue
    if (e.type === 'point') score[e.side!] += e.value!
    out.push({ event: e, score: e.type === 'point' ? `${score.A}–${score.B}` : null })
  }
  return out.reverse()
}
