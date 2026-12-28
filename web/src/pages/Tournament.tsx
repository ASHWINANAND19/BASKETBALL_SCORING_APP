import './games.css'
import { useQuery } from '@tanstack/react-query'
import { useMemo, useState } from 'react'
import { Link, useParams, useSearchParams } from 'react-router'
import { api, type Category, type GameSummary, type Leader, type Tournament } from '../api'
import { byDay, useGame, useTournament } from '../data'
import { dateRange, dayOf, timeOf } from '../time'
import { Banner, LeagueMark } from '../ui/Banner'
import { Foot } from '../ui/Foot'
import { Bracket, GameClock, GameRow, Leaders, rulesText, Tables } from '../ui/games'
import { Empty, Failed, Flip, Seg, ShareButton, Skeleton, useTitle } from '../ui/kit'

export default function TournamentPage() {
  const { id = '' } = useParams()
  const { data: t, error, refetch, lost } = useTournament(id)
  const [query, setQuery] = useSearchParams()
  useTitle(t?.name)
  if (error && !t) return <Failed error={error} retry={refetch} />
  if (!t) return <Skeleton />

  const category = t.categories.find((c) => c.id === query.get('c')) ?? t.categories[0]
  const live = t.games.filter((g) => g.status === 'live')
  const when = [dateRange(t.starts_on, t.ends_on), t.location].filter(Boolean).join(', ')
  const manage = t.role === 'owner' || t.role === 'manager'
  return (
    <>
      <Banner league={t.league}>
        {t.league && <LeagueMark league={t.league} />}
        <p>{when || `By ${t.organizer}`}</p>
        <h1>{t.name}</h1>
        {t.description && <p className="about">{t.description}</p>}
        <div className="row">
          {manage && (
            <Link className="btn red" to={`/t/${id}/manage`}>
              Manage
            </Link>
          )}
          {t.games.length > 0 && (
            <Link className="btn white" to={`/t/${id}/screen`}>
              Big screen
            </Link>
          )}
          {t.published ? (
            <ShareButton title={t.name} path={`/t/${id}`} className="btn white" />
          ) : (
            <span className="tag">{t.league ? 'Only the league’s staff can see this' : 'Only you and your helpers can see this'}</span>
          )}
        </div>
      </Banner>
      {live.length > 0 && (
        <section className="in under elives" aria-label="Live games">
          {live.slice(0, 4).map((g) => (
            <LiveStrip key={g.id} summary={g} />
          ))}
        </section>
      )}
      {lost && (
        <div className="in under" style={{ paddingTop: 20 }}>
          <Lost since={lost} />
        </div>
      )}
      {category ? (
        <CategoryView
          key={category.id}
          t={t}
          c={category}
          pick={
            t.categories.length > 1 && (
              <div className="in under tools">
                <Seg
                  label="Category"
                  value={category.id}
                  options={t.categories.map((c) => [c.id, c.name])}
                  onChange={(c) => setQuery({ c }, { replace: true })}
                />
              </div>
            )
          }
        />
      ) : (
        <div className="in under egrid one">
          <Empty title="Nothing here yet">
            <p>Teams and games show up here once the organizer adds them.</p>
            {manage && (
              <Link className="btn red" to={`/t/${id}/manage`}>
                Add teams
              </Link>
            )}
          </Empty>
        </div>
      )}
      <Foot />
    </>
  )
}

export const Lost = ({ since }: { since: number }) => (
  <p className="lost" role="status">
    Reconnecting. Last update at {new Date(since).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })}.
  </p>
)

function LiveStrip({ summary }: { summary: GameSummary }) {
  const { data } = useGame(summary.id)
  const g = data?.status === 'live' && data.version >= summary.version ? data : summary
  return (
    <Link className="elive ink" to={`/g/${g.id}`}>
      <span className="n">{g.team_a.name}</span>
      <span className="m">
        <Flip side="a" value={g.score_a} />
        <Flip side="b" value={g.score_b} />
      </span>
      <span className="n">{g.team_b.name}</span>
      <p>
        <span className="live">Live</span>
        {data?.state && <GameClock game={data} />}
        {g.court && <span>{g.court.name}</span>}
        <span>{g.title}</span>
      </p>
    </Link>
  )
}

type Show = 'all' | 'finished' | 'next'

function CategoryView({ t, c, pick }: { t: Tournament; c: Category; pick: React.ReactNode }) {
  const games = useMemo(() => t.games.filter((g) => g.category_id === c.id), [t.games, c.id])
  const [show, setShow] = useState<Show>('all')
  const [team, setTeam] = useState('')
  const [more, setMore] = useState(false)
  const leaders = useQuery({
    queryKey: ['leaders', t.id, c.id],
    queryFn: () => api<Leader[]>(`/tournaments/${t.id}/leaders?category_id=${c.id}`),
    enabled: games.some((g) => g.status === 'finished'),
  })
  const listed = games
    .filter((g) => show === 'all' || (show === 'finished') === (g.status === 'finished'))
    .filter((g) => !team || g.team_a.id === team || g.team_b.id === team)
  const days = byDay(listed, (iso) => dayOf(iso, t.timezone))
  const knockout = games.filter((g) => g.stage === 'bracket')
  const teams = c.entries.filter((e) => e.status === 'approved')
  const top = (leaders.data ?? []).filter((r) => r.points > 0)
  const jumps: [string, string, boolean][] = [
    ['games', 'Games', games.length > 0],
    ['tables', 'Tables', c.pools.length > 0],
    ['scorers', 'Scorers', top.length > 0],
    ['bracket', 'Knockout', knockout.length > 0],
    ['teams', 'Teams', teams.length > 0],
  ]
  return (
    <>
      {pick}
      {games.length > 0 && (
        <nav className="in under tools seg jump" aria-label="On this page">
          {jumps
            .filter((j) => j[2])
            .map(([id, label]) => (
              <button key={id} type="button" onClick={() => document.getElementById(id)?.scrollIntoView({ behavior: 'smooth' })}>
                {label}
              </button>
            ))}
        </nav>
      )}
      {c.champion && (
        <div className="in under champion">
          <h2>{c.champion.name} win it.</h2>
          {t.categories.length > 1 && <p>{c.name}</p>}
        </div>
      )}
      <div className={`in under egrid ${c.pools.length || top.length ? '' : 'one'}`}>
        <section id="games">
          <h2>Games</h2>
          {games.length ? (
            <>
              <div className="filters">
                <Seg
                  label="Which games"
                  value={show}
                  options={[
                    ['all', 'All'],
                    ['next', 'To play'],
                    ['finished', 'Finished'],
                  ]}
                  onChange={setShow}
                />
                <select className="small" aria-label="Only one team" value={team} onChange={(e) => setTeam(e.target.value)}>
                  <option value="">Every team</option>
                  {teams.map((e) => (
                    <option key={e.id} value={e.team.id}>
                      {e.team.name}
                    </option>
                  ))}
                </select>
              </div>
              {days.map(([day, list]) => (
                <div key={day}>
                  {(days.length > 1 || day) && <h3 className="games-day">{day || 'No time yet'}</h3>}
                  <ul className="games">
                    {list.map((g) => (
                      <GameRow key={g.id} game={g} zone={t.timezone} />
                    ))}
                  </ul>
                </div>
              ))}
              {!listed.length && <p className="soft">No games to show here yet.</p>}
            </>
          ) : (
            <Empty title="No draw yet">
              <p>
                {teams.length
                  ? `${teams.length} team${teams.length === 1 ? ' is' : 's are'} in. Games appear here once the draw is made.`
                  : 'Games appear here once teams are in and the draw is made.'}
              </p>
            </Empty>
          )}
        </section>
        {(c.pools.length > 0 || top.length > 0) && (
          <div>
            {c.pools.length > 0 && (
              <section id="tables">
                <h2>{c.pools.length > 1 ? 'Tables' : 'Table'}</h2>
                <Tables category={c} />
              </section>
            )}
            {top.length > 0 && (
              <section id="scorers" style={{ marginTop: c.pools.length ? 56 : 0 }}>
                <h2>Top scorers</h2>
                <Leaders rows={top.slice(0, more ? 200 : 8)} />
                {top.length > 8 && (
                  <button type="button" className="link" onClick={() => setMore(!more)}>
                    {more ? 'Show fewer' : `Show all ${top.length}`}
                  </button>
                )}
              </section>
            )}
          </div>
        )}
      </div>
      {knockout.length > 0 && (
        <section className="band paint" id="bracket">
          <div className="in">
            <h2 className="band-title">Knockout</h2>
            <Bracket games={games} />
          </div>
        </section>
      )}
      {teams.length > 0 && (
        <section className="in under teams-part" id="teams">
          <h2>Teams</h2>
          <ul className="teams">
            {teams.map((e) => (
              <li key={e.id}>
                <h3>{games.length ? <Link to={`/teams/${e.team.id}`}>{e.team.name}</Link> : e.team.name}</h3>
                <p className="soft">{e.players.map((p) => p.name).join(', ') || 'Players to come'}</p>
              </li>
            ))}
          </ul>
          <p className="soft rules-line">
            {rulesText(t.rules)}. Times are in {t.timezone.replaceAll('_', ' ')}
            {t.games.some((g) => g.scheduled_at) && `, where it is now ${timeOf(new Date().toISOString(), t.timezone)}`}.
          </p>
        </section>
      )}
    </>
  )
}
