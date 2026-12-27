/** The scoreboard for a big screen at the venue. */
import type { ReactNode } from 'react'
import { Link } from 'react-router'
import type { Game } from '../api'
import { sideName } from '../game/words'
import { useAwake } from './awake'
import { Fouls, GameClock } from './games'
import { BackIcon, Flip } from './kit'

const SIDES = ['A', 'B'] as const

export function Board({ back, middle, end, children }: { back: string; middle?: ReactNode; end?: ReactNode; children: ReactNode }) {
  useAwake()
  return (
    <div className="board ink">
      <div className="btop">
        <Link to={back} aria-label="Back">
          <BackIcon />
        </Link>
        <div className="big">{middle}</div>
        <div>{end}</div>
      </div>
      {children}
    </div>
  )
}

export const boardClock = (g: Game) =>
  g.status === 'finished' ? 'Final' : g.state ? <GameClock game={g} /> : null

export const BoardSides = ({ game: g }: { game: Game }) =>
  SIDES.map((s) => (
    <div key={s} className="bside">
      <Flip side={s === 'A' ? 'a' : 'b'} value={s === 'A' ? g.score_a : g.score_b} />
      <h2>{sideName(g, s)}</h2>
      {g.status === 'live' && <Fouls game={g} side={s} />}
    </div>
  ))
