/** The head of a public page. A league may bring its own colour; nothing else changes. */
import type { CSSProperties, ReactNode } from 'react'
import { Link } from 'react-router'
import type { LeagueRef } from '../api'
import { Court } from './kit'

export const leagueStyle = (league: Pick<LeagueRef, 'color'> | null | undefined) =>
  league ? ({ '--league': league.color } as CSSProperties) : undefined

export const Banner = ({ league, children }: { league?: LeagueRef | null; children: ReactNode }) => (
  <section className={`ehead ${league ? 'league' : ''}`} style={leagueStyle(league)}>
    <Court plain={!!league} />
    <div className="in">{children}</div>
  </section>
)

export const LeagueMark = ({ league }: { league: LeagueRef }) => (
  <Link className="league-mark" to={`/l/${league.slug}`}>
    {league.logo && <img src={league.logo} alt="" width="44" height="44" />}
    {league.name}
  </Link>
)
