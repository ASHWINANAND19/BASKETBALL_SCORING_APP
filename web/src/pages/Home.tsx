import { useQuery } from '@tanstack/react-query'
import { Link } from 'react-router'
import { api, type GameSummary, type LeagueCard, type TournamentCard } from '../api'
import { useMe } from '../auth'
import { myZone } from '../time'
import { LeagueRows, TournamentRows } from '../ui/cards'
import { Foot } from '../ui/Foot'
import { GameRow } from '../ui/games'
import { Empty, Failed, Skeleton, useTitle } from '../ui/kit'
import './games.css'

export default function Home() {
  const me = useMe()
  const tournaments = useQuery({ queryKey: ['tournaments'], queryFn: () => api<TournamentCard[]>('/tournaments') })
  const friendlies = useQuery({ queryKey: ['friendlies'], queryFn: () => api<GameSummary[]>('/games') })
  const leagues = useQuery({ queryKey: ['leagues'], queryFn: () => api<LeagueCard[]>('/leagues') })
  useTitle('My games')
  if (tournaments.isError) return <Failed error={tournaments.error} retry={tournaments.refetch} />
  if (!tournaments.data) return <Skeleton />
  const open = friendlies.data?.filter((g) => g.status !== 'finished') ?? []
  return (
    <>
      <div className="page">
        <div className="in">
          <div className="page-head">
            <h1>Hello, {me.data?.name.split(' ')[0]}.</h1>
            <Link className="btn plain" to="/play">
              Score a single game
            </Link>
          </div>
          <div className="stack">
            {open.length > 0 && (
              <section>
                <h2>Games to finish</h2>
                <ul className="games">
                  {open.slice(0, 5).map((g) => (
                    <GameRow key={g.id} game={g} zone={myZone()} />
                  ))}
                </ul>
              </section>
            )}
            <section>
              <h2>Tournaments</h2>
              {tournaments.data.length ? (
                <TournamentRows items={tournaments.data} />
              ) : (
                <Empty title="Your first tournament starts here">
                  <p>Give it a name, add the teams, and the draw, tables and bracket are made for you.</p>
                  <Link className="btn red" to="/new">
                    Create a tournament
                  </Link>
                </Empty>
              )}
            </section>
            {leagues.data && (
              <section>
                <h2>Leagues</h2>
                <LeagueRows items={leagues.data} />
                <p className="soft" style={{ margin: '14px 0 6px' }}>
                  A league puts several tournaments under one name, with its own page, staff and rankings.
                </p>
                <Link className="link" to="/leagues/new">
                  Start a league
                </Link>
              </section>
            )}
          </div>
        </div>
      </div>
      <Foot />
    </>
  )
}
