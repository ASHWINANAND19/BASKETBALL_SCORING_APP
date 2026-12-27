/** Games, tables and brackets, as shown on tournament, team and personal pages. */
import './bracket.css'
import { type CSSProperties, type ReactNode, useLayoutEffect, useRef, useState } from 'react'
import { Link } from 'react-router'
import type { Category, Game, GameSummary, Leader, Side } from '../api'
import { useRemaining } from '../data'
import { type Rules, untimed } from '../game/rules'
import { clockText, dayOf, timeOf } from '../time'
import { Pips, Seg } from './kit'

export const scoreOf = (g: GameSummary, side: Side) => (side === 'A' ? g.score_a : g.score_b)
export const teamOf = (g: GameSummary, side: Side) => (side === 'A' ? g.team_a : g.team_b)

export function resultText(g: GameSummary): string {
  if (g.status !== 'finished') return ''
  if (!g.winner) return 'Tied'
  const name = teamOf(g, g.winner).name
  if (g.result_type === 'forfeit') return `${name} won by forfeit`
  return `${name} won`
}

/** "Pool A, round 2" and what else is worth saying in one line. */
export function GameRow({
  game: g,
  zone,
  day,
  children,
}: {
  game: GameSummary
  zone: string
  day?: boolean
  children?: ReactNode
}) {
  const line = (side: Side) => {
    const team = teamOf(g, side)
    const tone = g.status !== 'finished' || !g.winner ? '' : g.winner === side ? 'w' : 'l'
    return (
      <span className={`t ${tone} ${team.id ? '' : 'open'}`}>
        <span>{team.name}</span>
        {g.status !== 'scheduled' && g.result_type !== 'forfeit' && <b>{scoreOf(g, side)}</b>}
        {g.result_type === 'forfeit' && <small>{g.winner === side ? 'Won by forfeit' : 'Forfeit'}</small>}
      </span>
    )
  }
  return (
    <li>
      <div>
        {g.scheduled_at ? <time dateTime={g.scheduled_at}>{timeOf(g.scheduled_at, zone)}</time> : <small>No time yet</small>}
        {day && g.scheduled_at && <small>{dayOf(g.scheduled_at, zone)}</small>}
        {g.court && <small>{g.court.name}</small>}
      </div>
      <div>
        <Link className="game" to={`/g/${g.id}`}>
          <small>
            {g.status === 'live' && <span className="live">Live</span>}
            {g.title}
          </small>
          {line('A')}
          {line('B')}
        </Link>
        {children}
      </div>
    </li>
  )
}

/** The clock of a live game, ticking. Without a clock it says what is being played. */
export function GameClock({ game, className }: { game: Game; className?: string }) {
  const s = game.state
  const left = useRemaining(s?.clock, game.offset)
  if (!s) return null
  if (untimed(game.rules, s)) return <span className={className}>{s.phase === 'overtime' ? 'Overtime' : ''}</span>
  return (
    <time className={className} role="timer">
      {s.phase === 'overtime' ? 'OT ' : ''}
      {clockText(left)}
    </time>
  )
}

export function Fouls({ game, side }: { game: Game; side: Side }) {
  if (!game.state) return null
  return (
    <Pips fouls={game.state[side].fouls} bonus={game.rules.bonus_fouls} double={game.rules.double_bonus_fouls} />
  )
}

export function Tables({ category: c }: { category: Category }) {
  const through = c.format === 'pools_knockout' ? c.advance_per_pool : 0
  const [open, setOpen] = useState<string | null>(null)
  return (
    <>
      {c.pools.map((pool) => (
        <table key={pool.id} className={through ? 'through-key standings' : 'standings'}>
          <caption>{pool.name === 'Table' ? c.name : pool.name}</caption>
          <thead>
            <tr>
              <th scope="col">Team</th>
              <th scope="col">Played</th>
              <th scope="col">Won</th>
              <th scope="col" className="wide">
                Lost
              </th>
              <th scope="col" className="wide">
                For
              </th>
              <th scope="col" className="wide">
                Against
              </th>
              <th scope="col">Average</th>
            </tr>
          </thead>
          <tbody>
            {pool.rows.map((r) => {
              const key = pool.id + r.team.id
              return [
                <tr key={key} className={r.rank <= through ? 'through' : ''}>
                  <td>
                    <Link to={`/teams/${r.team.id}`}>{r.team.name}</Link>
                    <button
                      type="button"
                      className="more"
                      aria-expanded={open === key}
                      aria-label={`More about ${r.team.name}`}
                      onClick={() => setOpen(open === key ? null : key)}
                    >
                      <svg className="icon" viewBox="0 0 24 24" aria-hidden="true">
                        <path d="M6 10l6 6 6-6" />
                      </svg>
                    </button>
                  </td>
                  <td>{r.played}</td>
                  <td>{r.won}</td>
                  <td className="wide">{r.lost}</td>
                  <td className="wide">{r.points_for}</td>
                  <td className="wide">{r.points_against}</td>
                  <td>{r.average.toFixed(1)}</td>
                </tr>,
                open === key && (
                  <tr key={`${key}-more`} className="extra">
                    <td colSpan={7}>
                      Lost {r.lost}
                      {r.tied > 0 && `, tied ${r.tied}`}. {r.points_for} points for, {r.points_against} against.
                    </td>
                  </tr>
                ),
              ]
            })}
          </tbody>
        </table>
      ))}
      {through > 0 && (
        <p className="key">
          Red marks the {through === 1 ? 'team that goes' : `${through} teams that go`} through from each pool.
        </p>
      )}
    </>
  )
}

export function Leaders({ rows }: { rows: Leader[] }) {
  const top = Math.max(1, ...rows.map((r) => r.points))
  return (
    <ol className="lead">
      {rows.map((r) => (
        <li key={r.id + r.team.id} style={{ '--p': `${(r.points / top) * 100}%` } as CSSProperties}>
          <span>
            {r.name}
            <small>{r.team.name}</small>
          </span>
          <b aria-label={`${r.points} points`}>{r.points}</b>
          <i />
        </li>
      ))}
    </ol>
  )
}

const roundName = (g: GameSummary) => g.title.replace(/( \d+|, game \d+)$/, '')

/** The knockout, joined by court lines. Four rounds or more show one at a time on a phone. */
export function Bracket({ games, onPick }: { games: GameSummary[]; onPick?: (g: GameSummary, winner: Side) => void }) {
  const box = useRef<HTMLDivElement>(null)
  const main = games.filter((g) => g.stage === 'bracket')
  const third = games.find((g) => g.stage === 'third')
  const last = Math.max(0, ...main.map((g) => g.round))
  const rounds = Array.from({ length: last }, (_, i) =>
    main.filter((g) => g.round === i + 1).sort((a, b) => a.position - b.position),
  )
  const current = rounds.findIndex((r) => r.some((g) => g.status !== 'finished'))
  const [picked, setPicked] = useState<number | null>(null)
  const round = picked ?? (current < 0 ? last - 1 : current)

  // Lines run from the middle of a game to the middle of the one its winner plays.
  useLayoutEffect(() => {
    const root = box.current
    if (!root) return
    const draw = () => {
      const from = root.getBoundingClientRect()
      const lines: string[] = []
      for (const g of main)
        for (const source of [g.source_a, g.source_b]) {
          if (source?.kind !== 'winner') continue
          const a = root.querySelector(`[data-game="${source.game}"]`)?.getBoundingClientRect()
          const b = root.querySelector(`[data-game="${g.id}"]`)?.getBoundingClientRect()
          if (!a?.width || !b?.width) continue
          const x1 = a.right - from.left
          const x2 = b.left - from.left
          const mid = (x1 + x2) / 2
          lines.push(`M${x1} ${a.top + a.height / 2 - from.top}H${mid}V${b.top + b.height / 2 - from.top}H${x2}`)
        }
      root.querySelector('path')!.setAttribute('d', lines.join(''))
    }
    draw()
    const watch = new ResizeObserver(draw)
    watch.observe(root)
    return () => watch.disconnect()
  }, [games])

  const slot = (g: GameSummary, side: Side) => {
    const t = teamOf(g, side)
    const tone = !t.id ? 'none' : !g.winner ? '' : g.winner === side ? 'won' : 'out'
    const inside = (
      <>
        <span>{t.name}</span>
        {g.status !== 'scheduled' && t.id && g.result_type !== 'forfeit' && <b>{scoreOf(g, side)}</b>}
      </>
    )
    // The key changes with the team, so a team that comes through hangs itself up.
    const key = `${side}${t.id}`
    return onPick ? (
      <button key={key} type="button" className={tone} disabled={!t.id} aria-pressed={g.winner === side} onClick={() => onPick(g, side)}>
        {inside}
      </button>
    ) : (
      <span key={key} className={tone}>
        {inside}
      </span>
    )
  }
  const tie = (g: GameSummary) => {
    const slots = (['A', 'B'] as const).map((side) => slot(g, side))
    return onPick ? (
      <div key={g.id} className="tie" data-game={g.id}>
        {slots}
      </div>
    ) : (
      <Link key={g.id} className="tie" data-game={g.id} to={`/g/${g.id}`} aria-label={describe(g)}>
        {slots}
      </Link>
    )
  }
  return (
    <div className={`bracket-box ${last > 3 ? 'deep' : ''}`}>
      {last > 3 && (
        <Seg
          label="Round"
          value={String(round)}
          options={rounds.map((r, i) => [String(i), roundName(r[0])])}
          onChange={(v) => setPicked(Number(v))}
        />
      )}
      <div className="bracket-scroll">
        <div className="bracket" ref={box} style={{ '--n': last } as CSSProperties}>
          <svg aria-hidden="true">
            <path />
          </svg>
          {rounds.map((r, i) => (
            <div key={i} className={`rd ${i === round ? 'now' : ''}`}>
              <h3>{roundName(r[0])}</h3>
              <div>{r.map(tie)}</div>
            </div>
          ))}
        </div>
      </div>
      {third && (
        <div className="third">
          <h3>Third place</h3>
          {tie(third)}
        </div>
      )}
    </div>
  )
}

const describe = (g: GameSummary) =>
  `${g.title}: ${g.team_a.name} against ${g.team_b.name}${
    g.status === 'scheduled' ? '' : `, ${g.score_a} to ${g.score_b}`
  }${g.status === 'live' ? ', live' : ''}`

export function rulesText(r: Rules): string {
  const parts = [
    r.target_score ? `First to ${r.target_score}` : 'Highest score wins',
    r.win_by > 1 ? `win by ${r.win_by}` : '',
    r.minutes ? `${r.minutes} minutes` : 'no clock',
    r.shot_clock ? `${r.shot_clock} second shot clock` : '',
  ]
  return parts.filter(Boolean).join(', ')
}
